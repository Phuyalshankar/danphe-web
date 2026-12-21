'use strict';

const TitanLogicCompiler = require('../compiler/TitanLogicCompiler');
const TitanPatro = require('../core/TitanPatro');

let svgIdSeq = 0;

function esc(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function fmtCompact(v) {
    const n = Number(v);
    if (!isFinite(n)) return String(v || '0');
    const a = Math.abs(n);
    if (a >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
    if (a >= 10000) return `${(n / 1000).toFixed(1)}k`;
    if (Math.abs(n - Math.round(n)) < 0.01) return String(Math.round(n));
    return n.toFixed(1);
}

function rxNum(props) {
    const raw = props.rx !== undefined ? props.rx : (props.bus !== undefined ? props.bus : '');
    if (raw && typeof raw === 'object' && raw.reg !== undefined) return String(raw.reg);
    if (typeof raw === 'number') return String(raw);
    return String(raw || '');
}

function rxSlotNum(props) {
    if (props.slot !== undefined) return Number(props.slot) || 0;
    if (props.rx && typeof props.rx === 'object' && props.rx.slot !== undefined) return Number(props.rx.slot) || 0;
    return 0;
}

function rxNameAttr(props) {
    const raw = props.rx !== undefined ? props.rx : props.bus;
    if (raw && typeof raw === 'object' && raw.fullName) return ` data-rx-name="${esc(raw.fullName)}"`;
    return '';
}

function resolveThresholdColor(thresholdsRaw, val, fallback = '#10b981') {
    let col = fallback;
    if (!thresholdsRaw) return col;
    for (const t of thresholdsRaw.split(',')) {
        const p = t.split(':');
        const tv = parseFloat(p[0]);
        if (!isNaN(tv) && val >= tv && p[1]) col = p[1];
    }
    return col;
}

function buildGaugeSvgHtml(spec, liveValOverride, customVariant) {
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const liveVal = (liveValOverride !== undefined && liveValOverride !== null && !isNaN(Number(liveValOverride)))
        ? Number(liveValOverride)
        : Number(kv.val || 0);
    const min = Number(kv.min || 0);
    const max = Number(kv.max || 100) || 100;
    const frac = Math.max(0, Math.min(1, (liveVal - min) / Math.max(1e-6, max - min)));
    const unit = kv.u || '';
    const sub = kv.sub || '';
    const variant = (customVariant || kv.v || 'semi').toLowerCase();
    const tgt = kv.tgt !== undefined ? Number(kv.tgt) : null;
    const strokeCol = resolveThresholdColor(kv.th, liveVal, '#10b981');

    const isSemi = variant === 'semi';
    const isNeedle = variant === 'needle';
    const sweepMax = isSemi ? 180 : (isNeedle ? 240 : 270);
    const startDeg = isSemi ? 180 : (isNeedle ? 150 : 135);
    const cy = isSemi ? 102 : 76;
    const cx = 90;
    const r = isSemi ? 62 : 54;
    const vbH = isSemi ? 128 : 148;
    const pt = (deg, rad = r) => {
        const a = (deg * Math.PI) / 180;
        return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
    };
    const [sx, sy] = pt(startDeg);
    const [ex, ey] = pt(startDeg + sweepMax);
    const [vx, vy] = pt(startDeg + sweepMax * frac);
    const arcFlag = (sweepMax * frac) > 180 ? 1 : 0;
    const fullFlag = sweepMax > 180 ? 1 : 0;
    const sw = isSemi ? 12 : 11;

    let tgtLine = '';
    if (tgt !== null && !isNaN(tgt)) {
        const tf = Math.max(0, Math.min(1, (tgt - min) / Math.max(1e-6, max - min)));
        const [t1x, t1y] = pt(startDeg + sweepMax * tf, r - 9);
        const [t2x, t2y] = pt(startDeg + sweepMax * tf, r + 9);
        tgtLine = `<line x1="${t1x.toFixed(1)}" y1="${t1y.toFixed(1)}" x2="${t2x.toFixed(1)}" y2="${t2y.toFixed(1)}" stroke="#f8fafc" stroke-width="2.5" stroke-linecap="round"/>`;
    }

    let ticksSvg = '';
    if (isNeedle) {
        const tickP = [];
        for (let t = 0; t <= 8; t++) {
            const deg = startDeg + (sweepMax * t) / 8;
            const [ax, ay] = pt(deg, r - 11);
            const [bx, by] = pt(deg, r - 5);
            tickP.push(`<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="#475569" stroke-width="1.5"/>`);
        }
        ticksSvg = tickP.join('');
    }

    let needle = '';
    if (isNeedle) {
        const [nx, ny] = pt(startDeg + sweepMax * frac, r - 8);
        needle = `<line class="pg-needle" x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#f8fafc" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>`;
    }

    const activeArc = frac > 0.002
        ? `<path class="pg-arc" d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${arcFlag} 1 ${vx.toFixed(1)} ${vy.toFixed(1)}" fill="none" stroke="${esc(strokeCol)}" stroke-width="${sw}" stroke-linecap="round" filter="url(#${`pg_glow_${++svgIdSeq}`})"/>`
        : '';
    const gid = `pg_glow_${svgIdSeq}`;
    const statusBadge = sub || (tgt !== null && !isNaN(tgt)
        ? (liveVal >= tgt ? 'Optimal' : `${fmtCompact(tgt - liveVal)}${unit ? ' ' + unit : ''} to target`)
        : `${Math.round(frac * 100)}%`);
    const targetCaption = tgt !== null && !isNaN(tgt) ? `Target: ${fmtCompact(tgt)}${unit ? ' ' + unit : ''}` : `${fmtCompact(min)}..${fmtCompact(max)}${unit ? ' ' + unit : ''}`;

    return `<svg viewBox="0 0 180 ${vbH}" width="100%" style="height:132px;display:block;cursor:pointer;">
        <defs><filter id="${gid}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="${esc(strokeCol)}" flood-opacity="0.45"/></filter></defs>
        <path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${fullFlag} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="#1e293b" stroke-width="${sw}" stroke-linecap="round"/>
        ${ticksSvg}${activeArc}${tgtLine}${needle}
        <text class="pg-val" x="${cx}" y="${isSemi ? cy - 16 : cy + 4}" text-anchor="middle" fill="#f8fafc" font-size="21" font-weight="800" font-family="ui-monospace,monospace">${esc(fmtCompact(liveVal))}<tspan font-size="11" font-weight="600" fill="#94a3b8">${unit ? ' ' + esc(unit) : ''}</tspan></text>
        <text class="pg-sub" x="${cx}" y="${isSemi ? cy + 2 : cy + 22}" text-anchor="middle" fill="${esc(strokeCol)}" font-size="10" font-weight="600">${esc(statusBadge)}</text>
        <text x="${cx}" y="${vbH - 5}" text-anchor="middle" fill="#64748b" font-size="9.5">${esc(targetCaption)}</text>
    </svg>`;
}

function renderGauge(props, stateMap, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.GAUGE, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const liveVal = (rx && stateMap && stateMap[rx] !== undefined && !isNaN(Number(stateMap[rx])))
        ? Number(stateMap[rx])
        : Number(kv.val || 0);
    const lbl = kv.lbl || '';
    const variant = (kv.v || 'semi').toLowerCase();
    const svg = buildGaugeSvgHtml(spec, liveVal, variant);

    const hdr = `<div class="pw-hdr">
        <span class="pw-title">${esc(lbl)}</span>
        <button type="button" class="pw-pill pg-mode-btn" title="Switch Semi / Ring">${esc(variant.toUpperCase())}</button>
    </div>`;

    return `<div class="panel-widget panel-gauge ${escapeFn(props.className || '')}" data-panel-op="0x58" data-panel-spec="${esc(spec)}" data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}"${rxNameAttr(props)} style="cursor:pointer;${escapeFn(extraStyle)}">${hdr}<div class="pg-stage">${svg}</div></div>`;
}

function buildChartSvgHtml(spec, customMode, hiddenMask) {
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const type = (customMode || kv.type || 'line').toLowerCase();
    const palette = ['#f59e0b', '#10b981', '#38bdf8', '#a855f7', '#f43f5e'];
    const chList = (kv.ch || '').split(',').filter(Boolean).map((c, idx) => {
        const p = c.split(':');
        return { key: p[0] || `c${idx}`, label: p[1] || p[0] || `Ch ${idx + 1}`, color: p[2] || palette[idx % palette.length], value: Number(p[5] || 0) };
    });
    if (chList.length === 0) chList.push({ key: 'v', label: kv.lbl || 'Series', color: '#10b981', value: 0 });
    const hidden = hiddenMask || {};

    const seriesRaw = (kv.data || '').split('|').filter((s) => s.length > 0);
    const seriesList = seriesRaw.map((chunk) => chunk.split(',').map(Number).filter((n) => !isNaN(n)));
    if (seriesList.length === 0) seriesList.push([18, 26, 34, 42, 39, 31, 22]);
    const maxCount = Math.max(...seriesList.map((s) => s.length), 1);
    const visibleNums = [];
    seriesList.forEach((s, si) => { if (!hidden[si]) visibleNums.push(...s); });
    const allNums = visibleNums.length > 0 ? visibleNums : seriesList[0];
    const xLabels = (kv.xl || '').split(',').filter(Boolean);
    const unit = kv.u || '';

    if (type === 'donut') {
        const visibleCh = chList.filter((_, i) => !hidden[i]);
        const total = Math.max(1e-6, visibleCh.reduce((acc, c) => acc + Math.max(0, c.value), 0));
        let startDeg = -90;
        const r = 60; const cx = 148; const cy = 104;
        const arcs = chList.map((c, ci) => {
            if (hidden[ci]) return '';
            const sweep = (Math.max(0, c.value) / total) * 359.5;
            const a0 = (startDeg * Math.PI) / 180;
            const a1 = ((startDeg + sweep) * Math.PI) / 180;
            startDeg += sweep;
            const x1 = cx + Math.cos(a0) * r; const y1 = cy + Math.sin(a0) * r;
            const x2 = cx + Math.cos(a1) * r; const y2 = cy + Math.sin(a1) * r;
            const large = sweep > 180 ? 1 : 0;
            const pct = Math.round((Math.max(0, c.value) / total) * 100);
            return `<path class="pc-hit" data-px="${cx}" data-py="${cy - r}" data-val="${esc(c.label + ': ' + pct + '% (' + fmtCompact(c.value) + (unit ? ' ' + unit : '') + ')')}" d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${esc(c.color)}" stroke-width="22" style="cursor:pointer;"/>`;
        }).join('');
        const legends = chList.map((c, i) => {
            const pct = hidden[i] ? 0 : Math.round((Math.max(0, c.value) / total) * 100);
            return `<g class="pc-legend-svg" data-ch-idx="${i}" transform="translate(268,${46 + i * 32})" style="cursor:pointer;opacity:${hidden[i] ? 0.35 : 1}"><rect width="12" height="12" rx="3" fill="${esc(c.color)}"/><text x="20" y="10" fill="#cbd5e1" font-size="12" font-weight="600">${esc(c.label)}</text><text x="240" y="10" text-anchor="end" fill="#f8fafc" font-size="12" font-family="ui-monospace,monospace" font-weight="700">${pct}%</text></g>`;
        }).join('');
        return `<svg viewBox="0 0 540 205" width="100%" style="max-height:205px;display:block;">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1e293b" stroke-width="22"/>
            ${arcs}
            <text x="${cx}" y="${cy + 3}" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="800" font-family="ui-monospace,monospace">${esc(fmtCompact(total))}${unit ? esc(unit) : ''}</text>
            <text x="${cx}" y="${cy + 20}" text-anchor="middle" fill="#64748b" font-size="10">TOTAL MIX</text>
            ${legends}
        </svg>`;
    }

    const padL = type === 'heatmap' ? 64 : 54;
    const padR = 16; const padT = 16; const padB = 34;
    const W = 560; const H = 222;
    const plotW = W - padL - padR; const plotH = H - padT - padB;
    const rawMin = kv.minY !== undefined ? Number(kv.minY) : Math.min(...allNums);
    const rawMax = kv.maxY !== undefined ? Number(kv.maxY) : Math.max(rawMin + 1, ...allNums);
    const minY = isNaN(rawMin) ? 0 : rawMin;
    const maxY = isNaN(rawMax) || rawMax <= minY ? minY + 1 : rawMax;
    const span = Math.max(1e-6, maxY - minY);

    let gridSvg = '';
    if (type !== 'heatmap') {
        for (let g = 0; g <= 4; g++) {
            const gy = padT + (plotH * g) / 4;
            const tv = maxY - (span * g) / 4;
            gridSvg += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="#334155" stroke-opacity="0.55" stroke-width="1" stroke-dasharray="${g === 4 ? '' : '3 3'}"/>`;
            gridSvg += `<text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10" font-family="ui-monospace,monospace">${esc(fmtCompact(tv))}${g === 0 && unit ? ' ' + esc(unit) : ''}</text>`;
        }
    }

    let xLabelSvg = '';
    const labelCount = xLabels.length > 0 ? xLabels.length : maxCount;
    for (let i = 0; i < labelCount; i++) {
        if (labelCount > 9 && i % 2 !== 0 && i !== labelCount - 1) continue;
        const slotCenter = (type === 'bar' || type === 'stacked' || type === 'heatmap');
        const lx = slotCenter
            ? padL + (plotW * (i + 0.5)) / labelCount
            : padL + (labelCount <= 1 ? plotW * 0.5 : (plotW * i) / (labelCount - 1));
        const txt = xLabels[i] || `T${i + 1}`;
        xLabelSvg += `<text x="${lx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#64748b" font-size="10" font-family="ui-monospace,monospace">${esc(txt)}</text>`;
    }

    const limSvg = (kv.lim || '').split(',').filter(Boolean).map((l) => {
        const p = l.split(':'); const lv = Number(p[0]);
        if (isNaN(lv)) return '';
        const p1 = p[1] || ''; const p2 = p[2] || '';
        const isP1Col = p1.startsWith('#') || p1.startsWith('0x');
        const lCol = isP1Col ? p1 : (p2 || '#ef4444');
        const lTxt = isP1Col ? p2 : p1;
        const ly = padT + plotH * (1 - Math.max(0, Math.min(1, (lv - minY) / span)));
        return `<line x1="${padL}" y1="${ly.toFixed(1)}" x2="${W - padR}" y2="${ly.toFixed(1)}" stroke="${esc(lCol)}" stroke-width="1.5" stroke-dasharray="5 3"/><text x="${W - padR - 4}" y="${(ly - 4).toFixed(1)}" text-anchor="end" fill="${esc(lCol)}" font-size="9.5" font-family="ui-monospace,monospace">${esc(lTxt || (lv + (unit ? ' ' + unit : '')))}</text>`;
    }).join('');

    let shapesSvg = '';
    const defsParts = [];
    if (type === 'bar' || type === 'stacked') {
        const slotW = plotW / maxCount;
        const activeSeries = seriesList.map((s, si) => ({ s, si, ch: chList[si % chList.length] })).filter((it) => !hidden[it.si]);
        const sCount = Math.max(1, activeSeries.length);
        const zeroFrac = minY < 0 && maxY > 0 ? (0 - minY) / span : 0;
        const zeroY = padT + plotH * (1 - zeroFrac);
        if (minY < 0 && maxY > 0) {
            gridSvg += `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2"/>`;
        }
        for (let i = 0; i < maxCount; i++) {
            const xLbl = xLabels[i] || `Slot ${i + 1}`;
            if (type === 'stacked') {
                const bw = Math.min(36, slotW * 0.56);
                const bx = padL + i * slotW + (slotW - bw) * 0.5;
                let posY = zeroY;
                let negY = zeroY;
                activeSeries.forEach(({ s, ch }) => {
                    const v = s[i] !== undefined ? s[i] : 0;
                    const h = Math.max(3, (Math.abs(v) / span) * plotH);
                    const info = `${xLbl} · ${ch.label}: ${fmtCompact(v)}${unit ? ' ' + unit : ''}`;
                    if (v >= 0) {
                        posY -= h;
                        shapesSvg += `<rect class="pc-hit" data-px="${(bx + bw * 0.5).toFixed(1)}" data-py="${posY.toFixed(1)}" data-val="${esc(info)}" x="${bx.toFixed(1)}" y="${posY.toFixed(1)}" width="${bw.toFixed(1)}" height="${(h - 1).toFixed(1)}" rx="3" fill="${esc(ch.color)}" style="cursor:pointer;"/>`;
                    } else {
                        shapesSvg += `<rect class="pc-hit" data-px="${(bx + bw * 0.5).toFixed(1)}" data-py="${(negY + h).toFixed(1)}" data-val="${esc(info)}" x="${bx.toFixed(1)}" y="${(negY + 1).toFixed(1)}" width="${bw.toFixed(1)}" height="${(h - 1).toFixed(1)}" rx="3" fill="${esc(ch.color)}" style="cursor:pointer;"/>`;
                        negY += h;
                    }
                });
            } else {
                const groupW = slotW * 0.72;
                const bw = Math.max(7, groupW / sCount - 3);
                activeSeries.forEach(({ s, ch }, aIdx) => {
                    const v = s[i] !== undefined ? s[i] : minY;
                    const frac = Math.max(0, Math.min(1, (v - minY) / span));
                    const bh = Math.max(4, plotH * frac);
                    const bx = padL + i * slotW + slotW * 0.14 + aIdx * (bw + 3);
                    const by = padT + plotH - bh;
                    const info = `${xLbl} · ${ch.label}: ${fmtCompact(v)}${unit ? ' ' + unit : ''}`;
                    shapesSvg += `<rect class="pc-hit" data-px="${(bx + bw * 0.5).toFixed(1)}" data-py="${by.toFixed(1)}" data-val="${esc(info)}" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${esc(ch.color)}" style="cursor:pointer;"/>`;
                });
            }
        }
    } else if (type === 'heatmap') {
        const rows = Math.max(chList.length, seriesList.length);
        const cw = plotW / maxCount;
        const rh = (plotH - 6) / rows;
        for (let r = 0; r < rows; r++) {
            const rowSeries = seriesList[r % seriesList.length];
            const ch = chList[r % chList.length];
            const ry = padT + r * rh;
            shapesSvg += `<text x="${padL - 8}" y="${(ry + rh * 0.5 + 3.5).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="10.5" font-weight="600">${esc(ch.label)}</text>`;
            for (let c = 0; c < maxCount; c++) {
                const v = rowSeries[c] !== undefined ? rowSeries[c] : minY;
                const f = Math.max(0.18, Math.min(1, (v - minY) / span));
                const rxPos = padL + c * cw + 2;
                const xLbl = xLabels[c] || `T${c + 1}`;
                const info = `${ch.label} · ${xLbl}: ${fmtCompact(v)}${unit ? ' ' + unit : ''}`;
                shapesSvg += `<rect class="pc-hit" data-px="${(rxPos + cw * 0.5).toFixed(1)}" data-py="${ry.toFixed(1)}" data-val="${esc(info)}" x="${rxPos.toFixed(1)}" y="${(ry + 2).toFixed(1)}" width="${(cw - 4).toFixed(1)}" height="${(rh - 4).toFixed(1)}" rx="5" fill="${esc(ch.color)}" fill-opacity="${f.toFixed(2)}" stroke="${esc(ch.color)}" stroke-opacity="0.4" style="cursor:pointer;"/>`;
                shapesSvg += `<text x="${(rxPos + (cw - 4) * 0.5).toFixed(1)}" y="${(ry + rh * 0.5 + 3.5).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="10" font-weight="700" font-family="ui-monospace,monospace" pointer-events="none">${esc(fmtCompact(v))}</text>`;
            }
        }
    } else {
        if (type === 'band' && seriesList.length >= 2) {
            const topPts = seriesList[0].map((v, i) => [padL + (maxCount <= 1 ? plotW * 0.5 : (plotW * i) / (maxCount - 1)), padT + plotH * (1 - Math.max(0, Math.min(1, (v - minY) / span)))]);
            const botPts = seriesList[seriesList.length - 1].map((v, i) => [padL + (maxCount <= 1 ? plotW * 0.5 : (plotW * i) / (maxCount - 1)), padT + plotH * (1 - Math.max(0, Math.min(1, (v - minY) / span)))]).reverse();
            const poly = topPts.concat(botPts).map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
            shapesSvg += `<polygon points="${poly}" fill="#38bdf8" fill-opacity="0.18"/>`;
        }
        seriesList.forEach((s, si) => {
            if (hidden[si]) return;
            const ch = chList[si % chList.length];
            const gid = `pc_grad_${++svgIdSeq}`;
            defsParts.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${esc(ch.color)}" stop-opacity="0.34"/><stop offset="100%" stop-color="${esc(ch.color)}" stop-opacity="0.01"/></linearGradient>`);
            const coords = s.map((v, i) => {
                const x = padL + (s.length <= 1 ? plotW * 0.5 : (plotW * i) / (s.length - 1));
                const y = padT + plotH * (1 - Math.max(0, Math.min(1, (v - minY) / span)));
                return [x, y, v];
            });
            const polyStr = coords.map((c) => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
            if (type === 'area' && si === 0) {
                shapesSvg += `<polygon class="pc-area" points="${padL},${padT + plotH} ${polyStr} ${(padL + plotW).toFixed(1)},${padT + plotH}" fill="url(#${gid})"/>`;
            }
            const dash = si > 0 && type !== 'area' ? ' stroke-dasharray="5 4"' : '';
            shapesSvg += `<polyline class="pc-line" fill="none" stroke="${esc(ch.color)}" stroke-width="${si === 0 ? 2.5 : 2}" stroke-linecap="round" stroke-linejoin="round"${dash} points="${polyStr}"/>`;
            if (coords.length <= 24) {
                shapesSvg += coords.map((c, ci) => {
                    const xLbl = xLabels[ci] || `T${ci + 1}`;
                    const info = `${xLbl} · ${ch.label}: ${fmtCompact(c[2])}${unit ? ' ' + unit : ''}`;
                    return `<circle class="pc-hit" data-px="${c[0].toFixed(1)}" data-py="${c[1].toFixed(1)}" data-val="${esc(info)}" cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${si === 0 ? 4.2 : 3.2}" fill="#0f172a" stroke="${esc(ch.color)}" stroke-width="2" style="cursor:pointer;"/>`;
                }).join('');
            }
        });
    }

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:228px;display:block;">
        ${defsParts.length ? `<defs>${defsParts.join('')}</defs>` : ''}
        ${gridSvg}${limSvg}${shapesSvg}${xLabelSvg}
        <g class="pc-tip" visibility="hidden" pointer-events="none">
            <line class="pc-tip-line" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="#94a3b8" stroke-dasharray="3 3" stroke-width="1"/>
            <rect class="pc-tip-bg" x="0" y="2" width="150" height="20" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1"/>
            <text class="pc-tip-txt" x="75" y="15" text-anchor="middle" fill="#f8fafc" font-size="10" font-weight="700" font-family="ui-monospace,monospace"></text>
        </g>
    </svg>`;
}

function renderChart(props, stateMap, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.CHART, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const chList = (kv.ch || '').split(',').filter(Boolean).map((c, idx) => {
        const p = c.split(':');
        const palette = ['#f59e0b', '#10b981', '#38bdf8', '#a855f7', '#f43f5e'];
        return { label: p[1] || p[0] || `Ch ${idx + 1}`, color: p[2] || palette[idx % palette.length] };
    });
    const modes = (kv.modes || '').split(',').filter(Boolean);
    const activeMode = (kv.type || 'line').toLowerCase();

    const legends = chList.map((c, idx) => `<button type="button" class="pw-legend" data-ch-idx="${idx}" title="Toggle series"><i style="background:${esc(c.color)}"></i>${esc(c.label)}</button>`).join('');
    const modeBtns = modes.map((m) => `<button type="button" class="pw-pill pc-mode-btn${m === activeMode ? ' active' : ''}" data-mode="${esc(m)}">${esc(m.charAt(0).toUpperCase() + m.slice(1))}</button>`).join('');
    const hdr = `<div class="pw-hdr">
        <div class="pw-hdr-left">
            <span class="pw-title">${esc(kv.lbl || '')}</span>
            <div class="pw-legends">${legends}</div>
        </div>
        <div class="pw-hdr-right">${modeBtns}<button type="button" class="pw-pill pc-svg-export">SVG</button></div>
    </div>`;

    const svg = buildChartSvgHtml(spec, activeMode, {});
    const footer = `<div class="pw-foot"><span class="pc-inspect">Click point/bar or legend to inspect &amp; toggle series</span></div>`;

    return `<div class="panel-widget panel-chart ${escapeFn(props.className || '')}" data-panel-op="0x59" data-panel-spec="${esc(spec)}" data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}"${rxNameAttr(props)} style="${escapeFn(extraStyle)}">${hdr}<div class="pc-stage">${svg}</div>${footer}</div>`;
}

function renderDataTable(props, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.DATA_TABLE, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const cols = (kv.cols || '').split(',').filter(Boolean).map((c) => {
        const p = c.split(':');
        return { key: p[0] || '', label: p[1] || p[0] || '', align: p[2] || 'left', pill: p[3] === '1' || p[3] === 'true' };
    });
    const rawRows = kv.rows || '';
    const rows = (rawRows.indexOf('\n') !== -1 || rawRows.indexOf('|') !== -1)
        ? rawRows.split('\n').filter(Boolean).map((r) => r.split('|'))
        : rawRows.split(',').filter(Boolean).map((r) => r.split(':'));
    const hdrTitle = kv.lbl ? `<div class="pw-hdr"><span class="pw-title">${esc(kv.lbl)}</span></div>` : '';
    const srchHtml = kv.srch === '0' ? '' : `<input type="text" class="pt-search" placeholder="Search rows..." style="width:100%;margin-bottom:8px;padding:8px 12px;border-radius:8px;background:#0f172a;color:#f8fafc;border:1px solid #334155;min-height:42px;"/>`;
    const fltHtml = kv.flt ? `<div class="pt-filters" style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;"><button type="button" class="panel-chip active" data-flt="">All</button>${kv.flt.split(',').filter(Boolean).map((f) => { const p = f.split(':'); return `<button type="button" class="panel-chip" data-flt="${esc(p[0])}">${esc(p[1] || p[0])}</button>`; }).join('')}</div>` : '';
    const ths = cols.map((c, idx) => `<th data-col-idx="${idx}" style="text-align:${esc(c.align)};cursor:pointer;padding:8px;">${esc(c.label)}</th>`).join('') + (kv.crud === '1' ? '<th style="padding:8px;text-align:right;">Action</th>' : '');
    const trs = rows.map((r) => `<tr>${cols.map((c, i) => {
        const txt = r[i] || '';
        if (c.pill && txt) {
            const lower = txt.toLowerCase();
            const bg = (lower.includes('fault') || lower.includes('crit') || lower.includes('zero') || lower.includes('l1')) ? '#dc2626'
                : (lower.includes('warn') || lower.includes('hold') || lower.includes('l2') || lower.includes('l3')) ? '#d97706' : '#059669';
            return `<td style="text-align:${esc(c.align)};padding:8px;"><span class="panel-badge" style="background:${bg}">${esc(txt)}</span></td>`;
        }
        return `<td style="text-align:${esc(c.align)};padding:8px;">${esc(txt)}</td>`;
    }).join('')}</tr>`).join('');
    const entAttr = kv.ent ? ` data-entity="${esc(kv.ent)}"` : '';
    const crudAttr = kv.crud === '1' ? ' data-crud="1"' : '';
    if (kv.var === 'cards') {
        const cardsHtml = rows.map((r) => {
            const fields = cols.map((c, i) => {
                const txt = r[i] || '';
                if (i === 0) return `<div style="font-size:16px;font-weight:700;color:#f8fafc;">${esc(txt)}</div>`;
                return `<div style="font-size:13px;color:#cbd5e1;"><span style="color:#94a3b8;">${esc(c.label)}:</span> ${esc(txt)}</div>`;
            }).join('');
            return `<div class="card" style="background:rgba(30,41,59,0.9);border:1px solid #334155;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:4px;">${fields}</div>`;
        }).join('');
        return `<div class="panel-widget panel-datatable panel-cards ${escapeFn(props.className || '')}" data-panel-op="0x5A" data-panel-spec="${esc(spec)}"${entAttr}${crudAttr} data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}"${rxNameAttr(props)} style="${escapeFn(extraStyle)}">${hdrTitle}${srchHtml}${fltHtml}<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;">${cardsHtml}</div></div>`;
    }
    return `<div class="panel-widget panel-datatable ${escapeFn(props.className || '')}" data-panel-op="0x5A" data-panel-spec="${esc(spec)}"${entAttr}${crudAttr} data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}"${rxNameAttr(props)} style="${escapeFn(extraStyle)}">${hdrTitle}${srchHtml}${fltHtml}<div style="overflow-x:auto;"><table class="panel-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div></div>`;
}

function flowIconGlyph(iconKey, cx, cy, col) {
    const k = String(iconKey || '').toLowerCase();
    if (k.includes('sun') || k.includes('pv')) {
        return `<rect x="${cx - 7}" y="${cy - 7}" width="14" height="14" rx="2" fill="none" stroke="${col}" stroke-width="1.6"/><line x1="${cx}" y1="${cy - 7}" x2="${cx}" y2="${cy + 7}" stroke="${col}" stroke-width="1.2"/><line x1="${cx - 7}" y1="${cy}" x2="${cx + 7}" y2="${cy}" stroke="${col}" stroke-width="1.2"/>`;
    }
    if (k.includes('bat') || k.includes('ess')) {
        return `<rect x="${cx - 8}" y="${cy - 5}" width="15" height="10" rx="2" fill="none" stroke="${col}" stroke-width="1.6"/><rect x="${cx + 7}" y="${cy - 2}" width="2" height="4" fill="${col}"/><line x1="${cx - 4}" y1="${cy - 2}" x2="${cx - 4}" y2="${cy + 2}" stroke="${col}" stroke-width="2"/><line x1="${cx}" y1="${cy - 2}" x2="${cx}" y2="${cy + 2}" stroke="${col}" stroke-width="2"/>`;
    }
    if (k.includes('load') || k.includes('home')) {
        return `<path d="M ${cx - 7} ${cy} L ${cx} ${cy - 7} L ${cx + 7} ${cy} V ${cy + 7} H ${cx - 7} Z" fill="none" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/>`;
    }
    if (k.includes('grid') || k.includes('tower')) {
        return `<path d="M ${cx} ${cy - 8} L ${cx - 6} ${cy + 7} M ${cx} ${cy - 8} L ${cx + 6} ${cy + 7} M ${cx - 7} ${cy - 2} H ${cx + 7} M ${cx - 5} ${cy + 3} H ${cx + 5}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>`;
    }
    return `<path d="M ${cx + 1} ${cy - 8} L ${cx - 5} ${cy + 1} H ${cx} L ${cx - 1} ${cy + 8} L ${cx + 5} ${cy - 1} H ${cx} Z" fill="none" stroke="${col}" stroke-width="1.5" stroke-linejoin="round"/>`;
}

function renderFlowGraph(props, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.FLOW_GRAPH, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const palette = ['#f59e0b', '#10b981', '#38bdf8', '#a855f7'];
    const W = 680; const H = 265;
    const nodeW = 142; const nodeH = 72;
    const nodes = (kv.nodes || '').split(',').filter(Boolean).map((n, i, arr) => {
        const p = n.split(':');
        return {
            id: p[0] || `n${i}`,
            label: p[1] || p[0] || '',
            icon: p[2] || p[0] || '',
            nx: p[5] ? Number(p[5]) : (arr.length <= 1 ? 50 : 18 + (64 * i) / (arr.length - 1)),
            ny: p[6] ? Number(p[6]) : 50,
            val: p[7] || '0',
            color: p[8] || palette[i % palette.length]
        };
    });
    const nodePos = (n) => {
        const rawCx = (n.nx / 100) * W;
        const rawCy = (n.ny / 100) * H;
        const cx = Math.max(nodeW * 0.5 + 10, Math.min(W - nodeW * 0.5 - 10, rawCx));
        const cy = Math.max(nodeH * 0.5 + 10, Math.min(H - nodeH * 0.5 - 10, rawCy));
        return [cx, cy];
    };
    const edges = (kv.edges || '').split(',').filter(Boolean).map((e) => {
        const p = e.split(':');
        return { from: p[0], to: p[1], color: p[4] || '#10b981', label: p[5] || '' };
    });

    const edgeSvg = edges.map((e) => {
        const f = nodes.find((n) => n.id === e.from);
        const t = nodes.find((n) => n.id === e.to);
        if (!f || !t) return '';
        const [x1, y1] = nodePos(f);
        const [x2, y2] = nodePos(t);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const isVert = Math.abs(dy) > Math.abs(dx) * 1.3;
        const dPath = isVert
            ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - dy * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
            : `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx * 0.5).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx * 0.5).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        // Offset pill slightly along edge midpoint outside central hub box
        const tMid = isVert ? 0.62 : 0.5;
        const mx = x1 + dx * tMid;
        const my = y1 + dy * tMid;
        return `<g>
            <path d="${dPath}" fill="none" stroke="${esc(e.color)}" stroke-opacity="0.18" stroke-width="7" stroke-linecap="round"/>
            <path class="pf-edge" d="${dPath}" fill="none" stroke="${esc(e.color)}" stroke-width="2.6" stroke-dasharray="9 7" stroke-linecap="round"/>
            ${e.label ? `<rect x="${(mx - 30).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="60" height="20" rx="10" fill="#090d16" stroke="${esc(e.color)}" stroke-width="1.2"/><text x="${mx.toFixed(1)}" y="${(my + 3).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-family="ui-monospace,monospace" font-weight="700">${esc(e.label)}</text>` : ''}
        </g>`;
    }).join('');

    const nodeSvg = nodes.map((n) => {
        const [cx, cy] = nodePos(n);
        const bx = cx - nodeW * 0.5;
        const by = cy - nodeH * 0.5;
        const nid = `pf_g_${++svgIdSeq}`;
        return `<g class="pf-node" data-node-id="${esc(n.id)}" data-node-lbl="${esc(n.label)}" data-node-val="${esc(n.val)}" transform="translate(${bx.toFixed(1)},${by.toFixed(1)})" style="cursor:pointer;">
            <defs><filter id="${nid}" x="-18%" y="-18%" width="136%" height="136%"><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="${esc(n.color)}" flood-opacity="0.28"/></filter></defs>
            <rect width="${nodeW}" height="${nodeH}" rx="14" fill="#0f172a" stroke="${esc(n.color)}" stroke-width="1.8" filter="url(#${nid})"/>
            <rect width="${nodeW}" height="${nodeH}" rx="14" fill="${esc(n.color)}" fill-opacity="0.08"/>
            <circle cx="${nodeW / 2}" cy="20" r="12" fill="${esc(n.color)}" fill-opacity="0.16" stroke="${esc(n.color)}" stroke-width="1.2"/>
            ${flowIconGlyph(n.icon || n.id, nodeW / 2, 20, esc(n.color))}
            <text x="${nodeW / 2}" y="44" text-anchor="middle" fill="#cbd5e1" font-size="10.5" font-weight="700" letter-spacing="0.4">${esc(n.label.toUpperCase())}</text>
            <text class="pf-val" data-node="${esc(n.id)}" x="${nodeW / 2}" y="61" text-anchor="middle" fill="${esc(n.color)}" font-size="12.5" font-weight="800" font-family="ui-monospace,monospace">${esc(n.val)}</text>
        </g>`;
    }).join('');

    const hdr = kv.lbl ? `<div class="pw-hdr"><span class="pw-title">${esc(kv.lbl)}</span><span class="pw-pill">LIVE BUS</span></div>` : '';
    const foot = `<div class="pw-foot"><span class="pf-inspect">Click any node to inspect bus state &amp; flow direction</span></div>`;
    return `<div class="panel-widget panel-flowgraph ${escapeFn(props.className || '')}" data-panel-op="0x5B" data-panel-spec="${esc(spec)}" data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}" style="${escapeFn(extraStyle)}">${hdr}<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:270px;display:block;">${edgeSvg}${nodeSvg}</svg>${foot}</div>`;
}

function renderMetricMatrix(props, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.METRIC_MATRIX, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const cols = Number(kv.cols || 2) || 2;
    const min = Number(kv.min || 0);
    const max = Number(kv.max || 100) || 100;
    const span = Math.max(1e-6, max - min);
    const unit = kv.u || '';
    const th = (kv.th || '').split(':');
    const warn = parseFloat(th[0]);
    const crit = parseFloat(th[1]);
    const items = (kv.items || '').split(',').filter(Boolean).map((it, idx) => {
        const p = it.split(':');
        const val = Number(p[3] || min);
        const pct = Math.max(0, Math.min(100, ((val - min) / span) * 100));
        const col = (val <= 0.01 || (!isNaN(crit) && val >= crit)) ? '#ef4444'
            : (!isNaN(warn) && val >= warn) || pct < 75 ? '#f59e0b' : '#10b981';
        return `<div class="pm-item" data-val="${esc((p[0] || '#' + (idx + 1)) + ': ' + fmtCompact(val) + (unit ? ' ' + unit : ''))}" style="background:#0f172a;border:1px solid ${col}44;border-radius:10px;padding:10px;cursor:pointer;"><div style="display:flex;justify-content:space-between;font-size:12px;align-items:center;"><span style="color:#cbd5e1;font-weight:600;">${esc(p[0] || `#${idx + 1}`)}</span><strong style="color:${col};font-family:ui-monospace,monospace;">${esc(fmtCompact(val))}${unit ? ' ' + esc(unit) : ''}</strong></div><div style="height:6px;background:#1e293b;border-radius:4px;margin-top:7px;"><div style="height:100%;width:${pct.toFixed(1)}%;background:${col};border-radius:4px;"></div></div></div>`;
    }).join('');
    return `<div class="panel-widget panel-matrix ${escapeFn(props.className || '')}" data-panel-op="0x5C" data-panel-spec="${esc(spec)}" data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}" style="display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:8px;${escapeFn(extraStyle)}">${items}</div>`;
}

function renderSchemaForm(props, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.SCHEMA_FORM, props);
    const kv = TitanLogicCompiler.decodeMetaSpec(spec);
    const rx = rxNum(props);
    const fields = (kv.fields || '').split(',').filter(Boolean).map((f, idx) => {
        const p = f.split(':');
        const name = p[0] || `field_${idx}`;
        const type = (p[1] || 'text').toLowerCase();
        const label = p[2] || name;
        const rawDef = p[3] || '';
        let def = rawDef;
        let bsAttr = '';
        if (rawDef === '$BS_TODAY') { def = TitanPatro.aja().isoBs; bsAttr = ' data-bs-default="today"'; }
        else if (rawDef === '$BS_MONTH') { def = TitanPatro.aja().bsMonthStr; bsAttr = ' data-bs-default="month"'; }
        else if (rawDef === '$BS_MONTH_NAME') { def = TitanPatro.aja().bsMonthNameEn; bsAttr = ' data-bs-default="month-name"'; }
        else if (rawDef === '$BS_YEAR') { def = String(TitanPatro.aja().year); bsAttr = ' data-bs-default="year"'; }
        const opts = p[4] ? p[4].split('|') : [];
        let ctrl = '';
        if (type === 'select' || type === 'dropdown') {
            ctrl = `<select name="${esc(name)}" style="min-height:44px;background:var(--pw-input-bg,rgba(15,23,42,0.85));color:var(--pw-input-fg,#f8fafc);border:1px solid var(--pw-input-bd,rgba(148,163,184,0.32));border-radius:8px;padding:6px 10px;">${opts.map((o) => `<option value="${esc(o)}"${o === def ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        } else if (type === 'bool' || type === 'switch' || type === 'toggle') {
            ctrl = `<input type="checkbox" name="${esc(name)}"${def === '1' || def === 'true' ? ' checked' : ''} style="width:24px;height:24px;"/>`;
        } else if (type === 'password') {
            ctrl = `<input type="password" name="${esc(name)}" value="${esc(def)}" style="min-height:44px;background:var(--pw-input-bg,rgba(15,23,42,0.85));color:var(--pw-input-fg,#f8fafc);border:1px solid var(--pw-input-bd,rgba(148,163,184,0.32));border-radius:8px;padding:6px 10px;"/>`;
        } else {
            const inpType = (type === 'number' || type === 'int' || type === 'float') ? 'number' : 'text';
            ctrl = `<input type="${inpType}" name="${esc(name)}" value="${esc(def)}"${bsAttr} style="min-height:44px;background:var(--pw-input-bg,rgba(15,23,42,0.85));color:var(--pw-input-fg,#f8fafc);border:1px solid var(--pw-input-bd,rgba(148,163,184,0.32));border-radius:8px;padding:6px 10px;"/>`;
        }
        return `<label style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;font-size:12px;color:var(--pw-label-fg,#94a3b8);"><span>${esc(label)}</span>${ctrl}</label>`;
    }).join('');
    const idAttr = props.id ? ` id="${esc(props.id)}"` : '';
    const canAttr = (props.can || props['data-can']) ? ` data-can="${esc(props.can || props['data-can'])}"` : '';
    const rolesAttr = (props.roles || props['data-roles']) ? ` data-roles="${esc(props.roles || props['data-roles'])}"` : '';
    const entAttr = kv.ent ? ` data-entity="${esc(kv.ent)}"` : '';
    const tgtAttr = kv.tgt ? ` data-target="${esc(kv.tgt)}"` : '';
    return `<form${idAttr}${canAttr}${rolesAttr}${entAttr}${tgtAttr} class="panel-widget panel-schema-form ${escapeFn(props.className || '')}" data-panel-op="0x5D" data-panel-spec="${esc(spec)}" data-rx="${esc(rx)}" data-slot="${rxSlotNum(props)}" data-action="${esc(kv.act || '')}" style="${escapeFn(extraStyle)}">${kv.lbl ? `<div class="pw-hdr"><span class="pw-title" style="color:var(--pw-title-fg,#f8fafc);">${esc(kv.lbl)}</span></div>` : ''}${fields}<button type="submit" style="min-height:46px;width:100%;background:var(--pw-btn-bg,#10b981);color:var(--pw-btn-fg,#ffffff);font-weight:700;border:none;border-radius:10px;cursor:pointer;">${esc(props.submit || kv.submit || 'Apply')}</button></form>`;
}

function renderDrawVm(props, extraStyle, escapeFn) {
    const spec = TitanLogicCompiler.encodePanelMeta(TitanLogicCompiler.PANEL_OP.DRAW_VM, props);
    const body = spec.startsWith('draw:') ? spec.slice(5) : '';
    const parts = body.split('|');
    const vb = (parts[0] || '1000x400').split('x');
    const w = Number(vb[0]) || 1000;
    const h = Number(vb[1]) || 400;
    const ops = (parts[1] || '').split(',').map(Number);
    const strs = parts[2] && parts[2].startsWith('strs:') ? parts[2].slice(5).split('\x1f') : [];
    const D = TitanLogicCompiler.DRAW_OP;
    let col = '#38bdf8'; let sw = 3; let fill = 'none';
    const els = [];
    let pc = 0;
    let pBuf = '';
    while (pc < ops.length) {
        const op = ops[pc++];
        if (op === D.COLOR && pc < ops.length) {
            const c = ops[pc++] >>> 0;
            const alpha = ((c >>> 24) & 0xFF) / 255;
            col = `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${alpha.toFixed(2)})`;
        } else if (op === D.STROKE && pc + 1 < ops.length) {
            sw = (ops[pc++] || 20) / 10;
            const st = ops[pc++];
            fill = st === 0 || st === 2 ? col : 'none';
        } else if (op === D.LINE && pc + 3 < ops.length) {
            els.push(`<line x1="${ops[pc++]}" y1="${ops[pc++]}" x2="${ops[pc++]}" y2="${ops[pc++]}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`);
        } else if (op === D.RECT && pc + 4 < ops.length) {
            const l = ops[pc++], t = ops[pc++], r = ops[pc++], b = ops[pc++], rx = ops[pc++];
            els.push(`<rect x="${l}" y="${t}" width="${Math.max(0, r - l)}" height="${Math.max(0, b - t)}" rx="${rx}" fill="${fill}" stroke="${col}" stroke-width="${sw}"/>`);
        } else if (op === D.CIRCLE && pc + 2 < ops.length) {
            els.push(`<circle cx="${ops[pc++]}" cy="${ops[pc++]}" r="${ops[pc++]}" fill="${fill}" stroke="${col}" stroke-width="${sw}"/>`);
        } else if (op === D.ARC && pc + 6 < ops.length) {
            const l = ops[pc++], t = ops[pc++], r = ops[pc++], b = ops[pc++], sDeg = ops[pc++], swDeg = ops[pc++]; pc++;
            const cx = (l + r) / 2, cy = (t + b) / 2, rxA = (r - l) / 2, ryA = (b - t) / 2;
            const x1 = cx + Math.cos(sDeg * Math.PI / 180) * rxA, y1 = cy + Math.sin(sDeg * Math.PI / 180) * ryA;
            const x2 = cx + Math.cos((sDeg + swDeg) * Math.PI / 180) * rxA, y2 = cy + Math.sin((sDeg + swDeg) * Math.PI / 180) * ryA;
            els.push(`<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rxA.toFixed(1)} ${ryA.toFixed(1)} 0 ${Math.abs(swDeg) > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="${fill}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`);
        } else if (op === D.PATH_BEGIN) {
            pBuf = '';
        } else if (op === D.PATH_PT && pc + 2 < ops.length) {
            const cmd = ops[pc++] === 0 ? 'M' : 'L';
            pBuf += `${cmd}${ops[pc++]},${ops[pc++]} `;
        } else if (op === D.PATH_END && pc < ops.length) {
            if (ops[pc++]) pBuf += 'Z';
            els.push(`<path d="${pBuf.trim()}" fill="${fill}" stroke="${col}" stroke-width="${sw}"/>`);
        } else if (op === D.TEXT && pc + 4 < ops.length) {
            const x = ops[pc++], y = ops[pc++], sz = ops[pc++], align = ops[pc++], sIdx = ops[pc++];
            const ta = align === 1 ? 'middle' : (align === 2 ? 'end' : 'start');
            els.push(`<text x="${x}" y="${y}" font-size="${sz}" text-anchor="${ta}" fill="${col}" font-weight="600">${esc(strs[sIdx] || '')}</text>`);
        } else if (op === D.BIND_REG && pc + 6 < ops.length) {
            pc += 7;
        } else {
            break;
        }
    }
    return `<div class="panel-widget panel-drawvm ${escapeFn(props.className || '')}" data-panel-op="0x5E" data-panel-spec="${esc(spec)}" data-rx="${esc(rxNum(props))}" data-slot="${rxSlotNum(props)}" style="${escapeFn(extraStyle)}"><svg viewBox="0 0 ${w} ${h}" width="100%" style="display:block;">${els.join('')}</svg></div>`;
}

function renderPanelTag(rawTag, props, stateMap, extraStyle, escapeFn) {
    switch (rawTag) {
        case 'gauge': return renderGauge(props, stateMap, extraStyle, escapeFn);
        case 'chart': return renderChart(props, stateMap, extraStyle, escapeFn);
        case 'data-table':
        case 'datatable': return renderDataTable(props, extraStyle, escapeFn);
        case 'flow-graph':
        case 'flowgraph': return renderFlowGraph(props, extraStyle, escapeFn);
        case 'metric-matrix':
        case 'metricmatrix': return renderMetricMatrix(props, extraStyle, escapeFn);
        case 'schema-form':
        case 'schemaform': return renderSchemaForm(props, extraStyle, escapeFn);
        case 'draw-vm':
        case 'drawvm': return renderDrawVm(props, extraStyle, escapeFn);
        default: return null;
    }
}

function getClientRuntimeScript() {
    const buildChartFnSrc = buildChartSvgHtml.toString();
    const buildGaugeFnSrc = buildGaugeSvgHtml.toString();
    const resolveThresholdSrc = resolveThresholdColor.toString();
    return `
    (function(){
      if (window.__danphePanelWidgetsReady) return;
      window.__danphePanelWidgetsReady = true;
      var svgIdSeq = 1000;
      var TitanLogicCompiler = {
        decodeMetaSpec: function(s){
          var o={}; if(!s) return o;
          s.split(';').forEach(function(p){ var i=p.indexOf('='); if(i>0) o[p.slice(0,i)]=p.slice(i+1).replace(/%3D/g,'=').replace(/%3B/g,';').replace(/%25/g,'%'); });
          return o;
        }
      };
      function esc(s){ return String(s===undefined||s===null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
      function fmtCompact(v){
        var n=Number(v); if(!isFinite(n)) return String(v||'0');
        var a=Math.abs(n);
        if(a>=1000000) return (n/1000000).toFixed(2)+'M';
        if(a>=10000) return (n/1000).toFixed(1)+'k';
        if(Math.abs(n-Math.round(n))<0.01) return String(Math.round(n));
        return n.toFixed(1);
      }
      var resolveThresholdColor = ${resolveThresholdSrc};
      var clientBuildChartSvg = ${buildChartFnSrc};
      var clientBuildGaugeSvg = ${buildGaugeFnSrc};

      function getHiddenMask(el){
        var raw = el.getAttribute('data-hidden-mask') || '';
        var out = {};
        raw.split(',').filter(Boolean).forEach(function(k){ out[k] = true; });
        return out;
      }

      function redrawChartBox(el){
        var st = el.querySelector('.pc-stage');
        if (!st) return;
        st.innerHTML = clientBuildChartSvg(
          el.getAttribute('data-panel-spec') || '',
          el.getAttribute('data-mode') || '',
          getHiddenMask(el)
        );
      }

      function showChartTip(box, hitEl){
        var val = hitEl.getAttribute('data-val') || '';
        var out = box.querySelector('.pc-inspect');
        if (out && val) out.textContent = val;
        var tip = box.querySelector('.pc-tip');
        if (!tip || !val) return;
        var px = parseFloat(hitEl.getAttribute('data-px') || '280');
        var py = parseFloat(hitEl.getAttribute('data-py') || '24');
        var txt = tip.querySelector('.pc-tip-txt');
        var bg = tip.querySelector('.pc-tip-bg');
        var line = tip.querySelector('.pc-tip-line');
        var w = Math.max(110, Math.min(260, val.length * 6.8 + 18));
        var rx = Math.max(8, Math.min(552 - w, px - w / 2));
        var ry = Math.max(2, Math.min(180, py - 26));
        if (txt) { txt.textContent = val; txt.setAttribute('x', (rx + w / 2).toFixed(1)); txt.setAttribute('y', (ry + 13.5).toFixed(1)); }
        if (bg) { bg.setAttribute('x', rx.toFixed(1)); bg.setAttribute('y', ry.toFixed(1)); bg.setAttribute('width', w.toFixed(1)); }
        if (line) { line.setAttribute('x1', px.toFixed(1)); line.setAttribute('x2', px.toFixed(1)); }
        tip.setAttribute('visibility', 'visible');
      }

      function redrawGaugeBox(el, kv, vNum){
        var st = el.querySelector('.pg-stage');
        var variant = (el.getAttribute('data-variant') || kv.v || 'semi').toLowerCase();
        var spec = el.getAttribute('data-panel-spec') || '';
        if (st) {
          st.innerHTML = clientBuildGaugeSvg(spec, vNum, variant);
        }
      }

      window.__danpheUpdatePanelWidget = function(reg, val, slotId){
        var rStr = String(reg || '');
        var rAlt = rStr.indexOf('.') >= 0 ? rStr.split('.').join('::') : (rStr.indexOf('::') >= 0 ? rStr.split('::').join('.') : rStr);
        var sel = '[data-panel-op][data-rx="' + rStr + '"]' + (slotId !== undefined && slotId !== null ? '[data-slot="' + slotId + '"]' : '') + ', [data-panel-op][data-rx-name="' + rStr + '"], [data-panel-op][data-rx-name="' + rAlt + '"]';
        document.querySelectorAll(sel).forEach(function(el){
          var op = el.getAttribute('data-panel-op');
          if (op === '0x58') {
            var vNum = Number(val); if (isNaN(vNum)) return;
            el.setAttribute('data-live-val', String(vNum));
            redrawGaugeBox(el, TitanLogicCompiler.decodeMetaSpec(el.getAttribute('data-panel-spec') || ''), vNum);
          } else if (op === '0x59') {
            var spec = el.getAttribute('data-panel-spec') || '';
            var kv = TitanLogicCompiler.decodeMetaSpec(spec);
            if (val && typeof val === 'object') {
              if (Array.isArray(val.series)) {
                kv.data = val.series.map(function(s){ return Array.isArray(s) ? s.join(',') : String(s); }).join('|');
              } else if (Array.isArray(val)) {
                kv.data = val.join(',');
              }
              if (Array.isArray(val.xLabels)) kv.xl = val.xLabels.join(',');
              if (val.minY !== undefined) kv.minY = String(val.minY);
              if (val.maxY !== undefined) kv.maxY = String(val.maxY);
              if (Array.isArray(val.channelValues) && kv.ch) {
                var chParts = kv.ch.split(',').filter(Boolean);
                kv.ch = chParts.map(function(cStr, ci){
                  var p = cStr.split(':');
                  if (val.channelValues[ci] !== undefined) {
                    while (p.length < 6) p.push('');
                    p[5] = String(val.channelValues[ci]);
                  }
                  return p.join(':');
                }).join(',');
              }
            } else {
              var vNum2 = Number(val); if (isNaN(vNum2)) return;
              if ((kv.type || 'line') === 'area' || (kv.type || 'line') === 'line' || (kv.type || 'line') === 'bar') {
                var chunks = (kv.data || '').split('|');
                var arr = (chunks[0] || '').split(',').filter(Boolean).map(Number);
                if (arr.length === 0) arr = [vNum2];
                else arr[arr.length - 1] = vNum2;
                chunks[0] = arr.join(',');
                kv.data = chunks.join('|');
              }
            }
            var newSpec = Object.keys(kv).map(function(k){ return k + '=' + String(kv[k]).split('%').join('%25').split(';').join('%3B').split('=').join('%3D'); }).join(';');
            el.setAttribute('data-panel-spec', newSpec);
            redrawChartBox(el);
          } else if (op === '0x5A' && el.classList.contains('panel-cards')) {
            var specA = el.getAttribute('data-panel-spec') || '';
            var kvA = TitanLogicCompiler.decodeMetaSpec(specA);
            var rawR = String(val === undefined || val === null ? '' : val);
            kvA.rows = rawR;
            var colsA = (kvA.cols || '').split(',').filter(Boolean).map(function(c){
              var p = c.split(':'); return { key: p[0] || '', label: p[1] || p[0] || '' };
            });
            var rowsA = (rawR.indexOf('\\n') !== -1 || rawR.indexOf('|') !== -1)
              ? rawR.split('\\n').filter(Boolean).map(function(r){ return r.split('|'); })
              : rawR.split(',').filter(Boolean).map(function(r){ return r.split(':'); });
            var grid = el.lastElementChild;
            if (grid) {
              grid.innerHTML = rowsA.map(function(r){
                var body = colsA.map(function(c, i){
                  var txt = r[i] || '';
                  if (i === 0) return '<div style="font-size:16px;font-weight:700;color:#f8fafc;">' + esc(txt) + '</div>';
                  return '<div style="font-size:13px;color:#cbd5e1;"><span style="color:#94a3b8;">' + esc(c.label) + ':</span> ' + esc(txt) + '</div>';
                }).join('');
                return '<div class="card" style="background:rgba(30,41,59,0.9);border:1px solid #334155;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:4px;">' + body + '</div>';
              }).join('');
            }
            var encSpec = Object.keys(kvA).map(function(k){ return k + '=' + String(kvA[k]).split('%').join('%25').split(';').join('%3B').split('=').join('%3D'); }).join(';');
            el.setAttribute('data-panel-spec', encSpec);
          }
        });
      };

      document.addEventListener('click', function(e){
        var gBox = e.target.closest('[data-panel-op="0x58"]');
        if (gBox) {
          var gBtn = gBox.querySelector('.pg-mode-btn');
          var kv = TitanLogicCompiler.decodeMetaSpec(gBox.getAttribute('data-panel-spec') || '');
          var curV = (gBox.getAttribute('data-variant') || kv.v || 'semi').toLowerCase();
          if (curV !== 'needle') {
            var nextV = curV === 'semi' ? 'ring' : 'semi';
            gBox.setAttribute('data-variant', nextV);
            if (gBtn) gBtn.textContent = nextV.toUpperCase();
            kv.v = nextV;
            redrawGaugeBox(gBox, kv, Number(gBox.getAttribute('data-live-val') || kv.val || 0));
          }
          return;
        }
        var leg = e.target.closest('[data-panel-op="0x59"] [data-ch-idx]');
        if (leg) {
          var cBoxL = leg.closest('[data-panel-op="0x59"]');
          var idxL = String(leg.getAttribute('data-ch-idx'));
          var mask = getHiddenMask(cBoxL);
          mask[idxL] = !mask[idxL];
          var keys = Object.keys(mask).filter(function(k){ return mask[k]; });
          cBoxL.setAttribute('data-hidden-mask', keys.join(','));
          cBoxL.querySelectorAll('.pw-legend[data-ch-idx]').forEach(function(b){
            b.style.opacity = mask[b.getAttribute('data-ch-idx')] ? '0.35' : '1';
          });
          redrawChartBox(cBoxL);
          return;
        }
        var hit = e.target.closest('[data-panel-op="0x59"] .pc-hit');
        if (hit) {
          showChartTip(hit.closest('[data-panel-op="0x59"]'), hit);
          return;
        }
        var mBtn = e.target.closest('[data-panel-op="0x59"] .pc-mode-btn');
        if (mBtn) {
          var cBox = mBtn.closest('[data-panel-op="0x59"]');
          cBox.setAttribute('data-mode', mBtn.getAttribute('data-mode'));
          cBox.querySelectorAll('.pc-mode-btn').forEach(function(b){ b.classList.remove('active'); });
          mBtn.classList.add('active');
          redrawChartBox(cBox);
          return;
        }
        var expBtn = e.target.closest('[data-panel-op="0x59"] .pc-svg-export');
        if (expBtn) {
          var cBox2 = expBtn.closest('[data-panel-op="0x59"]');
          var svgEl = cBox2 && cBox2.querySelector('svg');
          if (svgEl) {
            var blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'chart.svg';
            a.click();
          }
          return;
        }
        var fNode = e.target.closest('[data-panel-op="0x5B"] .pf-node');
        if (fNode) {
          var fBox = fNode.closest('[data-panel-op="0x5B"]');
          fBox.querySelectorAll('.pf-node').forEach(function(n){ n.style.opacity = '0.55'; });
          fNode.style.opacity = '1';
          var fOut = fBox.querySelector('.pf-inspect');
          if (fOut) fOut.textContent = (fNode.getAttribute('data-node-lbl') || '') + ' · ' + (fNode.getAttribute('data-node-val') || '') + ' (Active Bus Node)';
          return;
        }
        var pmItem = e.target.closest('[data-panel-op="0x5C"] .pm-item');
        if (pmItem) {
          pmItem.parentElement.querySelectorAll('.pm-item').forEach(function(x){ x.style.boxShadow = ''; });
          pmItem.style.boxShadow = '0 0 0 2px #38bdf8';
          return;
        }
        var th = e.target.closest('[data-panel-op="0x5A"] th[data-col-idx]');
        if (th) {
          var box = th.closest('[data-panel-op="0x5A"]');
          var idx = Number(th.getAttribute('data-col-idx') || 0);
          var asc = th.getAttribute('data-dir') !== 'asc';
          th.setAttribute('data-dir', asc ? 'asc' : 'desc');
          var tbody = box.querySelector('tbody');
          var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
          rows.sort(function(a,b){
            var sa = (a.children[idx] && a.children[idx].textContent || '').trim();
            var sb = (b.children[idx] && b.children[idx].textContent || '').trim();
            var na = Number(sa), nb = Number(sb);
            var cmp = (!isNaN(na) && !isNaN(nb) && sa !== '' && sb !== '') ? (na - nb) : sa.localeCompare(sb);
            return asc ? cmp : -cmp;
          });
          rows.forEach(function(r){ tbody.appendChild(r); });
        }
        var chip = e.target.closest('[data-panel-op="0x5A"] .panel-chip');
        if (chip) {
          var box2 = chip.closest('[data-panel-op="0x5A"]');
          box2.querySelectorAll('.panel-chip').forEach(function(c){ c.classList.remove('active'); });
          chip.classList.add('active');
          var flt = (chip.getAttribute('data-flt') || '').toLowerCase();
          box2.querySelectorAll('tbody tr').forEach(function(r){
            r.style.display = (!flt || r.textContent.toLowerCase().indexOf(flt) !== -1) ? '' : 'none';
          });
        }
      });
      document.addEventListener('mouseover', function(e){
        var pt = e.target.closest('[data-panel-op="0x59"] .pc-hit');
        if (!pt) return;
        showChartTip(pt.closest('[data-panel-op="0x59"]'), pt);
      });
      document.addEventListener('input', function(e){
        var srch = e.target.closest('[data-panel-op="0x5A"] .pt-search');
        if (srch) {
          var box = srch.closest('[data-panel-op="0x5A"]');
          var q = (srch.value || '').toLowerCase().trim();
          box.querySelectorAll('tbody tr').forEach(function(r){
            r.style.display = (!q || r.textContent.toLowerCase().indexOf(q) !== -1) ? '' : 'none';
          });
        }
      });
      document.addEventListener('submit', function(e){
        var form = e.target.closest('form[data-panel-op="0x5D"]');
        if (!form) return;
        e.preventDefault();
        var act = form.getAttribute('data-action') || '';
        var rxKey = form.getAttribute('data-rx') || form.getAttribute('rx') || '';
        var apiUi = typeof window !== 'undefined' ? window.__danpheApiStatus : null;
        var isSilentForm = form.hasAttribute('data-silent') || form.hasAttribute('silent');
        var data = {};
        Array.prototype.slice.call(form.elements).forEach(function(el){
          if (!el.name) return;
          data[el.name] = el.type === 'checkbox' ? !!el.checked : el.value;
        });
        var siso = typeof window !== 'undefined' && window.__danpheSiso;
        var headers = siso
          ? { 'Content-Type': 'text/x-siso; charset=utf-8', 'Accept': 'text/x-siso, application/json, */*', 'X-Danphe-Wire': 'siso' }
          : { 'Content-Type': 'application/json' };
        var bearer = (typeof window !== 'undefined' && window.danpheAuthToken) || '';
        try { if (!bearer && typeof localStorage !== 'undefined') bearer = localStorage.getItem('danphe_auth_token') || ''; } catch(_) {}
        if (bearer) headers['Authorization'] = 'Bearer ' + bearer;

        var parseResp = function(r) {
          return r.text().then(function(txt){
            if (siso && siso.isWire(txt)) return siso.decode(txt);
            try { return txt ? JSON.parse(txt) : { ok: r.ok, status: r.status }; } catch(_) { return { ok: r.ok, status: r.status }; }
          }).catch(function(){ return { ok: r.ok, status: r.status }; });
        };

        var applyResult = function(resData) {
          if (!resData || typeof resData !== 'object') return;
          if (resData.token && typeof window !== 'undefined') {
            window.danpheAuthToken = resData.token;
            try { if (typeof localStorage !== 'undefined') localStorage.setItem('danphe_auth_token', resData.token); } catch(_) {}
          }
          if (typeof window !== 'undefined' && window.__danpheWebState) {
            if (resData.alert_msg || resData.error || resData.message) {
              window.__danpheWebState.alert_msg = String(resData.alert_msg || resData.error || resData.message);
            }
            if (rxKey && resData.status !== undefined) {
              window.__danpheWebState[rxKey] = resData.status;
            }
            if (typeof window.__danpheUpdateDOM === 'function') window.__danpheUpdateDOM();
          }
          try {
            form.dispatchEvent(new CustomEvent('danphe:form-response', { bubbles: true, detail: { action: act, payload: data, response: resData } }));
          } catch(_) {}
        };

        var methodMatch = act.match(/^(post|put|delete|patch):(.+)$/i);
        var formEntity = form.getAttribute('data-entity') || '';
        var formTarget = (form.getAttribute('data-target') || 'add').toLowerCase();
        if ((act.indexOf('siso:') === 0 || (!methodMatch && formEntity)) && typeof window.__danpheSisoEntityMutation === 'function') {
          var sEnt = act.indexOf('siso:') === 0 ? act.slice(5).split(':').pop() : formEntity;
          var sOp = (formTarget === 'save' || formTarget === 'update') && data.id ? 'PATCH' : (formTarget === 'delete' ? 'DEL' : 'PUT');
          window.__danpheSisoEntityMutation(sOp, sEnt, data.id || '', data, isSilentForm ? null : form)
            .then(function(resData){ applyResult(resData || { ok: true }); });
          return;
        }
        if (methodMatch) {
          var reqBody = siso ? siso.encode(data) : JSON.stringify(data);
          var tkId = (apiUi && !isSilentForm) ? apiUi.begin(true, form) : 0;
          var bp = (typeof location !== 'undefined' && location.pathname.indexOf('/t/') === 0) ? location.pathname.split('/').slice(0, 3).join('/') : '';
          var tgtUrl = (methodMatch[2].indexOf('/') === 0 && methodMatch[2].indexOf('/t/') !== 0) ? (bp + methodMatch[2]) : methodMatch[2];
          fetch(tgtUrl, { method: methodMatch[1].toUpperCase(), headers: headers, body: reqBody })
            .then(parseResp)
            .then(function(resData){
              if (tkId && apiUi) apiUi.end(tkId, !resData || resData.ok !== false, (resData && (resData.error || resData.message)) || '', form);
              applyResult(resData);
            })
            .catch(function(err){
              if (tkId && apiUi) apiUi.end(tkId, false, (err && err.message) || 'Network error', form);
            });
        } else if (act) {
          var actBody = siso ? siso.encode({ action: act, values: data }) : JSON.stringify({ action: act, values: data });
          var tkId2 = (apiUi && !isSilentForm) ? apiUi.begin(true, form) : 0;
          fetch('/action', { method: 'POST', headers: headers, body: actBody })
            .then(parseResp)
            .then(function(resData){
              if (tkId2 && apiUi) apiUi.end(tkId2, !resData || resData.ok !== false, (resData && (resData.error || resData.message)) || '', form);
              applyResult(resData);
            })
            .catch(function(err){
              if (tkId2 && apiUi) apiUi.end(tkId2, false, (err && err.message) || 'Request failed', form);
            });
        }
      });
      // Pure-SISO Generic Entity + target Runtime (zero JSON, zero REST)
      (function initSisoTargetRuntime(){
        function sEsc(v){
          var s = String(v === undefined || v === null ? '' : v), o = '';
          for (var i = 0; i < s.length; i++){
            var c = s.charAt(i);
            o += c === '\\\\' ? '\\\\\\\\' : c === '|' ? '\\\\p' : c === '\\n' ? '\\\\n' : c === '\\r' ? '\\\\r' : c === '\\t' ? '\\\\t' : c;
          }
          return o;
        }
        function sSplit(line){
          var out = [], cur = '';
          for (var i = 0; i < line.length; i++){
            var c = line.charAt(i);
            if (c === '\\\\' && i + 1 < line.length){
              var n = line.charAt(++i);
              cur += n === 'p' ? '|' : n === 'n' ? '\\n' : n === 'r' ? '\\r' : n === 't' ? '\\t' : n;
            } else if (c === '|'){ out.push(cur); cur = ''; }
            else if (c !== '\\r') cur += c;
          }
          out.push(cur);
          return out;
        }
        function sParse(txt){
          var kv = {}, cols = [], rows = [], ok = false, httpStatus = 200;
          String(txt || '').split('\\n').forEach(function(ln){
            if (!ln) return;
            var p = sSplit(ln);
            if (p[0] === 'S'){ httpStatus = Number(p[1] || 200); ok = (p[2] === '1'); }
            else if ((p[0] === 'K' || p[0] === 'N' || p[0] === 'L') && p.length >= 3) kv[p[1]] = p[2];
            else if (p[0] === 'C') cols = p.slice(1);
            else if (p[0] === 'R'){
              var r = {};
              for (var ci = 0; ci < cols.length; ci++) r[cols[ci]] = p[ci + 1] !== undefined ? p[ci + 1] : '';
              rows.push(r);
            }
          });
          return { ok: ok, status: httpStatus, kv: kv, rows: rows };
        }
        function sEncodeFields(prefix, obj){
          var out = '';
          Object.keys(obj || {}).forEach(function(k){
            var v = obj[k];
            if (v === undefined || v === null) return;
            if (typeof v === 'number') out += 'N|' + prefix + sEsc(k) + '|' + String(Math.round(v)) + '\\n';
            else if (typeof v === 'boolean') out += 'L|' + prefix + sEsc(k) + '|' + (v ? '1' : '0') + '\\n';
            else out += 'K|' + prefix + sEsc(k) + '|' + sEsc(v) + '\\n';
          });
          return out;
        }
        function sBasePrefix(){
          var p = location.pathname;
          return p.indexOf('/t/') === 0 ? p.split('/').slice(0, 3).join('/') : '';
        }
        function sHeaders(){
          var h = { 'Content-Type': 'text/x-siso; charset=utf-8' };
          var t = (typeof window !== 'undefined' && window.danpheAuthToken) || '';
          try { if (!t && typeof localStorage !== 'undefined') t = localStorage.getItem('danphe_auth_token') || ''; } catch(_){}
          if (t) h['Authorization'] = 'Bearer ' + t;
          return h;
        }
        window.__danpheSiso = {
          isWire: function(txt){
            var s = String(txt || '').trim();
            return s.indexOf('S|') === 0 || s.indexOf('K|') === 0 || s.indexOf('N|') === 0 || s.indexOf('L|') === 0 || s.indexOf('O|') === 0 || s.indexOf('B|') === 0;
          },
          encode: function(obj){ return sEncodeFields('', obj || {}); },
          decode: function(txt){
            var p = sParse(txt);
            var out = Object.assign({ ok: p.ok, status: p.status, rows: p.rows }, p.kv);
            if (!p.ok && !out.error && out.err) {
              var eStr = String(out.err);
              out.error = (eStr === 'NOT_FOUND' || p.status === 404)
                ? 'Route not found (404)'
                : ((p.status === 401 || p.status === 403) ? ('Unauthorized (' + p.status + ')') : ('Wire error ' + eStr));
            }
            return out;
          }
        };
        window.__danpheParseSisoTable = sParse;
        window.__danpheSisoEncode = window.__danpheSiso.encode;
        window.__danpheSisoDecode = window.__danpheSiso.decode;
        (function initApiStatusUi(){
          if (typeof document === 'undefined' || window.__danpheApiStatus) return;
          var st = { seq: 0, reads: 0, muts: 0, lotusTm: null, resetTm: null, toastTm: null, guardTm: null };
          function ensureDom(){
            if (!document.head || !document.body) return false;
            if (!document.getElementById('danphe-api-status-css')){
              var cs = document.createElement('style');
              cs.id = 'danphe-api-status-css';
              cs.textContent =
                '#danphe-api-bar{position:fixed;top:0;left:0;right:0;height:2px;z-index:9998;pointer-events:none;opacity:0;transform:scaleX(0.18) translateZ(0);transform-origin:left center;background:linear-gradient(90deg,var(--theme-primary,#ff6b9d),#38bdf8,#4ade80);transition:opacity .2s ease,transform .35s ease;will-change:transform,opacity}' +
                'html[data-api-state="loading"] #danphe-api-bar{opacity:1;animation:dApiBarSlide 1.1s linear infinite}' +
                'html[data-api-state="success"] #danphe-api-bar{opacity:1;transform:scaleX(1) translateZ(0);background:var(--color-success,#4ade80)}' +
                'html[data-api-state="error"] #danphe-api-bar{opacity:1;transform:scaleX(1) translateZ(0);background:var(--color-danger,#ff4757)}' +
                '@keyframes dApiBarSlide{0%{transform:translateX(-40%) scaleX(0.35) translateZ(0)}50%{transform:translateX(20%) scaleX(0.55) translateZ(0)}100%{transform:translateX(100%) scaleX(0.35) translateZ(0)}}' +
                '.d-lotus-wrap{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) translateZ(0);z-index:9997;pointer-events:none;opacity:0;transition:opacity .25s ease;contain:layout paint}' +
                'html[data-api-lotus="1"] .d-lotus-wrap{opacity:1}' +
                '.d-lotus-box{position:relative;display:flex;align-items:center;justify-content:center;transform:scale(.45) translateZ(0);transition:transform .45s cubic-bezier(.2,.8,.3,1);will-change:transform}' +
                'html[data-api-lotus="1"] .d-lotus-box{transform:scale(1) translateZ(0)}' +
                'html[data-api-lotus="1"][data-api-state="loading"] .d-lotus-box svg{animation:dLotusSpin 2.4s linear infinite;will-change:transform}' +
                'html[data-api-state="success"] .d-lotus-box svg{filter:hue-rotate(120deg) saturate(1.25)}' +
                'html[data-api-state="error"] .d-lotus-box svg{filter:hue-rotate(-45deg) saturate(1.3)}' +
                '.d-lotus-spinner{transform-origin:100px 100px;animation:dSpin 1.4s linear infinite}' +
                'html[data-api-state="success"] .d-lotus-spinner,html[data-api-state="error"] .d-lotus-spinner{animation:none;opacity:0}' +
                '.d-lotus-badge{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) scale(0) translateZ(0);font-size:32px;font-weight:700;opacity:0;transition:transform .25s ease,opacity .25s ease;pointer-events:none}' +
                'html[data-api-lotus="1"][data-api-state="success"] .d-lotus-badge.ok{transform:translate(-50%,-50%) scale(1) translateZ(0);opacity:1;color:#4ade80}' +
                'html[data-api-lotus="1"][data-api-state="error"] .d-lotus-badge.err{transform:translate(-50%,-50%) scale(1) translateZ(0);opacity:1;color:#ff4757}' +
                '.d-lotus-lbl{position:absolute;bottom:-22px;left:50%;transform:translateX(-50%);font-size:11px;font-weight:700;letter-spacing:1.5px;white-space:nowrap;color:#f8fafc;text-shadow:0 1px 4px rgba(0,0,0,.7)}' +
                '#danphe-api-toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%) translateY(16px) translateZ(0);background:#0f172a;border:1px solid #4ade80;color:#4ade80;padding:10px 18px;border-radius:10px;font-size:12px;font-weight:700;opacity:0;pointer-events:none;z-index:9999;box-shadow:0 8px 24px rgba(0,0,0,.45);transition:transform .25s ease,opacity .25s ease;will-change:transform,opacity}' +
                '#danphe-api-toast.show{opacity:1;transform:translateX(-50%) translateY(0) translateZ(0)}' +
                '#danphe-api-toast.err{border-color:#ff4757;color:#fda4af}' +
                '[data-api-flash="ok"]{outline:2px solid #4ade80 !important;outline-offset:-2px;box-shadow:0 0 14px rgba(74,222,128,.35) !important;transition:box-shadow .25s ease}' +
                '[data-api-flash="err"]{outline:2px solid #ff4757 !important;outline-offset:-2px;box-shadow:0 0 14px rgba(255,71,87,.35) !important;transition:box-shadow .25s ease}' +
                '@keyframes dLotusSpin{to{transform:rotate(360deg)}}@keyframes dSpin{to{transform:rotate(360deg)}}' +
                '@media(max-width:600px){.d-lotus-box svg{width:136px;height:136px}.d-petal-in{display:none}}' +
                '@media(prefers-reduced-motion:reduce){#danphe-api-bar,.d-lotus-box,.d-lotus-spinner{animation:none !important}}';
              document.head.appendChild(cs);
            }
            if (!document.getElementById('danphe-api-bar')){
              var bar = document.createElement('div');
              bar.id = 'danphe-api-bar';
              bar.setAttribute('aria-hidden', 'true');
              document.body.appendChild(bar);
            }
            if (!document.getElementById('danphe-lotus-wrap')){
              var lw = document.createElement('div');
              lw.id = 'danphe-lotus-wrap';
              lw.className = 'd-lotus-wrap';
              lw.innerHTML =
                '<div class="d-lotus-box">' +
                  '<svg viewBox="0 0 200 200" width="168" height="168" aria-hidden="true">' +
                    '<defs><linearGradient id="dPG" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#c2185b"/><stop offset="60%" stop-color="#f06292"/><stop offset="100%" stop-color="#ffd1dc"/></linearGradient></defs>' +
                    '<g transform="rotate(0 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(45 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(90 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(135 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(180 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(225 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(270 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g transform="rotate(315 100 100)"><ellipse cx="100" cy="58" rx="10" ry="35" fill="url(#dPG)"/></g>' +
                    '<g class="d-petal-in" transform="rotate(22.5 100 100)"><ellipse cx="100" cy="68" rx="7" ry="26" fill="#ffe4ec" opacity="0.88"/></g>' +
                    '<g class="d-petal-in" transform="rotate(112.5 100 100)"><ellipse cx="100" cy="68" rx="7" ry="26" fill="#ffe4ec" opacity="0.88"/></g>' +
                    '<g class="d-petal-in" transform="rotate(202.5 100 100)"><ellipse cx="100" cy="68" rx="7" ry="26" fill="#ffe4ec" opacity="0.88"/></g>' +
                    '<g class="d-petal-in" transform="rotate(292.5 100 100)"><ellipse cx="100" cy="68" rx="7" ry="26" fill="#ffe4ec" opacity="0.88"/></g>' +
                    '<circle cx="100" cy="100" r="12" fill="#ffca28"/>' +
                    '<g class="d-lotus-spinner"><circle cx="100" cy="100" r="19" fill="none" stroke="#ff8fb3" stroke-width="2.5" stroke-dasharray="22 98" stroke-linecap="round"/></g>' +
                  '</svg>' +
                  '<div class="d-lotus-badge ok" aria-hidden="true">✓</div>' +
                  '<div class="d-lotus-badge err" aria-hidden="true">✕</div>' +
                  '<span id="danphe-lotus-lbl" class="d-lotus-lbl">LOADING...</span>' +
                '</div>';
              document.body.appendChild(lw);
            }
            if (!document.getElementById('danphe-api-toast')){
              var ts = document.createElement('div');
              ts.id = 'danphe-api-toast';
              ts.setAttribute('role', 'status');
              ts.setAttribute('aria-live', 'polite');
              document.body.appendChild(ts);
            }
            return true;
          }
          function showToast(msg, isErr){
            if (!msg || !ensureDom()) return;
            var ts = document.getElementById('danphe-api-toast');
            if (!ts) return;
            ts.textContent = (isErr ? '✕ ' : '✓ ') + String(msg);
            ts.className = 'show' + (isErr ? ' err' : '');
            clearTimeout(st.toastTm);
            st.toastTm = setTimeout(function(){ ts.classList.remove('show'); }, 2200);
          }
          function flashTarget(el, ok){
            if (!el || !el.setAttribute) return;
            el.setAttribute('data-api-flash', ok ? 'ok' : 'err');
            setTimeout(function(){ try { el.removeAttribute('data-api-flash'); } catch(_){} }, 450);
          }
          function setRootState(s){
            document.documentElement.setAttribute('data-api-state', s);
          }
          function dismiss(){
            clearTimeout(st.lotusTm); clearTimeout(st.resetTm); clearTimeout(st.guardTm);
            st.reads = 0; st.muts = 0;
            setRootState('idle');
            document.documentElement.removeAttribute('data-api-lotus');
          }
          document.addEventListener('keydown', function(e){ if (e.key === 'Escape') dismiss(); });
          var tokens = Object.create(null);
          window.__danpheApiStatus = {
            begin: function(isMutation, targetEl){
              if (!ensureDom()) return 0;
              var id = ++st.seq;
              tokens[id] = { mut: !!isMutation, el: targetEl || null };
              if (isMutation) st.muts++; else st.reads++;
              clearTimeout(st.resetTm);
              setRootState('loading');
              if (isMutation && !st.lotusTm){
                st.lotusTm = setTimeout(function(){
                  st.lotusTm = null;
                  if (st.muts > 0){
                    var lbl = document.getElementById('danphe-lotus-lbl');
                    if (lbl) lbl.textContent = 'SAVING...';
                    document.documentElement.setAttribute('data-api-lotus', '1');
                  }
                }, 180);
              }
              clearTimeout(st.guardTm);
              st.guardTm = setTimeout(dismiss, 20000);
              return id;
            },
            end: function(id, ok, msg, fallbackEl){
              var tk = id ? tokens[id] : null;
              if (tk){ delete tokens[id]; if (tk.mut) st.muts = Math.max(0, st.muts - 1); else st.reads = Math.max(0, st.reads - 1); }
              var isMut = tk ? tk.mut : true;
              var el = (tk && tk.el) || fallbackEl || null;
              if (st.muts === 0){ clearTimeout(st.lotusTm); st.lotusTm = null; }
              if (el) flashTarget(el, !!ok);
              var hadLotus = document.documentElement.getAttribute('data-api-lotus') === '1';
              if (st.reads === 0 && st.muts === 0){
                clearTimeout(st.guardTm);
                setRootState(ok ? 'success' : 'error');
                if (hadLotus){
                  var lbl = document.getElementById('danphe-lotus-lbl');
                  if (lbl) lbl.textContent = ok ? 'SUCCESS' : 'ERROR';
                }
                clearTimeout(st.resetTm);
                st.resetTm = setTimeout(function(){
                  if (st.reads === 0 && st.muts === 0){
                    setRootState('idle');
                    document.documentElement.removeAttribute('data-api-lotus');
                  }
                }, hadLotus ? 900 : 420);
              }
              if (isMut){
                showToast(msg || (ok ? 'Saved' : 'Request failed'), !ok);
              } else if (!ok && msg){
                showToast(msg, true);
              }
            },
            toast: showToast,
            dismiss: dismiss
          };
        })();
        window.__danpheSisoEntityMutation = function(op, entity, docId, fields, targetEl){
          var apiUi = window.__danpheApiStatus;
          var tkId = apiUi ? apiUi.begin(op !== 'FIND', targetEl) : 0;
          var body = 'K|entity|' + sEsc(entity) + '\\nK|op|' + sEsc(op) + '\\n';
          if (docId !== undefined && docId !== null && String(docId) !== '') {
            var nId = Number(docId);
            body += (isFinite(nId) && String(nId) === String(docId) ? ('N|w_id|' + nId) : ('K|w_id|' + sEsc(docId))) + '\\n';
          }
          body += sEncodeFields('f_', fields || {});
          return fetch(sBasePrefix() + '/siso', { method: 'POST', headers: sHeaders(), body: body })
            .then(function(r){ return r.text().then(function(t){ return sParse(t); }); })
            .then(function(res){
              var msg = (res && res.kv && (res.kv.error || res.kv.message)) || (res && res.ok ? (op === 'DEL' ? 'Deleted' : 'Saved') : 'SISO error');
              if (tkId && apiUi) apiUi.end(tkId, !!(res && res.ok), msg, targetEl);
              if (res && res.ok) {
                window.__danpheRefreshSisoTables(entity);
                try { document.dispatchEvent(new CustomEvent('danphe:siso-mutated', { detail: { entity: entity, op: op } })); } catch(_){}
              }
              return res;
            })
            .catch(function(err){
              if (tkId && apiUi) apiUi.end(tkId, false, (err && err.message) || 'Network error', targetEl);
              return { ok: false, status: 500, kv: { error: 'Network error' } };
            });
        };
        window.__danpheLoadSisoTable = function(box){
          var ent = box && box.getAttribute('data-entity');
          if (!ent) return Promise.resolve();
          var apiUi = window.__danpheApiStatus;
          var tkId = apiUi ? apiUi.begin(false, null) : 0;
          var kv = TitanLogicCompiler.decodeMetaSpec(box.getAttribute('data-panel-spec') || '');
          var colDefs = (kv.cols || '').split(',').filter(Boolean).map(function(c){
            var p = c.split(':');
            return { key: p[0] || '', label: p[1] || p[0] || '', align: p[2] || 'left', pill: p[3] === '1' || p[3] === 'true' };
          });
          var colKeys = colDefs.map(function(c){ return c.key; });
          if (colKeys.indexOf('id') === -1) colKeys.unshift('id');
          var body = 'K|entity|' + sEsc(ent) + '\\nK|op|FIND\\nK|cols|' + sEsc(colKeys.join(',')) + '\\nN|limit|250\\n';
          return fetch(sBasePrefix() + '/siso', { method: 'POST', headers: sHeaders(), body: body })
            .then(function(r){ return r.text(); })
            .then(function(txt){
              var res = sParse(txt);
              if (tkId && apiUi) apiUi.end(tkId, !!(res && res.ok), (res && res.kv && res.kv.error) || '', null);
              if (!res.ok) return res;
              var tbody = box.querySelector('tbody');
              if (!tbody) return res;
              var isCrud = box.getAttribute('data-crud') === '1';
              tbody.innerHTML = (res.rows || []).map(function(row){
                var rowId = row.id !== undefined ? String(row.id) : '';
                var tds = colDefs.map(function(c){
                  var val = row[c.key] !== undefined ? String(row[c.key]) : '';
                  if (isCrud && c.key !== 'id') {
                    return '<td style="text-align:' + esc(c.align) + ';padding:6px;"><input name="' + esc(c.key) + '" value="' + esc(val) + '" style="width:100%;min-width:80px;background:rgba(15,23,42,0.55);color:inherit;border:1px solid rgba(148,163,184,0.28);border-radius:6px;padding:4px 8px;font-size:12px;"/></td>';
                  }
                  if (c.pill && val) return '<td style="text-align:' + esc(c.align) + ';padding:8px;"><span class="panel-badge" style="background:#059669">' + esc(val) + '</span></td>';
                  return '<td style="text-align:' + esc(c.align) + ';padding:8px;">' + esc(val) + '</td>';
                }).join('');
                if (isCrud) {
                  tds += '<td style="padding:6px;text-align:right;white-space:nowrap;"><button type="button" data-target="save" target="save" data-entity="' + esc(ent) + '" data-id="' + esc(rowId) + '" class="tab-btn" style="margin-right:4px;">Save</button><button type="button" data-target="delete" target="delete" data-entity="' + esc(ent) + '" data-id="' + esc(rowId) + '" class="tab-btn">Delete</button></td>';
                }
                return '<tr data-entity="' + esc(ent) + '" data-id="' + esc(rowId) + '">' + tds + '</tr>';
              }).join('');
              return res;
            }).catch(function(err){
              if (tkId && apiUi) apiUi.end(tkId, false, (err && err.message) || '', null);
            });
        };
        window.__danpheRefreshSisoTables = function(onlyEntity){
          document.querySelectorAll('[data-panel-op="0x5A"][data-entity]').forEach(function(box){
            if (!onlyEntity || box.getAttribute('data-entity') === onlyEntity) {
              window.__danpheLoadSisoTable(box);
            }
          });
        };
        if (typeof document !== 'undefined') {
          document.addEventListener('danphe:form-response', function(){ setTimeout(function(){ window.__danpheRefreshSisoTables(); }, 40); });
        }
      })();
      window.__danpheMorphSchemaForm = function(formOrId, desc) {
        var f = typeof formOrId === 'string' ? document.getElementById(formOrId) : formOrId;
        if (!f || !desc) return;
        if (desc.action !== undefined) f.setAttribute('data-action', String(desc.action));
        var titleEl = f.querySelector('.pw-title');
        if (titleEl && desc.label !== undefined) titleEl.textContent = String(desc.label);
        var btnEl = f.querySelector('button[type="submit"]');
        if (btnEl && desc.submit !== undefined) btnEl.textContent = String(desc.submit);
        if (desc.fields !== undefined) {
          Array.prototype.slice.call(f.querySelectorAll('label')).forEach(function(l){ l.remove(); });
          var anchor = btnEl || null;
          String(desc.fields).split(',').filter(Boolean).forEach(function(fld, idx){
            var p = fld.split(':'), nm = p[0] || ('f_' + idx), tp = (p[1] || 'text').toLowerCase(), lb = p[2] || nm, df = p[3] || '', ops = p[4] ? p[4].split('|') : [];
            var lbl = document.createElement('label');
            lbl.setAttribute('style', 'display:flex;flex-direction:column;gap:4px;margin-bottom:8px;font-size:12px;color:var(--pw-label-fg,#94a3b8);');
            var sp = document.createElement('span'); sp.textContent = lb; lbl.appendChild(sp);
            var inp;
            if (tp === 'select' || tp === 'dropdown') {
              inp = document.createElement('select');
              ops.forEach(function(o){ var opt = document.createElement('option'); opt.value = o; opt.textContent = o; if (o === df) opt.selected = true; inp.appendChild(opt); });
            } else {
              inp = document.createElement('input');
              inp.type = tp === 'password' ? 'password' : ((tp === 'number' || tp === 'int' || tp === 'float') ? 'number' : 'text');
              inp.value = df;
            }
            inp.name = nm;
            inp.setAttribute('style', 'min-height:44px;background:var(--pw-input-bg,rgba(15,23,42,0.85));color:var(--pw-input-fg,#f8fafc);border:1px solid var(--pw-input-bd,rgba(148,163,184,0.32));border-radius:8px;padding:6px 10px;');
            lbl.appendChild(inp);
            f.insertBefore(lbl, anchor);
          });
        }
      };
      if (window.danpheState && window.danpheState.on) {
        window.danpheState.on('*', function(reg, val){ window.__danpheUpdatePanelWidget(reg, val); });
      }
    })();`;
}

module.exports = { renderPanelTag, getClientRuntimeScript };
