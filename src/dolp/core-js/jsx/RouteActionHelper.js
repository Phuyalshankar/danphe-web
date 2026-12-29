/**
 * RouteActionHelper.js
 * Danphe-Native Pro
 *
 * Resolves single, comma-separated, and negated (!page) route visibility attrs
 * plus optional route-enter HTTP fetch URLs (`|fetch:/api/...`).
 */
function resolveRouteAction(props, rxReg, resolveRouteIndex) {
    const pageAttr = props.page !== undefined ? props.page : (props.when !== undefined ? props.when : props.show);
    const notPageAttr = props.notPage !== undefined ? props.notPage : props.hideOn;
    const routeFetchAttr = (props.fetch !== undefined && String(props.fetch).trim()) ? String(props.fetch).trim() : '';
    const fetchSuffix = routeFetchAttr ? `|fetch:${routeFetchAttr}` : '';
    const rawRail = props.rightRail !== undefined ? props.rightRail : props.rightrail;
    const railSuffix = (rawRail === false || rawRail === 'false' || rawRail === 0 || rawRail === '0')
        ? '|rightrail:off'
        : ((rawRail === true || rawRail === 'true' || rawRail === 1 || rawRail === '1') ? '|rightrail:on' : '');
    const metaSuffix = `${fetchSuffix}${railSuffix}`;

    if (pageAttr === undefined && notPageAttr === undefined) {
        if (routeFetchAttr) return { action: `fetch:${routeFetchAttr}${railSuffix}` };
        if (railSuffix) return { action: railSuffix.substring(1) };
        return null;
    }

    const routeReg = (rxReg > 0) ? rxReg : 10;
    const bindReg = props.bindReg || routeReg;
    const resolveList = (raw) => String(raw).split(',').map((part) => {
        const r = resolveRouteIndex(part.trim(), props.rx || props.reg);
        return r !== undefined ? r : 0;
    });

    if (notPageAttr !== undefined) {
        const exList = resolveList(notPageAttr);
        return {
            bindReg,
            page: String(exList[0]),
            action: `page:${routeReg}:!${exList.join(',')}${metaSuffix}`
        };
    }

    const inList = String(pageAttr).indexOf(',') !== -1
        ? resolveList(pageAttr)
        : [(() => {
            const r = resolveRouteIndex(pageAttr, props.rx || props.reg);
            return r !== undefined ? r : 0;
        })()];
    return {
        bindReg,
        page: String(inList[0]),
        action: `page:${routeReg}:${inList.join(',')}${metaSuffix}`
    };
}

function resolveSecondaryTx(props, resolveSymbol, resolveRouteIndex) {
    const out = [];
    if (props && props.id === 'btn-logout') out.push('auth:logout');
    const bodyProp = props && (props.body !== undefined ? props.body : props.payload);
    if (bodyProp !== undefined && String(bodyProp).trim()) {
        out.push(`body:${String(bodyProp).trim()}`);
    }
    const rawMeta = props && (props['data-tx-meta'] || props.txMeta);
    if (rawMeta && typeof rawMeta === 'string') {
        const parts = rawMeta.split(',');
        for (let i = 0; i < parts.length; i++) {
            const kv = parts[i].trim();
            const eqIdx = kv.indexOf('=');
            if (eqIdx <= 0) continue;
            const regName = kv.substring(0, eqIdx).trim();
            const valName = kv.substring(eqIdx + 1).trim();
            const sym = resolveSymbol ? resolveSymbol(regName, false) : null;
            if (sym && sym.reg > 0) {
                let valIdx = resolveRouteIndex ? resolveRouteIndex(valName, regName) : undefined;
                if (valIdx === undefined && resolveSymbol) {
                    const valSym = resolveSymbol(valName, false);
                    if (valSym && valSym.reg > 0) valIdx = valSym.reg;
                }
                if (valIdx !== undefined) {
                    const slot = sym.slot || 0;
                    out.push(slot > 0 ? `tx:${sym.reg}:${slot}:${valIdx}` : `tx:${sym.reg}:${valIdx}`);
                }
            }
        }
    }
    const rawCan = props && (props.can !== undefined ? props.can : props['data-can']);
    if (rawCan !== undefined && String(rawCan).trim()) {
        out.push(`can:${String(rawCan).trim()}`);
    }
    const rawRoles = props && (props.roles !== undefined ? props.roles : props['data-roles']);
    if (rawRoles !== undefined && String(rawRoles).trim()) {
        out.push(`roles:${String(rawRoles).trim()}`);
    }
    return out.join('|');
}

module.exports = { resolveRouteAction, resolveSecondaryTx };
