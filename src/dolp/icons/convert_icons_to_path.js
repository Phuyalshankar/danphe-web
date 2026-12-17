'use strict';

const fs = require('fs');
const path = require('path');

function svgToPath(svg) {
    const paths = [];
    // 1. extract existing path d
    const pathRegex = /<path[^>]*d="([^"]+)"/g;
    let m;
    while ((m = pathRegex.exec(svg)) !== null) {
        paths.push(m[1]);
    }
    // 2. convert line
    const lineRegex = /<line[^>]*x1="([^"]+)"[^>]*y1="([^"]+)"[^>]*x2="([^"]+)"[^>]*y2="([^"]+)"/g;
    while ((m = lineRegex.exec(svg)) !== null) {
        paths.push(`M ${m[1]} ${m[2]} L ${m[3]} ${m[4]}`);
    }
    // 3. convert polyline
    const polylineRegex = /<polyline[^>]*points="([^"]+)"/g;
    while ((m = polylineRegex.exec(svg)) !== null) {
        const pts = m[1].trim().split(/[\s,]+/);
        if (pts.length >= 2) {
            let d = `M ${pts[0]} ${pts[1]}`;
            for (let i = 2; i < pts.length; i += 2) {
                if (pts[i + 1] !== undefined) d += ` L ${pts[i]} ${pts[i + 1]}`;
            }
            paths.push(d);
        }
    }
    // 4. convert polygon
    const polygonRegex = /<polygon[^>]*points="([^"]+)"/g;
    while ((m = polygonRegex.exec(svg)) !== null) {
        const pts = m[1].trim().split(/[\s,]+/);
        if (pts.length >= 2) {
            let d = `M ${pts[0]} ${pts[1]}`;
            for (let i = 2; i < pts.length; i += 2) {
                if (pts[i + 1] !== undefined) d += ` L ${pts[i]} ${pts[i + 1]}`;
            }
            d += ' Z';
            paths.push(d);
        }
    }
    // 5. convert rect
    const rectRegex = /<rect[^>]*x="([^"]+)"[^>]*y="([^"]+)"[^>]*width="([^"]+)"[^>]*height="([^"]+)"/g;
    while ((m = rectRegex.exec(svg)) !== null) {
        const x = parseFloat(m[1]), y = parseFloat(m[2]), w = parseFloat(m[3]), h = parseFloat(m[4]);
        paths.push(`M ${x} ${y} h ${w} v ${h} h -${w} Z`);
    }
    // 6. convert circle
    const circleRegex = /<circle[^>]*cx="([^"]+)"[^>]*cy="([^"]+)"[^>]*r="([^"]+)"/g;
    while ((m = circleRegex.exec(svg)) !== null) {
        const cx = parseFloat(m[1]), cy = parseFloat(m[2]), r = parseFloat(m[3]);
        paths.push(`M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 -${2 * r} 0`);
    }
    return paths.join(' ');
}

const jsonPath = path.join(__dirname, 'danphe_icons.json');
const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

let converted = 0;
for (const [key, icon] of Object.entries(raw)) {
    const p = svgToPath(icon.path || '');
    if (p.length > 0) {
        icon.pathData = p;
        converted++;
    } else {
        icon.pathData = icon.path || '';
    }
}

fs.writeFileSync(jsonPath, JSON.stringify(raw, null, 2), 'utf8');
console.log(`✅ Normalized ${converted} of ${Object.keys(raw).length} icons into pure SVG pathData!`);
