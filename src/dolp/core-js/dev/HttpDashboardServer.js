/**
 * HttpDashboardServer.js
 * Danphe-Native Pro
 *
 * Dedicated HTTP Server serving Developer Dashboard, Live Device Status API, and APK Downloads.
 * Kept strictly under 140 lines.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { renderDashboardHtml } = require('./DashboardTemplate');
const { getMainIp, getLocalIps } = require('./NetworkUtils');
const { JsxHttpPageServer } = require('./JsxHttpPageServer');
const { GallerySyncServer } = require('./GallerySyncServer');

class HttpDashboardServer {
    /**
     * @param {object} options
     * @param {number} [options.port=9090]
     * @param {number} [options.tcpPort=9091]
     */
    constructor(options = {}) {
        this.port = options.port !== undefined ? options.port : 9090;
        this.tcpPort = options.tcpPort !== undefined ? options.tcpPort : 9091;
        this.server = null;
        this.devicesProvider = null; // function returning array of devices
        this.hotpatchesCount = 0;
        this.apkPath = options.apkPath || null;
        this.entryFile = options.entryFile || null;
        this.repoRoot = options.repoRoot || null;
        this.jsxHttpServer = new JsxHttpPageServer({ entryFile: this.entryFile });
        const galleryProjDir = this.entryFile ? path.dirname(path.resolve(this.entryFile)) : process.cwd();
        this.gallerySync = new GallerySyncServer({
            storageDir: path.join(galleryProjDir, 'titan_disk', 'gallery')
        });
        this._flipStorePromise = null;
    }

    _getFlipStore() {
        if (!this._flipStorePromise) {
            const ExternalDB = require('../../../database/ExternalDB');
            const projDir = this.entryFile ? path.dirname(path.resolve(this.entryFile)) : process.cwd();
            const type = String(process.env.DANPHE_FLIP_DB_TYPE || 'titan').toLowerCase();
            const cfg = { type };
            if (type === 'titan') cfg.filePath = path.join(projDir, 'titan_data.wal');
            else if (type === 'sqlite') cfg.filePath = process.env.DANPHE_FLIP_DB_FILE || path.join(projDir, 'danphe_flip.sqlite');
            else cfg.url = process.env.DANPHE_FLIP_DB_URL || process.env.DANPHE_DB_URL || process.env.DANPHE_MONGO_URL || '';
            this._flipStorePromise = ExternalDB.createDatabase(cfg);
        }
        return this._flipStorePromise;
    }

    getRepoRoot() {
        return this.repoRoot || process.cwd();
    }

    getDistDir() {
        if (this.entryFile) {
            return path.join(path.dirname(path.resolve(this.entryFile)), 'dist');
        }
        return path.join(process.cwd(), 'dist');
    }

    listApkBuilds() {
        const repoRoot = path.resolve(this.getRepoRoot());
        const projectDist = path.resolve(this.getDistDir());
        const isExternalProject = !projectDist.toLowerCase().startsWith(repoRoot.toLowerCase());
        // Never leak another project's shared Gradle APK into an external app's dashboard!
        const searchDirs = isExternalProject
            ? [projectDist]
            : [
                projectDist,
                path.join(repoRoot, 'android/app/build/outputs/apk/release'),
                path.join(repoRoot, 'android/app/build/outputs/apk/debug'),
                path.join(repoRoot, 'dist'),
                path.join(repoRoot, 'scaffold-app/dist')
            ];
        const byName = new Map();
        for (const dir of searchDirs) {
            if (!fs.existsSync(dir)) continue;
            for (const fname of fs.readdirSync(dir)) {
                if (!fname.endsWith('.apk')) continue;
                const fullPath = path.join(dir, fname);
                const stat = fs.statSync(fullPath);
                if (!stat.isFile()) continue;
                const prev = byName.get(fname);
                if (prev && prev.mtimeMs >= stat.mtimeMs) continue;
                let prio = 10;
                if (fname.startsWith('app-v')) {
                    const v = parseInt(fname.slice(5, fname.length - 4), 10);
                    prio = 1000 + (Number.isNaN(v) ? 0 : v);
                } else if (fname === 'app-release.apk') prio = 900;
                else if (fname === 'app-debug.apk') prio = 800;
                else if (fname === 'app-release-unsigned.apk') prio = 100;
                byName.set(fname, {
                    name: fname,
                    ver: prio,
                    signed: fname !== 'app-release-unsigned.apk',
                    mtimeMs: stat.mtimeMs,
                    sizeMb: (stat.size / (1024 * 1024)).toFixed(2) + ' MB',
                    mtime: stat.mtime.toLocaleString(),
                    path: fullPath
                });
            }
        }
        const builds = Array.from(byName.values());
        builds.sort((a, b) => (b.signed - a.signed) || (b.mtimeMs - a.mtimeMs) || (b.ver - a.ver));
        return builds;
    }

    isNativeDolpV3(filePath) {
        try {
            if (!fs.existsSync(filePath)) return false;
            const st = fs.statSync(filePath);
            if (!st.isFile() || st.size < 24) return false;
            const fd = fs.openSync(filePath, 'r');
            const hdr = Buffer.alloc(6);
            fs.readSync(fd, hdr, 0, 6, 0);
            fs.closeSync(fd);
            return hdr[0] === 0x44 && hdr[1] === 0x4F && hdr[2] === 0x4C && hdr[3] === 0x50 && hdr.readUInt16LE(4) >= 0x0300;
        } catch (_) {
            return false;
        }
    }

    resolvePrimaryDolpPath() {
        const builds = this.listDolpBuilds();
        const exact = builds.find(d => d.name === 'app.dolp');
        return exact ? exact.path : (builds[0] ? builds[0].path : null);
    }

    listDolpBuilds() {
        const repoRoot = this.getRepoRoot();
        const dirs = [
            path.join(repoRoot, 'android/app/src/main/assets'),
            this.getDistDir(),
            path.join(repoRoot, 'dist')
        ];
        const seen = new Set();
        const items = [];
        for (const dir of dirs) {
            if (!fs.existsSync(dir)) continue;
            for (const fname of fs.readdirSync(dir)) {
                if (!fname.endsWith('.dolp') || seen.has(fname)) continue;
                const fullPath = path.join(dir, fname);
                if (!this.isNativeDolpV3(fullPath)) continue;
                const stat = fs.statSync(fullPath);
                seen.add(fname);
                let signed = false;
                if (stat.size >= 73) {
                    const buf = fs.readFileSync(fullPath);
                    const off = buf.length - 49;
                    signed = buf[off] === 0x44 && buf[off + 1] === 0x53 && buf[off + 2] === 0x49 && buf[off + 3] === 0x47;
                }
                items.push({
                    name: fname,
                    signed,
                    sizeBytes: stat.size,
                    sizeKb: (stat.size / 1024).toFixed(2) + ' KB',
                    mtime: stat.mtime.toLocaleString(),
                    path: fullPath
                });
            }
        }
        return items;
    }

    start(callback) {
        this.server = http.createServer((req, res) => {
            const urlPath = req.url.split('?')[0];

            if (urlPath === '/' || urlPath === '/dashboard' || urlPath === '/index.html') {
                const mainIp = getMainIp();
                const allIps = getLocalIps();
                const devices = this.devicesProvider ? this.devicesProvider() : [];
                const apkBuilds = this.listApkBuilds();
                const latestApk = apkBuilds[0] || null;
                const dolpBuilds = this.listDolpBuilds();
                const primaryDolp = this.resolvePrimaryDolpPath();
                const dolpStat = primaryDolp && fs.existsSync(primaryDolp) ? fs.statSync(primaryDolp) : null;
                const exeFile = path.join(this.getRepoRoot(), 'dist/danphe_desktop.exe');
                const exeStat = fs.existsSync(exeFile) ? fs.statSync(exeFile) : null;

                const html = renderDashboardHtml({
                    mainIp,
                    allIps,
                    httpPort: this.port,
                    tcpPort: this.tcpPort,
                    devices,
                    apkName: latestApk ? latestApk.name : 'DanpheNativePro.apk',
                    apkSize: latestApk ? latestApk.sizeMb : 'Not built yet',
                    apkMtime: latestApk ? latestApk.mtime : '-',
                    apkBuilds,
                    dolpBuilds,
                    dolpSize: dolpStat ? (dolpStat.size / 1024).toFixed(2) + ' KB' : (dolpBuilds[0] ? dolpBuilds[0].sizeKb : 'Not built yet'),
                    dolpMtime: dolpStat ? dolpStat.mtime.toLocaleString() : (dolpBuilds[0] ? dolpBuilds[0].mtime : '-'),
                    exeSize: exeStat ? (exeStat.size / (1024 * 1024)).toFixed(2) + ' MB' : 'Not built yet',
                    exeMtime: exeStat ? exeStat.mtime.toLocaleString() : '-',
                    hotpatchCount: this.hotpatchesCount
                });
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(html);
            } else if (urlPath === '/db' || urlPath === '/api/db' || urlPath.startsWith('/api/db/')) {
                const { handleDbAdminRequest } = require('../../../db/DbAdminHandler');
                handleDbAdminRequest(req, res, req.url, this);
            } else if (urlPath === '/api/status' || urlPath === '/dolphin/server') {
                const mainIp = getMainIp();
                const devices = this.devicesProvider ? this.devicesProvider() : [];
                const statusPayload = JSON.stringify({
                    mainIp,
                    tcpPort: this.tcpPort,
                    httpPort: this.port,
                    devices,
                    hotpatchesCount: this.hotpatchesCount
                });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(statusPayload);
            } else if (urlPath === '/download-apk' || urlPath.startsWith('/download-apk/')) {
                const requestedName = urlPath.startsWith('/download-apk/')
                    ? path.basename(urlPath.slice('/download-apk/'.length))
                    : null;
                this.serveApkDownload(res, requestedName);
            } else if (urlPath === '/download-exe') {
                const exeFile = path.join(this.getRepoRoot(), 'dist/danphe_desktop.exe');
                if (fs.existsSync(exeFile)) {
                    const stat = fs.statSync(exeFile);
                    res.writeHead(200, {
                        'Content-Type': 'application/octet-stream',
                        'Content-Length': stat.size,
                        'Content-Disposition': 'attachment; filename="danphe_desktop.exe"'
                    });
                    fs.createReadStream(exeFile).pipe(res);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('danphe_desktop.exe not built');
                }
            } else if (urlPath === '/app_dolp.h') {
                const dolpPath = this.resolvePrimaryDolpPath();
                if (dolpPath && fs.existsSync(dolpPath)) {
                    const buf = fs.readFileSync(dolpPath);
                    const hexBytes = Array.from(buf).map(b => '0x' + b.toString(16).padStart(2, '0')).join(', ');
                    const hdr = `// Auto-generated Danphe DOLP v3 Flash Capsule (${buf.length} bytes)\n#pragma once\n#include <stdint.h>\nstatic const uint8_t app_dolp[${buf.length}] = { ${hexBytes} };\nstatic const unsigned int app_dolp_len = ${buf.length};\n`;
                    res.writeHead(200, {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'Content-Disposition': 'attachment; filename="app_dolp.h"'
                    });
                    res.end(hdr);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('app.dolp not built');
                }
            } else if (urlPath === '/log') {
                let body = '';
                req.on('data', chunk => { body += chunk; });
                req.on('end', () => {
                    try {
                        const parsed = JSON.parse(body);
                        console.log(`📱 [Android Log ${parsed.tag}]`, parsed.message || parsed.error || body);
                    } catch (_) {
                        console.log(`📱 [Android Log]`, body);
                    }
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end('{"ok":true}');
                });
            } else if (urlPath === '/api/dolp') {
                const mainIp = getMainIp();
                const items = this.listDolpBuilds().map(d => ({
                    name: d.name,
                    signed: d.signed,
                    sizeBytes: d.sizeBytes,
                    sizeKb: d.sizeKb,
                    mtime: d.mtime,
                    downloadUrl: `http://${mainIp}:${this.port}/dolp/${d.name}`,
                    tokenUrl: `http://${mainIp}:${this.port}/dolp-token/${d.name}`
                }));
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ packages: items }));
            } else if (urlPath.startsWith('/dolp/')) {
                const name = path.basename(decodeURIComponent(urlPath.slice('/dolp/'.length)));
                const item = this.listDolpBuilds().find(d => d.name === name);
                if (item) {
                    res.writeHead(200, {
                        'Content-Type': 'application/octet-stream',
                        'Content-Length': item.sizeBytes,
                        'Content-Disposition': `attachment; filename="${item.name}"`,
                        'Access-Control-Allow-Origin': '*'
                    });
                    fs.createReadStream(item.path).pipe(res);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('.dolp package not found');
                }
            } else if (urlPath.startsWith('/dolp-token/')) {
                const name = path.basename(decodeURIComponent(urlPath.slice('/dolp-token/'.length)));
                const item = this.listDolpBuilds().find(d => d.name === name);
                if (item) {
                    const token = 'DOLP1:' + fs.readFileSync(item.path).toString('base64');
                    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
                    res.end(token);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('.dolp package not found');
                }
            } else if (urlPath === '/app.dolp') {
                const dolpPath = this.resolvePrimaryDolpPath();
                if (dolpPath && fs.existsSync(dolpPath)) {
                    const stat = fs.statSync(dolpPath);
                    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': stat.size, 'Access-Control-Allow-Origin': '*' });
                    fs.createReadStream(dolpPath).pipe(res);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('app.dolp Not Built');
                }
            } else if (urlPath.startsWith('/assets/')) {
                let rawRel = decodeURIComponent(urlPath.slice('/assets/'.length)).split('..').join('');
                while (rawRel.startsWith('/')) rawRel = rawRel.slice(1);
                const relName = path.basename(rawRel);
                const projRoot = this.entryFile ? path.dirname(path.resolve(this.entryFile)) : process.cwd();
                const candidates = [
                    path.join(projRoot, 'assets', rawRel),
                    path.join(projRoot, 'assets', relName),
                    path.join(projRoot, 'assets', 'images', relName),
                    path.join(projRoot, relName),
                    path.resolve(__dirname, '../../icons', relName)
                ];
                const assetFile = candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile());
                if (assetFile) {
                    const stat = fs.statSync(assetFile);
                    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': stat.size });
                    fs.createReadStream(assetFile).pipe(res);
                } else {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('Asset Not Found');
                }
            } else if (urlPath === '/gallery' || urlPath.startsWith('/gallery/')) {
                this.gallerySync.handleHttp(req, res, urlPath);
            } else if (!this.jsxHttpServer.handleRequest(urlPath, req.url, res)) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('Not Found');
            }
        });

        this.gallerySync.startTcp();
        this.server.listen(this.port, () => {
            const mainIp = getMainIp();
            console.log(`🌐 [HTTP Dashboard] Live developer dashboard available at http://${mainIp}:${this.port} (or http://localhost:${this.port})`);
            console.log(`🖼️  [Titan-Gallery Sync] Web upload page at http://${mainIp}:${this.port}/gallery (phones sync via LAN p2p_ch3)`);
            console.log(`🗄️  [TitanDB Console] Live database admin available at http://${mainIp}:${this.port}/db (or http://localhost:${this.port}/db)`);
            if (callback) callback();
        });
    }

    serveApkDownload(res, requestedName = null) {
        const distDir = this.getDistDir();
        const builds = this.listApkBuilds();
        let foundPath = null;
        let downloadName = 'DanpheNativePro.apk';

        if (requestedName && requestedName.endsWith('.apk')) {
            const match = builds.find(b => b.name === requestedName);
            if (match) {
                foundPath = match.path;
                downloadName = match.name;
            }
        }
        if (!foundPath && builds.length > 0) {
            foundPath = builds[0].path;
            downloadName = builds[0].name;
        }
        if (!foundPath && this.apkPath && fs.existsSync(this.apkPath)) {
            foundPath = this.apkPath;
            downloadName = path.basename(this.apkPath);
        }

        if (foundPath) {
            const stat = fs.statSync(foundPath);
            res.writeHead(200, {
                'Content-Type': 'application/vnd.android.package-archive',
                'Content-Length': stat.size,
                'Content-Disposition': `attachment; filename="${downloadName}"`
            });
            fs.createReadStream(foundPath).pipe(res);
        } else {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('No APK built yet. Run `danphe-pro apk` first.');
        }
    }

    updateStats(hotpatches) {
        this.hotpatchesCount = hotpatches;
    }

    stop(callback) {
        if (this.gallerySync) this.gallerySync.close();
        if (this.server) {
            this.server.close(callback);
        } else if (callback) {
            callback();
        }
    }
}

module.exports = HttpDashboardServer;
