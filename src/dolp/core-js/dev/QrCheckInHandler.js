'use strict';

/**
 * QrCheckInHandler.js
 * Danphe-Native Pro — Generic Browser QR Check-In & One-Way Alert Endpoint
 *
 * Flow (Zero app install for guest/patient/customer):
 *  1) Sticker QR points to: http://<host>:<port>/qr?id=<LABEL>   (e.g. BED-04, TABLE-7, ROOM-205)
 *  2) Guest scans QR -> browser hits GET /qr?id=<LABEL>
 *     Server captures client IPv4 + LABEL, stores in `qr_devices`, and broadcasts
 *     official 'TB' (0x2A) frame to all connected apps (shows instantly in RightRail QR mode!).
 *  3) Guest taps big Alert button -> POST /qr/alert -> stores in target col (default `p2p_ch4`)
 *     and broadcasts official 'TB' (0x2A) frame straight to the live Alert Board.
 *
 * Zero hardcoding, zero regex, strictly <= 1000 lines.
 */

function cleanClientIp(req) {
    const raw = String((req && req.socket && req.socket.remoteAddress) || '').trim();
    if (raw.startsWith('::ffff:')) return raw.slice(7);
    if (raw === '::1') return '127.0.0.1';
    return raw;
}

function makeSafeId(label) {
    let out = 'qr_';
    const low = String(label || '').toLowerCase();
    for (let i = 0; i < low.length && out.length < 32; i++) {
        const c = low.charCodeAt(i);
        const isAz = c >= 97 && c <= 122;
        const isNum = c >= 48 && c <= 57;
        if (isAz || isNum) out += low[i];
        else if (low[i] === ' ' || low[i] === '-' || low[i] === '_') out += '_';
    }
    return out.length > 3 ? out : 'qr_node';
}

function escapeHtml(s) {
    return String(s || '')
        .split('&').join('&amp;')
        .split('<').join('&lt;')
        .split('>').join('&gt;')
        .split('"').join('&quot;');
}

function pad2(n) {
    return n < 10 ? '0' + n : String(n);
}

function buildTbCrudFrame(col, data) {
    const payloadBuf = Buffer.from(JSON.stringify({ col, data }), 'utf8');
    const pkt = Buffer.alloc(24 + payloadBuf.length);
    pkt[0] = 0x54; // 'T'
    pkt[1] = 0x42; // 'B'
    pkt[2] = 0x01; // ver
    pkt[3] = 0x2A; // CRUD upsert
    pkt.writeInt32BE(payloadBuf.length, 12);
    payloadBuf.copy(pkt, 24);
    return pkt;
}

function renderQrPage(label, ip, col, sentMsg) {
    const safeLabel = escapeHtml(label);
    const safeIp = escapeHtml(ip);
    const safeCol = escapeHtml(col);
    const banner = sentMsg
        ? `<div style="margin-top:16px;padding:12px;border-radius:12px;background:#065f46;color:#ecfdf5;font-weight:700;">${escapeHtml(sentMsg)}</div>`
        : '';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeLabel}</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:20px;}
  .card{width:100%;max-width:380px;background:#0f172a;border:1px solid #1e293b;border-radius:20px;padding:24px;text-align:center;}
  .tag{display:inline-block;padding:4px 12px;border-radius:999px;background:#0f766e;color:#ccfbf1;font-size:12px;font-weight:700;}
  h1{margin:14px 0 6px;font-size:32px;letter-spacing:0.5px;color:#fcd34d;}
  .ip{color:#94a3b8;font-size:13px;margin-bottom:20px;}
  input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:1px solid #334155;background:#020617;color:#f8fafc;font-size:15px;margin-bottom:14px;}
  button{width:100%;padding:16px;border:0;border-radius:14px;background:#e11d48;color:#fff;font-size:18px;font-weight:800;cursor:pointer;}
  button:active{transform:scale(0.98);}
</style>
</head>
<body>
  <div class="card">
    <span class="tag">CONNECTED</span>
    <h1>${safeLabel}</h1>
    <div class="ip">Device IP: ${safeIp}</div>
    <form method="POST" action="/qr/alert">
      <input type="hidden" name="id" value="${safeLabel}" />
      <input type="hidden" name="col" value="${safeCol}" />
      <input type="text" name="note" placeholder="Optional note..." maxlength="80" />
      <button type="submit">SEND ALERT</button>
    </form>
    ${banner}
  </div>
</body>
</html>`;
}

function parseFormBody(raw) {
    const out = {};
    const pairs = String(raw || '').split('&');
    for (let i = 0; i < pairs.length; i++) {
        const kv = pairs[i];
        const eq = kv.indexOf('=');
        if (eq <= 0) continue;
        const k = decodeURIComponent(kv.slice(0, eq).split('+').join(' '));
        const v = decodeURIComponent(kv.slice(eq + 1).split('+').join(' '));
        out[k] = v;
    }
    return out;
}

async function handleQrRequest(req, res, rawUrl, httpServer) {
    const qIdx = rawUrl.indexOf('?');
    const urlPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    if (urlPath !== '/qr' && urlPath !== '/qr/alert') return false;

    const params = qIdx >= 0 ? parseFormBody(rawUrl.slice(qIdx + 1)) : {};
    const clientIp = cleanClientIp(req);
    const now = new Date();
    const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

    const emitRecord = async (col, doc) => {
        try {
            const store = await httpServer._getFlipStore();
            await store.put(col, doc);
        } catch (_) {}
        if (typeof httpServer.crudBroadcaster === 'function') {
            try { httpServer.crudBroadcaster(buildTbCrudFrame(col, doc)); } catch (_) {}
        }
    };

    if (urlPath === '/qr' && req.method === 'GET') {
        const label = String(params.id || params.label || params.name || '').trim() || clientIp || 'QR-NODE';
        const col = String(params.col || 'p2p_ch4').trim() || 'p2p_ch4';
        const safeId = makeSafeId(label);
        const doc = {
            _id: safeId,
            id: safeId,
            deviceId: safeId,
            username: label,
            model: label,
            ip: clientIp,
            status: 'ONLINE',
            time: timeStr,
            lastSeen: Date.now()
        };
        await emitRecord('qr_devices', doc);
        console.log(`📷 [QR Check-In] ${label} (${clientIp}) -> qr_devices`);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(renderQrPage(label, clientIp, col, ''));
        return true;
    }

    if (urlPath === '/qr/alert' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
            if (body.length > 8192) req.destroy();
        });
        req.on('end', async () => {
            const form = parseFormBody(body);
            const label = String(form.id || params.id || 'QR-NODE').trim();
            const note = String(form.note || '').trim();
            const col = String(form.col || params.col || 'p2p_ch4').trim() || 'p2p_ch4';
            const message = note ? `${label}: ${note}` : label;
            const docId = `qr_al_${Date.now()}`;
            const alertDoc = {
                _id: docId,
                id: docId,
                deviceId: makeSafeId(label),
                ts: String(Date.now()),
                sender: `${label} (${clientIp})`,
                message,
                tag: String(form.group || params.group || '').trim(),
                time: timeStr,
                status: '●'
            };
            await emitRecord(col, alertDoc);
            console.log(`🔔 [QR Alert] ${message} from ${clientIp} -> ${col}`);
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(renderQrPage(label, clientIp, col, `Alert sent: ${message}`));
        });
        return true;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
    return true;
}

module.exports = { handleQrRequest, buildTbCrudFrame };
