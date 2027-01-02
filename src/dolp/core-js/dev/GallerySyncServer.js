/**
 * GallerySyncServer.js
 * Danphe-Native Pro — Web-side Titan-Gallery publisher.
 *
 * Lets a browser on the home PC upload/generated-file import into the SAME
 * LAN sync channel the Android app already uses ('p2p_ch3'):
 *   1. File is stored under <storageDir>/<folder>/<name>.
 *   2. A UDP broadcast announce is sent in the exact TitanP2pSyncEngine
 *      wire format (senderId u32BE + REG_P2P_SYNC packet) whose text is
 *      `FILE|<id>|<host>:9097|<size>|<mime>|<name>`.
 *   3. Phones receive it, show the gallery row, and download the bytes via
 *      the TitanFastFilePipe TCP protocol ('FT' + idLen + flags + offsetBE).
 *
 * This module is the sender twin of packs/titan-rtc TitanP2pSyncEngine +
 * TitanFastFilePipe — no native changes are required for phones to receive
 * web-published media. HTTP routes are served by HttpDashboardServer:
 *   GET  /gallery            upload/import page
 *   GET  /gallery/list       JSON list of published files
 *   GET  /gallery/file/<id>  file bytes (browser preview)
 *   POST /gallery/upload     raw body, X-Filename / X-Folder headers
 *   POST /gallery/import     JSON {url, folder, name} server-side fetch
 *
 * ZERO REGEX. <= 1000 lines.
 */

'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getMainIp } = require('./NetworkUtils');

const REG_P2P_SYNC = 0x03B1;
const HDR_SIZE = 9;
const LAN_BCAST_PORT = 9098;
const FILE_PIPE_PORT = 9097;
const MAX_FILE_BYTES = 200 * 1024 * 1024;
const COL_GALLERY = 'p2p_ch3';

function sanitizeToken(raw, fallback, maxLen) {
    let out = '';
    const str = raw === undefined || raw === null ? '' : String(raw);
    for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (c === '/' || c === '\\' || c === '|' || c === '\n' || c === '\r' || c === '\0') continue;
        out += c;
    }
    out = out.trim();
    while (out.startsWith('.')) out = out.slice(1).trim();
    if (!out) out = fallback;
    if (out.length > maxLen) out = out.slice(0, maxLen);
    return out;
}

function mimeForName(name, hint) {
    if (hint && hint.indexOf('/') !== -1) return hint;
    const low = name.toLowerCase();
    if (low.endsWith('.png')) return 'image/png';
    if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
    if (low.endsWith('.webp')) return 'image/webp';
    if (low.endsWith('.gif')) return 'image/gif';
    if (low.endsWith('.mp4')) return 'video/mp4';
    if (low.endsWith('.webm')) return 'video/webm';
    if (low.endsWith('.mov')) return 'video/quicktime';
    if (low.endsWith('.pdf')) return 'application/pdf';
    return 'application/octet-stream';
}

function hashCode32(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return h === 0 ? 1 : h;
}

/** Build the TitanP2pSyncEngine packet: [regHi,regLo,msgId(4B BE),colLen,nameLen,tagLen][col][name][tag][text]. */
function buildSyncPacket(opts) {
    const col = Buffer.from(String(opts.collection || COL_GALLERY), 'utf8').subarray(0, 48);
    const name = Buffer.from(String(opts.senderName || 'Web-PC'), 'utf8').subarray(0, 40);
    const tag = Buffer.from(String(opts.tag || ''), 'utf8').subarray(0, 32);
    const text = Buffer.from(String(opts.text || ''), 'utf8').subarray(0, 900);
    const pkt = Buffer.alloc(HDR_SIZE + col.length + name.length + tag.length + text.length);
    pkt[0] = (REG_P2P_SYNC >> 8) & 0xFF;
    pkt[1] = REG_P2P_SYNC & 0xFF;
    pkt.writeUInt32BE(opts.msgId >>> 0, 2);
    pkt[6] = col.length;
    pkt[7] = name.length;
    pkt[8] = tag.length;
    let p = HDR_SIZE;
    col.copy(pkt, p); p += col.length;
    name.copy(pkt, p); p += name.length;
    tag.copy(pkt, p); p += tag.length;
    text.copy(pkt, p);
    return pkt;
}

/** Outbound datagram: senderId u32BE + sync packet (mirrors TitanP2pSyncEngine TX). */
function buildUdpDatagram(senderId, pkt) {
    const out = Buffer.alloc(4 + pkt.length);
    out.writeUInt32BE(senderId >>> 0, 0);
    pkt.copy(out, 4);
    return out;
}

function buildFileWireText(entry, host, port) {
    return 'FILE|' + entry.id + '|' + host + ':' + port + '|' + entry.size + '|' + entry.mime + '|' + entry.name;
}

function subnetBroadcasts() {
    const out = ['255.255.255.255'];
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
        for (const iface of ifaces[name] || []) {
            if (iface.family !== 'IPv4' || iface.internal) continue;
            const parts = iface.address.split('.');
            if (parts.length === 4) out.push(parts[0] + '.' + parts[1] + '.' + parts[2] + '.255');
        }
    }
    return out;
}

class GallerySyncServer {
    constructor(options = {}) {
        this.storageDir = options.storageDir || path.join(process.cwd(), 'titan_disk', 'gallery');
        this.tcpPort = options.tcpPort !== undefined ? options.tcpPort : FILE_PIPE_PORT;
        this.udpPort = options.udpPort !== undefined ? options.udpPort : LAN_BCAST_PORT;
        this.senderName = options.senderName || 'Web-PC';
        this.senderId = options.senderId !== undefined ? (options.senderId | 0) : hashCode32(os.hostname() + ':danphe-web-gallery');
        this.announceHost = options.announceHost || null;
        this.udpSendOverride = typeof options.udpSend === 'function' ? options.udpSend : null;
        this.onAnnounce = typeof options.onAnnounce === 'function' ? options.onAnnounce : null;
        this.seq = (Date.now() & 0xFFFF);
        this.offers = new Map();
        this.tcpServer = null;
        this.udpSocket = null;
        this._indexPath = path.join(this.storageDir, 'gallery_index.json');
        this._loadIndex();
    }

    _loadIndex() {
        try {
            if (!fs.existsSync(this._indexPath)) return;
            const parsed = JSON.parse(fs.readFileSync(this._indexPath, 'utf8'));
            if (!Array.isArray(parsed)) return;
            for (const e of parsed) {
                if (e && e.id && e.filePath && fs.existsSync(e.filePath)) {
                    this.offers.set(e.id, e);
                }
            }
        } catch (_) { /* fresh start is fine */ }
    }

    _saveIndex() {
        try {
            fs.mkdirSync(this.storageDir, { recursive: true });
            fs.writeFileSync(this._indexPath, JSON.stringify(Array.from(this.offers.values())));
        } catch (_) { /* index is a cache; disk files remain authoritative for listing by scan fallback */ }
    }

    _lanHost() {
        if (this.announceHost) return this.announceHost;
        try {
            const ip = getMainIp();
            if (ip && ip !== '0.0.0.0') return ip;
        } catch (_) { /* fall through */ }
        return '127.0.0.1';
    }

    _nextMsgId() {
        this.seq = (this.seq + 1) & 0xFFFF;
        return (((this.senderId & 0xFFFF) << 16) | this.seq) >>> 0;
    }

    _nextTransferId(size) {
        this.seq = (this.seq + 1) & 0xFFFF;
        return 'web_' + Date.now().toString(36) + '_' + this.seq.toString(36) + '_' + (size || 0).toString(36);
    }

    sendUdp(buffer) {
        if (this.udpSendOverride) {
            this.udpSendOverride(buffer, this.udpPort);
            return;
        }
        if (!this.udpSocket) {
            this.udpSocket = dgram.createSocket('udp4');
            this.udpSocket.on('error', () => {});
        }
        for (const addr of subnetBroadcasts()) {
            this.udpSocket.send(buffer, this.udpPort, addr, () => {});
        }
    }

    /** Save a buffer into the gallery, register the pipe offer, and announce it on the LAN. */
    publishBuffer(rawName, rawFolder, buffer, mimeHint) {
        const name = sanitizeToken(rawName, 'media.bin', 80);
        const folder = sanitizeToken(rawFolder, 'Danphe', 40);
        const folderDir = path.join(this.storageDir, folder);
        fs.mkdirSync(folderDir, { recursive: true });
        let finalName = name;
        let filePath = path.join(folderDir, finalName);
        if (fs.existsSync(filePath)) {
            const dot = finalName.lastIndexOf('.');
            const stem = dot > 0 ? finalName.slice(0, dot) : finalName;
            const ext = dot > 0 ? finalName.slice(dot) : '';
            finalName = stem + '_' + Date.now().toString(36) + ext;
            filePath = path.join(folderDir, finalName);
        }
        fs.writeFileSync(filePath, buffer);
        const entry = {
            id: this._nextTransferId(buffer.length),
            name: finalName,
            folder,
            filePath,
            mime: mimeForName(finalName, mimeHint),
            size: buffer.length
        };
        this.offers.set(entry.id, entry);
        this._saveIndex();
        this.announce(entry);
        return entry;
    }

    announce(entry) {
        const host = this._lanHost();
        const port = this.tcpServer && this.tcpServer.address() ? this.tcpServer.address().port : this.tcpPort;
        const text = buildFileWireText(entry, host, port);
        const pkt = buildSyncPacket({
            collection: COL_GALLERY,
            senderName: this.senderName,
            tag: entry.folder || '',
            text,
            msgId: this._nextMsgId()
        });
        const datagram = buildUdpDatagram(this.senderId, pkt);
        this.sendUdp(datagram);
        setTimeout(() => this.sendUdp(datagram), 70);
        if (this.onAnnounce) this.onAnnounce(entry, datagram);
    }

    listEntries() {
        return Array.from(this.offers.values())
            .filter(e => fs.existsSync(e.filePath))
            .sort((a, b) => b.size - a.size)
            .map(e => ({
                id: e.id, name: e.name, folder: e.folder, mime: e.mime, size: e.size,
                url: '/gallery/file/' + encodeURIComponent(e.id)
            }));
    }

    startTcp() {
        if (this.tcpServer) return this.tcpServer;
        this.tcpServer = net.createServer((sock) => this._handlePipeClient(sock));
        this.tcpServer.on('error', () => {});
        this.tcpServer.listen(this.tcpPort, '0.0.0.0');
        return this.tcpServer;
    }

    _handlePipeClient(sock) {
        let buf = Buffer.alloc(0);
        const onData = (chunk) => {
            buf = Buffer.concat([buf, chunk]);
            if (buf.length < 12) return;
            if (buf[0] !== 0x46 || buf[1] !== 0x54) { sock.destroy(); return; } // 'F','T'
            const idLen = buf[2];
            if (idLen <= 0 || idLen > 64) { sock.destroy(); return; }
            if (buf.length < 12 + idLen) return;
            sock.removeListener('data', onData);
            const flags = buf[3];
            const offset = Number(buf.readBigUInt64BE(4));
            const id = buf.subarray(12, 12 + idLen).toString('utf8');
            this._servePipeRequest(sock, id, flags, offset);
        };
        sock.on('data', onData);
        sock.on('error', () => {});
    }

    _servePipeRequest(sock, id, flags, offset) {
        const entry = this.offers.get(id);
        if (!entry || !fs.existsSync(entry.filePath)) {
            sock.end(Buffer.from('NO', 'ascii'));
            return;
        }
        if (flags === 1) {
            if (entry.mime.indexOf('image/') !== 0) { sock.end(Buffer.from('NO', 'ascii')); return; }
            const bytes = fs.readFileSync(entry.filePath);
            const head = Buffer.alloc(10);
            head.write('OK', 0, 'ascii');
            head.writeBigUInt64BE(BigInt(bytes.length), 2);
            sock.end(Buffer.concat([head, bytes]));
            return;
        }
        const total = fs.statSync(entry.filePath).size;
        const head = Buffer.alloc(10);
        head.write('OK', 0, 'ascii');
        head.writeBigUInt64BE(BigInt(total), 2);
        sock.write(head);
        const start = offset > 0 ? offset : 0;
        if (start >= total) { sock.end(); return; }
        fs.createReadStream(entry.filePath, { start }).pipe(sock);
    }

    _json(res, status, obj) {
        const body = JSON.stringify(obj);
        res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Content-Length': Buffer.byteLength(body)
        });
        res.end(body);
    }

    _readBody(req, cap, cb) {
        const chunks = [];
        let total = 0;
        let done = false;
        req.on('data', (chunk) => {
            if (done) return;
            total += chunk.length;
            if (total > cap) { done = true; cb(new Error('file too large')); req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => { if (!done) { done = true; cb(null, Buffer.concat(chunks)); } });
        req.on('error', (err) => { if (!done) { done = true; cb(err); } });
    }

    _fetchRemote(url, redirectsLeft, cb) {
        let parsed;
        try { parsed = new URL(url); } catch (_) { cb(new Error('invalid url')); return; }
        const lib = parsed.protocol === 'https:' ? https : http;
        const req = lib.get(parsed, (resp) => {
            if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location && redirectsLeft > 0) {
                resp.resume();
                this._fetchRemote(new URL(resp.headers.location, url).toString(), redirectsLeft - 1, cb);
                return;
            }
            if (resp.statusCode !== 200) { resp.resume(); cb(new Error('remote status ' + resp.statusCode)); return; }
            this._readBody(resp, MAX_FILE_BYTES, cb);
        });
        req.on('error', cb);
        req.setTimeout(30000, () => { req.destroy(new Error('remote timeout')); });
    }

    galleryPageHtml() {
        return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            + '<title>Titan-Gallery Sync (Web)</title><style>'
            + 'body{background:#020617;color:#e2e8f0;font-family:system-ui;margin:0;padding:16px}'
            + 'h1{color:#34d399;font-size:18px}.bar{background:#0f172a;padding:12px;border-radius:12px;margin-bottom:12px}'
            + 'input,button{padding:8px;border-radius:8px;border:1px solid #334155;background:#020617;color:#fff}'
            + 'button{background:#059669;border-color:#059669;cursor:pointer;font-weight:700}'
            + '#grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}'
            + '.card{background:#0f172a;border-radius:10px;padding:8px}.card img,.card video{width:100%;height:110px;object-fit:cover;border-radius:6px;background:#000}'
            + '.nm{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mut{color:#94a3b8;font-size:11px}'
            + '</style></head><body>'
            + '<h1>Titan-Gallery Sync (Web)</h1>'
            + '<div class="bar"><input id="folder" value="Danphe" placeholder="Folder name"> '
            + '<input id="files" type="file" multiple> <button id="up">Upload & Sync</button><br><br>'
            + '<input id="url" style="width:55%" placeholder="Paste generated image/video URL"> '
            + '<input id="urlname" placeholder="File name (optional)"> <button id="imp">Import URL & Sync</button>'
            + '<div id="msg" class="mut"></div></div>'
            + '<div id="grid"></div>'
            + '<script>'
            + 'async function load(){const r=await fetch("/gallery/list");const d=await r.json();const g=document.getElementById("grid");g.innerHTML="";'
            + 'for(const e of d.files){const c=document.createElement("div");c.className="card";'
            + 'const media=e.mime.startsWith("video/")?("<video src=\\""+e.url+"\\" controls></video>"):("<img src=\\""+e.url+"\\" loading=\\"lazy\\">");'
            + 'c.innerHTML=media+"<div class=\\"nm\\">"+e.folder+"/"+e.name+"</div><div class=\\"mut\\">"+e.mime+" · "+e.size+"</div>";g.appendChild(c);}}'
            + 'document.getElementById("up").onclick=async()=>{const f=document.getElementById("files");const folder=document.getElementById("folder").value||"Danphe";'
            + 'for(const file of f.files){const buf=await file.arrayBuffer();const r=await fetch("/gallery/upload",{method:"POST",headers:{"X-Filename":encodeURIComponent(file.name),"X-Folder":encodeURIComponent(folder),"Content-Type":file.type||"application/octet-stream"},body:buf});'
            + 'document.getElementById("msg").textContent=file.name+": "+(await r.text());}load();};'
            + 'document.getElementById("imp").onclick=async()=>{const r=await fetch("/gallery/import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:document.getElementById("url").value,folder:document.getElementById("folder").value,name:document.getElementById("urlname").value})});'
            + 'document.getElementById("msg").textContent=await r.text();load();};load();'
            + '</script></body></html>';
    }

    handleHttp(req, res, urlPath) {
        const method = req.method || 'GET';
        if (method === 'OPTIONS') {
            res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type,X-Filename,X-Folder', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
            res.end();
            return true;
        }
        if (urlPath === '/gallery' && method === 'GET') {
            const html = this.galleryPageHtml();
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html) });
            res.end(html);
            return true;
        }
        if (urlPath === '/gallery/list' && method === 'GET') {
            this._json(res, 200, { files: this.listEntries() });
            return true;
        }
        if (urlPath.startsWith('/gallery/file/') && method === 'GET') {
            const id = decodeURIComponent(urlPath.slice('/gallery/file/'.length));
            const entry = this.offers.get(id);
            if (!entry || !fs.existsSync(entry.filePath)) { this._json(res, 404, { ok: false, error: 'not found' }); return true; }
            const stat = fs.statSync(entry.filePath);
            res.writeHead(200, { 'Content-Type': entry.mime, 'Content-Length': stat.size, 'Access-Control-Allow-Origin': '*' });
            fs.createReadStream(entry.filePath).pipe(res);
            return true;
        }
        if (urlPath === '/gallery/upload' && method === 'POST') {
            this._readBody(req, MAX_FILE_BYTES, (err, body) => {
                if (err) { this._json(res, 413, { ok: false, error: String(err.message || err) }); return; }
                let name = req.headers['x-filename'] || '';
                try { name = decodeURIComponent(name); } catch (_) { /* keep raw */ }
                let folder = req.headers['x-folder'] || '';
                try { folder = decodeURIComponent(folder); } catch (_) { /* keep raw */ }
                const entry = this.publishBuffer(name, folder, body, req.headers['content-type'] || '');
                this._json(res, 200, { ok: true, id: entry.id, name: entry.name, folder: entry.folder, size: entry.size, mime: entry.mime });
            });
            return true;
        }
        if (urlPath === '/gallery/import' && method === 'POST') {
            this._readBody(req, 64 * 1024, (err, body) => {
                if (err) { this._json(res, 413, { ok: false, error: String(err.message || err) }); return; }
                let parsed = {};
                try { parsed = JSON.parse(body.toString('utf8')); } catch (_) { this._json(res, 400, { ok: false, error: 'invalid json body' }); return; }
                this._fetchRemote(String(parsed.url || ''), 5, (ferr, remoteBody) => {
                    if (ferr) { this._json(res, 502, { ok: false, error: String(ferr.message || ferr) }); return; }
                    let name = sanitizeToken(parsed.name || '', '', 80);
                    if (!name) {
                        try { name = sanitizeToken(path.basename(new URL(String(parsed.url)).pathname), 'remote.bin', 80); }
                        catch (_) { name = 'remote.bin'; }
                    }
                    const entry = this.publishBuffer(name, parsed.folder || '', remoteBody, '');
                    this._json(res, 200, { ok: true, id: entry.id, name: entry.name, folder: entry.folder, size: entry.size, mime: entry.mime });
                });
            });
            return true;
        }
        this._json(res, 404, { ok: false, error: 'gallery route not found' });
        return true;
    }

    close(cb) {
        let pending = 0;
        const done = () => { pending--; if (pending <= 0 && cb) cb(); };
        if (this.tcpServer) { pending++; this.tcpServer.close(() => done()); this.tcpServer = null; }
        if (this.udpSocket) { pending++; const s = this.udpSocket; this.udpSocket = null; s.close(() => done()); }
        if (pending === 0 && cb) cb();
    }
}

module.exports = {
    GallerySyncServer,
    buildSyncPacket,
    buildUdpDatagram,
    buildFileWireText,
    mimeForName,
    sanitizeToken,
    REG_P2P_SYNC,
    LAN_BCAST_PORT,
    FILE_PIPE_PORT,
    COL_GALLERY,
    MAX_FILE_BYTES
};
