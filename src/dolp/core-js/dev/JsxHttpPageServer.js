const fs = require('fs');
const path = require('path');
const { getMainIp } = require('./NetworkUtils');
const { encodeQrSvg } = require('./QrSvgEncoder');

/**
 * JsxHttpPageServer.js
 * Zero-Regex JSX-to-HTTP Page Compiler + /siso/ip, /siso/pages, /siso/qr endpoints.
 */
class JsxHttpPageServer {
    constructor(options = {}) {
        this.entryFile = options.entryFile || null;
        this.projectDir = this.entryFile
            ? path.dirname(path.resolve(this.entryFile))
            : process.cwd();
    }

    getHttpDir() {
        return path.join(this.projectDir, 'http');
    }

    listHttpPages() {
        const dir = this.getHttpDir();
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir)
            .filter((f) => f.endsWith('.jsx'))
            .map((f) => f.slice(0, -4))
            .sort();
    }

    compileJsxToHtml(rawSource, pageTitle = 'Danphe') {
        let source = String(rawSource || '');
        let scriptBlock = '';
        const sStart = source.indexOf('/*HTTP_SCRIPT*/');
        const sEnd = source.indexOf('/*END_HTTP_SCRIPT*/');
        if (sStart !== -1 && sEnd !== -1 && sEnd > sStart) {
            scriptBlock = source.slice(sStart + '/*HTTP_SCRIPT*/'.length, sEnd).trim();
            source = source.slice(0, sStart);
        }

        const retIdx = source.indexOf('return (');
        let markup = '';
        if (retIdx !== -1) {
            const bodyStart = retIdx + 'return ('.length;
            const bodyEnd = source.lastIndexOf(');');
            markup = (bodyEnd > bodyStart ? source.slice(bodyStart, bodyEnd) : source.slice(bodyStart)).trim();
        } else {
            markup = source;
        }

        // Replace className= with class= (Zero-Regex)
        markup = markup.split('className=').join('class=');

        // Unwrap <style>{`...`}</style> (Zero-Regex)
        let styleIdx = markup.indexOf('<style>{`');
        while (styleIdx !== -1) {
            const closeIdx = markup.indexOf('`}</style>', styleIdx);
            if (closeIdx === -1) break;
            markup = markup.slice(0, styleIdx) + '<style>' +
                markup.slice(styleIdx + '<style>{`'.length, closeIdx) +
                '</style>' + markup.slice(closeIdx + '`}</style>'.length);
            styleIdx = markup.indexOf('<style>{`');
        }

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${pageTitle} · Danphe</title>
</head>
<body>
<div class="card-wrap">${markup}</div>
<script>
const $url = new URLSearchParams(location.search);
${scriptBlock}
</script>
</body>
</html>`;
    }

    handleRequest(urlPath, fullUrl, res) {
        if (urlPath === '/siso/ip') {
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(getMainIp());
            return true;
        }
        if (urlPath === '/siso/pages') {
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(this.listHttpPages().join('\n'));
            return true;
        }
        if (urlPath === '/siso/qr') {
            const qIdx = fullUrl.indexOf('?');
            const params = new URLSearchParams(qIdx !== -1 ? fullUrl.slice(qIdx + 1) : '');
            const targetUrl = params.get('url') || `http://${getMainIp()}:9090/`;
            const svg = encodeQrSvg(targetUrl, 240);
            res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
            res.end(svg);
            return true;
        }

        const cleanName = urlPath.startsWith('/') ? urlPath.slice(1) : urlPath;
        if (!cleanName || cleanName.includes('/') || cleanName.includes('\\') || cleanName.includes('..')) {
            return false;
        }
        const jsxPath = path.join(this.getHttpDir(), `${cleanName}.jsx`);
        if (!fs.existsSync(jsxPath)) return false;

        const raw = fs.readFileSync(jsxPath, 'utf8');
        const html = this.compileJsxToHtml(raw, cleanName.toUpperCase());
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return true;
    }
}

module.exports = { JsxHttpPageServer };
