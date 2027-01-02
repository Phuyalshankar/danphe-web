'use strict';

// GallerySync parity lock: a file uploaded from the web must announce itself
// on the LAN in the exact wire format TitanP2pSyncEngine consumes
// (senderId u32BE + REG_P2P_SYNC packet, collection p2p_ch3, FILE| text),
// and must serve its bytes over the TitanFastFilePipe TCP protocol
// ('FT' + idLen + flags + offsetBE -> 'OK' + totalBE + bytes), so phones
// receive web-published media with zero native changes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

const { GallerySyncServer, REG_P2P_SYNC } = require('../src/dolp/core-js/dev/GallerySyncServer');

function ftRequest(port, id, flags, offset) {
    return new Promise((resolve, reject) => {
        const idBytes = Buffer.from(id, 'utf8');
        const head = Buffer.alloc(12 + idBytes.length);
        head.write('FT', 0, 'ascii');
        head[2] = idBytes.length;
        head[3] = flags;
        head.writeBigUInt64BE(BigInt(offset || 0), 4);
        idBytes.copy(head, 12);
        const chunks = [];
        const sock = net.connect(port, '127.0.0.1', () => sock.write(head));
        sock.on('data', (c) => chunks.push(c));
        sock.on('end', () => resolve(Buffer.concat(chunks)));
        sock.on('close', () => resolve(Buffer.concat(chunks)));
        sock.on('error', reject);
        sock.setTimeout(5000, () => { sock.destroy(); reject(new Error('ft timeout')); });
    });
}

function parseDatagram(datagram) {
    const senderId = datagram.readUInt32BE(0);
    const pkt = datagram.subarray(4);
    const reg = pkt.readUInt16BE(0);
    const msgId = pkt.readUInt32BE(2);
    const colLen = pkt[6], nameLen = pkt[7], tagLen = pkt[8];
    let p = 9;
    const col = pkt.subarray(p, p + colLen).toString('utf8'); p += colLen;
    const name = pkt.subarray(p, p + nameLen).toString('utf8'); p += nameLen;
    const tag = pkt.subarray(p, p + tagLen).toString('utf8'); p += tagLen;
    const text = pkt.subarray(p).toString('utf8');
    return { senderId, reg, msgId, col, name, tag, text };
}

test('web gallery upload announces FILE| on p2p_ch3 and serves FT pipe bytes', async (t) => {
    const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe-gallery-'));
    const captured = [];
    const sync = new GallerySyncServer({
        storageDir,
        tcpPort: 0,
        senderId: 0x12345678,
        senderName: 'Web-PC',
        announceHost: '127.0.0.1',
        udpSend: (buf) => captured.push(Buffer.from(buf))
    });
    const tcpServer = sync.startTcp();
    await new Promise((resolve) => tcpServer.on('listening', resolve));
    const tcpPort = tcpServer.address().port;

    const httpServer = http.createServer((req, res) => {
        sync.handleHttp(req, res, req.url.split('?')[0]);
    });
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const httpPort = httpServer.address().port;

    t.after(async () => {
        await new Promise((resolve) => httpServer.close(resolve));
        await new Promise((resolve) => sync.close(resolve));
        fs.rmSync(storageDir, { recursive: true, force: true });
    });

    const pngBytes = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5]);
    const up = await fetch(`http://127.0.0.1:${httpPort}/gallery/upload`, {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent('diwali-card.png'), 'X-Folder': encodeURIComponent('Dipa-Knitting'), 'Content-Type': 'image/png' },
        body: pngBytes
    });
    const upJson = await up.json();
    assert.equal(up.ok, true);
    assert.equal(upJson.ok, true);
    assert.equal(upJson.folder, 'Dipa-Knitting');
    assert.ok(captured.length >= 1, 'UDP announce must be captured');

    const parsed = parseDatagram(captured[0]);
    assert.equal(parsed.senderId, 0x12345678);
    assert.equal(parsed.reg, REG_P2P_SYNC);
    assert.equal(parsed.col, 'p2p_ch3');
    assert.equal(parsed.tag, 'Dipa-Knitting');
    assert.equal(parsed.text, `FILE|${upJson.id}|127.0.0.1:${tcpPort}|${pngBytes.length}|image/png|diwali-card.png`);

    const list = await (await fetch(`http://127.0.0.1:${httpPort}/gallery/list`)).json();
    assert.equal(list.files.length, 1);
    assert.equal(list.files[0].name, 'diwali-card.png');

    const thumb = await ftRequest(tcpPort, upJson.id, 1, 0);
    assert.equal(thumb.subarray(0, 2).toString('ascii'), 'OK');
    assert.equal(Number(thumb.readBigUInt64BE(2)), pngBytes.length);
    assert.deepEqual(thumb.subarray(10), pngBytes);

    const resumed = await ftRequest(tcpPort, upJson.id, 0, 5);
    assert.equal(resumed.subarray(0, 2).toString('ascii'), 'OK');
    assert.equal(Number(resumed.readBigUInt64BE(2)), pngBytes.length);
    assert.deepEqual(resumed.subarray(10), pngBytes.subarray(5));

    const missing = await ftRequest(tcpPort, 'no-such-id', 0, 0);
    assert.equal(missing.subarray(0, 2).toString('ascii'), 'NO');
});

test('web gallery import fetches a generated image URL and announces it', async (t) => {
    const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danphe-gallery-'));
    const captured = [];
    const sync = new GallerySyncServer({
        storageDir,
        tcpPort: 0,
        announceHost: '127.0.0.1',
        udpSend: (buf) => captured.push(Buffer.from(buf))
    });
    const tcpServer = sync.startTcp();
    await new Promise((resolve) => tcpServer.on('listening', resolve));

    const remoteBytes = Buffer.from('generated-image-bytes-1234567890');
    const remote = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        res.end(remoteBytes);
    });
    await new Promise((resolve) => remote.listen(0, '127.0.0.1', resolve));
    const remotePort = remote.address().port;

    const httpServer = http.createServer((req, res) => sync.handleHttp(req, res, req.url.split('?')[0]));
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const httpPort = httpServer.address().port;

    t.after(async () => {
        await new Promise((resolve) => httpServer.close(resolve));
        await new Promise((resolve) => remote.close(resolve));
        await new Promise((resolve) => sync.close(resolve));
        fs.rmSync(storageDir, { recursive: true, force: true });
    });

    const res = await fetch(`http://127.0.0.1:${httpPort}/gallery/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: `http://127.0.0.1:${remotePort}/gen/photo42.jpg`, folder: 'Thumbnails' })
    });
    const json = await res.json();
    assert.equal(json.ok, true, JSON.stringify(json));
    assert.equal(json.name, 'photo42.jpg');
    assert.equal(json.mime, 'image/jpeg');
    assert.equal(json.folder, 'Thumbnails');
    assert.ok(captured.length >= 1, 'import must announce on LAN');
    const parsed = parseDatagram(captured[0]);
    assert.ok(parsed.text.startsWith(`FILE|${json.id}|`), parsed.text);
    assert.ok(parsed.text.endsWith('|image/jpeg|photo42.jpg'), parsed.text);
});
