/**
 * NetworkUtils.js
 * Danphe-Native Pro
 *
 * Network interface detector for Local PC IPs, WiFi, and Ethernet.
 * Exports getIp() and getAllIps() for dynamic Hotpatch and Relay resolution.
 * ZERO-REGEX, ZERO-JSON. Kept strictly under 60 lines.
 */

'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');

function getLocalIps() {
    const interfaces = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                ips.push(iface.address);
            }
        }
    }
    return ips.length > 0 ? ips : ['127.0.0.1'];
}

function getMainIp() {
    const ips = getLocalIps();
    return ips[0] || '127.0.0.1';
}

function getIp() {
    return getMainIp();
}

function getAllIps() {
    return getLocalIps();
}

function saveHostIp(targetDir, port = null) {
    const ip = getMainIp();
    try {
        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
        const filePath = path.join(targetDir, 'dev_host.txt');
        const envPort = port || process.env.DANPHE_HOTPATCH_PORT || null;
        let existingPort = null;
        if (!envPort && fs.existsSync(filePath)) {
            const cur = fs.readFileSync(filePath, 'utf8').trim();
            const idx = cur.indexOf(':');
            if (idx > 0) existingPort = cur.slice(idx + 1).trim();
        }
        const finalPort = envPort || existingPort;
        const entry = finalPort ? `${ip.trim()}:${finalPort}` : ip.trim();
        fs.writeFileSync(filePath, entry, 'utf8');
        return filePath;
    } catch (_) {
        return null;
    }
}

module.exports = {
    getLocalIps,
    getMainIp,
    getIp,
    getAllIps,
    saveHostIp
};
