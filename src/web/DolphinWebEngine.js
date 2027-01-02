'use strict';

const path = require('path');
const fs = require('fs');

const WebCSS = require('./WebCSS');
const PanelWebWidgets = require('./PanelWebWidgets');
const WebStateEngine = require('./WebStateEngine');
const WebMultimedia = require('./WebMultimedia');
const WebNavigation = require('./WebNavigation');
const WebResilienceRuntime = require('./WebResilienceRuntime');
const { lowerAction } = require('../compiler/ActionLowerer');

let titanDomBundle = '';
try {
    titanDomBundle = fs.readFileSync(path.join(__dirname, 'titan-dom.browser.js'), 'utf8');
} catch (e) {
    titanDomBundle = '';
}

/**
 * DolphinWebEngine — Smart Universal Dual-Target Web & SEO Engine
 * Renders Dolphin Native JSX pages into Semantic HTML5 with 100% Google SEO indexing
 * without touching or polluting the mobile Titan C++/Kotlin binary engine.
 * Decoupled into WebCSS, WebStateEngine, WebMultimedia, and WebNavigation modules.
 */
class DolphinWebEngine {
    constructor() {
        this.ub = null;
        try {
            this.ub = require('../framework/ub');
        } catch (e) {
            this.ub = null;
        }
        this._ensureGlobalHooks();
    }

    _ensureGlobalHooks() {
        if (typeof global.useState === 'undefined') {
            global.useState = function(initial) {
                var val = typeof initial === 'function' ? initial() : initial;
                return [val, function() {}];
            };
        }
        if (typeof global.useEffect === 'undefined') {
            global.useEffect = function(fn) {};
        }
        if (typeof global.useRef === 'undefined') {
            global.useRef = function(initial) { return { current: initial }; };
        }
        if (typeof global.useMemo === 'undefined') {
            global.useMemo = function(fn) { return typeof fn === 'function' ? fn() : fn; };
        }
        if (typeof global.useCallback === 'undefined') {
            global.useCallback = function(fn) { return fn; };
        }
        if (typeof process !== 'undefined' && process.env) {
            process.env.IS_WEB_ENGINE = 'true';
        }
        if (typeof global.useNanoState === 'undefined') {
            global.useNanoState = function(key, initial) {
                return [initial, function() {}];
            };
        }
    }

    _parseStateKeyString(str, stateMap = {}) {
        return WebStateEngine.parseStateKeyString(str, stateMap, this._escapeHTML.bind(this));
    }

    _isNonWebTarget(rawTarget) {
        if (!rawTarget) return false;
        const cleaned = String(rawTarget).toLowerCase()
            .split(',').join(' ')
            .split(';').join(' ')
            .split('\t').join(' ')
            .split('\n').join(' ')
            .split('\r').join(' ');
        const parts = cleaned.split(' ');
        let hasWebInclude = false;
        let hasNonWebOnly = false;
        for (let i = 0; i < parts.length; i++) {
            const tok = parts[i];
            if (!tok) continue;
            if (tok === '!web' || tok === '!browser' || tok === '!desktop') return true;
            if (tok === 'web' || tok === 'webonly' || tok === 'browser' || tok === 'desktop' || tok === 'seo' || tok === 'all' || tok === 'universal' || tok === 'any') {
                hasWebInclude = true;
            } else if (tok === 'mobile' || tok === 'mobileonly' || tok === 'android' || tok === 'ios' || tok === 'phone' || tok === 'native' || tok === 'nativeonly' || tok === 'lvgl' || tok === 'embedded' || tok === 'mcu') {
                hasNonWebOnly = true;
            }
        }
        return !hasWebInclude && hasNonWebOnly;
    }

    /**
     * Converts a Dolphin Native Component VNode into Semantic HTML5 with NanoStore State Resolution
     */
    vnodeToHTML(vnode, stateMap = {}) {
        // Target filtering for Web Engine: skip native/mobile-only elements
        const rawTarget = vnode ? (vnode.target || (vnode.props && (vnode.props.target || vnode.props.platform)) || (vnode.attributes && (vnode.attributes.target || vnode.attributes.platform))) : '';
        if (this._isNonWebTarget(rawTarget)) {
            return '';
        }

        if (typeof vnode === 'function') {
            try {
                return this.vnodeToHTML(vnode(), stateMap);
            } catch (e) {
                return '';
            }
        }
        if (vnode && typeof vnode.type === 'function') {
            try {
                return this.vnodeToHTML(vnode.type(vnode.props || {}), stateMap);
            } catch (e) {
                return '';
            }
        }
        if (vnode && typeof vnode.tag === 'function') {
            try {
                return this.vnodeToHTML(vnode.tag(vnode.props || {}), stateMap);
            } catch (e) {
                return '';
            }
        }
        if (typeof vnode === 'string' || typeof vnode === 'number') {
            return this._parseStateKeyString(String(vnode), stateMap);
        }
        if (Array.isArray(vnode)) {
            return vnode.map(child => this.vnodeToHTML(child, stateMap)).join('');
        }
        // Handle Fragment nodes
        if (vnode.type === 'fragment') {
            return (vnode.children || []).map(c => this.vnodeToHTML(c, stateMap)).join('');
        }

        // Handle HTML AST text node ({ type: 'text', value: '...' })
        if (vnode.type === 'text' || (vnode.value !== undefined && !vnode.tag && !vnode.children)) {
            const val = String(vnode.value || '').trim();
            if (!val || val.startsWith('{/*') || val.startsWith('//')) return '';
            return this._parseStateKeyString(val, stateMap);
        }

        // Normalize attributes: merge vnode.props and case-insensitive vnode.attributes
        const rawAttrs = vnode.attributes || {};
        const normAttrs = {};
        Object.keys(rawAttrs).forEach(k => {
            normAttrs[k.toLowerCase()] = rawAttrs[k];
        });

        const props = {
            ...normAttrs,
            ...(vnode.stateKey ? { stateKey: vnode.stateKey } : {}),
            ...(vnode.statekey ? { statekey: vnode.statekey } : {}),
            ...(vnode.action ? { action: vnode.action } : {}),
            ...(vnode.bus ? { bus: vnode.bus } : {}),
            ...(vnode.props || {})
        };
        if (!props.className && (props.class || normAttrs.class)) {
            props.className = props.class || normAttrs.class;
        }

        // PLATFORM FILTERING: If tag is marked for mobile/native, skip for Web HTML!
        if (this._isNonWebTarget(props.target || props.platform)) {
            return '';
        }

        // 🛡️ PIPE UNWRAP: Unwrap | ... | for Web so web-only classes cleanly override mobile classes!
        if (props.className && typeof props.className === 'string' && props.className.includes('|')) {
            const pipeMatches = props.className.match(/\|([\s\S]*?)\|/g) || [];
            const webOverrides = pipeMatches.map(s => s.slice(1, -1)).join(' ');
            let baseClasses = props.className.replace(/\|[\s\S]*?\|/g, ' ');
            if (/\bflex-row\b/.test(webOverrides)) baseClasses = baseClasses.replace(/\bflex-col\b/g, ' ');
            if (/\bflex-col\b/.test(webOverrides)) baseClasses = baseClasses.replace(/\bflex-row\b/g, ' ');
            if (/\bw-auto\b/.test(webOverrides)) baseClasses = baseClasses.replace(/\bw-full\b/g, ' ');
            props.className = (baseClasses + ' ' + webOverrides).replace(/\s+/g, ' ').trim();
        }

        const children = props.children || vnode.children || vnode.text || [];

        // Functional Component expansion (e.g. <DashboardPage />, <StudentsPage />)
        if (typeof vnode.tag === 'function') {
            const expanded = vnode.tag({ ...props, children });
            return this.vnodeToHTML(expanded, stateMap);
        }

        // Determine HTML tag
        const compTypeProp = String(props.type || '').toLowerCase();
        let rawTag = (compTypeProp === '0x60' || compTypeProp === 'webview')
            ? 'iframe'
            : ((vnode.type && vnode.type !== 'element' && vnode.type !== 'fragment')
                ? vnode.type
                : (vnode.tag || props.tag || 'div'));
        if (typeof rawTag !== 'string') rawTag = 'div';
        rawTag = rawTag.toLowerCase();

        if (rawTag === 'mobileonly' || rawTag === 'nativeonly') return '';
        if (rawTag === 'webonly') rawTag = 'div';

        const tagMap = {
            'screen': 'main',
            'screencontainer': 'main',
            'text': 'p',
            'heading': 'h1',
            'title': 'h2',
            'subtitle': 'h3',
            'button': 'button',
            'image': 'img',
            'input': 'input',
            'row': 'div',
            'column': 'div',
            'stack': 'div',
            'vstack': 'div',
            'hstack': 'div',
            'spacer': 'div',
            'divider': 'hr',
            'container': 'div',
            'wrap': 'div',
            'center': 'div',
            'card': 'article',
            'flip-card': 'div',
            'flipcard': 'div',
            'list': 'div',
            'header': 'header',
            'footer': 'footer',
            'sidebar': 'aside',
            'rightrail': 'aside',
            'right-rail': 'aside',
            'nav': 'nav',
            'webview': 'iframe',
            '0x60': 'iframe',
            'nativecanvas': 'canvas',
            '0x61': 'canvas'
        };

        // 📐 Auto Layout Class & Style Initialization
        let inlineStyle = '';
        const autoLayoutClasses = [];
        if (rawTag === 'vstack') autoLayoutClasses.push('vstack');
        else if (rawTag === 'hstack') autoLayoutClasses.push('hstack');
        else if (rawTag === 'spacer') autoLayoutClasses.push('spacer');
        else if (rawTag === 'divider') autoLayoutClasses.push('divider');
        else if (rawTag === 'container') autoLayoutClasses.push('container-center');
        else if (rawTag === 'wrap') autoLayoutClasses.push('flex flex-wrap');
        else if (rawTag === 'center') autoLayoutClasses.push('flex items-center justify-center');

        // Layout props: gap, align, justify
        if (props.gap !== undefined) {
            const g = props.gap;
            const gapVal = typeof g === 'number' ? (g <= 12 ? `${g * 4}px` : `${g}px`) : String(g);
            inlineStyle = inlineStyle ? `gap:${gapVal} !important;${inlineStyle}` : `gap:${gapVal} !important`;
        }
        if (props.align) {
            const aMap = { 'center': 'items-center', 'start': 'items-start', 'end': 'items-end', 'stretch': 'items-stretch', 'baseline': 'items-baseline' };
            if (aMap[props.align]) autoLayoutClasses.push(aMap[props.align]);
        }
        if (props.justify) {
            const jMap = { 'center': 'justify-center', 'start': 'justify-start', 'end': 'justify-end', 'between': 'justify-between', 'around': 'justify-around', 'evenly': 'justify-evenly' };
            if (jMap[props.justify]) autoLayoutClasses.push(jMap[props.justify]);
        }

        if (autoLayoutClasses.length > 0) {
            props.className = props.className ? `${autoLayoutClasses.join(' ')} ${props.className}` : autoLayoutClasses.join(' ');
        }
        if (rawTag === 'flip-card' || rawTag === 'flipcard') {
            props.className = props.className ? `titan-flipcard ${props.className}` : 'titan-flipcard';
        } else if (rawTag === 'rightrail' || rawTag === 'right-rail') {
            props.className = props.className ? `titan-right-rail ${props.className}` : 'titan-right-rail';
        }

        let htmlTag = tagMap[rawTag] || rawTag || 'div';
        if (compTypeProp === '0x60' || compTypeProp === 'webview') {
            htmlTag = 'iframe';
        } else if (compTypeProp === '0x61' || compTypeProp === 'nativecanvas') {
            htmlTag = 'canvas';
        }

        // Inline Utility Style Generator
        inlineStyle = inlineStyle ? `${inlineStyle};${this._classNameToStyle(props.className)}` : this._classNameToStyle(props.className);

        // Resolve custom gradient="danphe" / gradient="gradient-horiz-..." attributes
        const gradAttr = props.gradient || (props.attributes && props.attributes.gradient) || null;
        if (gradAttr) {
            const gradCss = this._resolveGradientString(gradAttr);
            if (gradCss) {
                inlineStyle = inlineStyle ? `background-image:${gradCss} !important;${inlineStyle}` : `background-image:${gradCss} !important`;
            }
        }

        const svgTags = ['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'defs', 'clippath', 'use'];
        if (svgTags.includes(rawTag)) {
            htmlTag = rawTag;
        }

        if (rawTag === 'icon') {
            const iconName = String(props.name ?? props.icon ?? props.className ?? ''); // int ids supported: <icon name={5} />
            const webClasses = String(props.className || '').replace(/\s+/g, ' ').trim();
            // Check 557 Inbuilt Mathematical SVG Vectors first (100% Offline)
            if (!this._inbuiltIconsMap) {
                try {
                    // Danphe inbuilt icons (560) is a framework-level default asset.
                    // Resolution order: canonical runtime path, native-pro layout (icons/), local assets.
                    const candidates = [
                        path.resolve(__dirname, '../../runtime/android/danphe_icons.json'),
                        path.resolve(__dirname, '../../icons/danphe_icons.json'),
                        path.resolve(__dirname, './assets/danphe_icons.json')
                    ];
                    const iconPath = candidates.find(p => fs.existsSync(p));
                    this._inbuiltIconsMap = iconPath ? JSON.parse(fs.readFileSync(iconPath, 'utf8')) : {};
                } catch (_) {
                    this._inbuiltIconsMap = {};
                }
            }
            const cleanToken = iconName.replace(/^(fa-(solid|regular|brands)-?|fa-|icon-)/, '').trim().toLowerCase();
            const findIcon = (tok) => {
                if (tok === null || tok === undefined) return null;
                const t = String(tok);
                if (/^\d+$/.test(t)) return Object.values(this._inbuiltIconsMap).find(v => v.id === Number(t)) || this._inbuiltIconsMap[t] || null;
                return this._inbuiltIconsMap[t] || Object.values(this._inbuiltIconsMap).find(v => v.name === t);
            };
            // Value-bucket icons: <icon name="battery" value={87} /> / <icon value={5} /> (battery default)
            const bucketFor = (fam, num) => {
                if (fam === 'battery') return num >= 100 ? 'battery_100' : num >= 75 ? 'battery_75' : num >= 50 ? 'battery_50' : num >= 25 ? 'battery_25' : 'battery_critical';
                if (fam === 'wifi') return num >= 75 ? 'wifi_full' : num >= 40 ? 'wifi_med' : num > 0 ? 'wifi_low' : 'wifi_off';
                const steps = [100, 75, 50, 25, 0];
                for (const s of steps) { if (num >= s && findIcon(fam + '_' + s)) return fam + '_' + s; }
                return findIcon(fam + '_' + num) ? fam + '_' + num : null;
            };
            const numVal = props.value !== undefined && props.value !== null && !isNaN(Number(props.value)) ? Number(props.value) : null;
            const bindKey = props.rx || props.stateKey || props.statekey || null;
            const family = cleanToken.replace(/-/g, '_') || (numVal !== null ? 'battery' : '');
            let iconDef = null;
            if (numVal !== null && family) {
                const bucket = bucketFor(family, numVal);
                if (bucket) iconDef = findIcon(bucket);
            }
            if (!iconDef && bindKey && (family === 'battery' || family === 'wifi')) {
                const sv = stateMap ? (stateMap[bindKey] !== undefined ? stateMap[bindKey] : stateMap['bus:' + bindKey]) : undefined;
                if (sv !== undefined && sv !== null && !isNaN(Number(sv))) {
                    const bucket = bucketFor(family, Number(sv));
                    if (bucket) iconDef = findIcon(bucket);
                }
            }
            if (!iconDef && family) iconDef = findIcon(family);
            if (!iconDef && cleanToken) iconDef = findIcon(cleanToken.replace(/-/g, '_'));

            if (iconDef && iconDef.path) {
                const sz = props.size ? `${props.size}px` : '28px';
                let liveAttrs = '';
                if (bindKey && (family === 'battery' || family === 'wifi')) {
                    const levels = family === 'battery' ? ['battery_critical', 'battery_25', 'battery_50', 'battery_75', 'battery_100'] : ['wifi_off', 'wifi_low', 'wifi_med', 'wifi_full'];
                    const paths = {};
                    for (const lv of levels) { const d = findIcon(lv); if (d && d.path) paths[lv] = d.path; }
                    liveAttrs = ` data-icon-family="${this._escapeHTML(family)}" data-icon-key="${this._escapeHTML(String(bindKey))}" data-icon-paths="${this._escapeHTML(JSON.stringify(paths))}"`;
                }
                return `<span class="inline-flex items-center justify-center shrink-0 ${this._escapeHTML(webClasses)}" style="width:${sz};height:${sz};display:inline-flex;align-items:center;justify-content:center;${this._escapeHTML(inlineStyle)}"${liveAttrs}><svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconDef.path}</svg></span>`;
            }

            if (/^\d+$/.test(cleanToken)) {
                const sz2 = props.size ? `${props.size}px` : '28px';
                return `<span class="inline-flex items-center justify-center shrink-0 ${this._escapeHTML(webClasses)}" style="width:${sz2};height:${sz2};display:inline-flex;align-items:center;justify-content:center;${this._escapeHTML(inlineStyle)}"></span>`;
            }
            const faClass = iconName.startsWith('fa-') || iconName.includes('fa-') ? iconName : `fa-solid fa-${iconName}`;
            return `<i class="${faClass} ${this._escapeHTML(webClasses)}" style="${this._escapeHTML(inlineStyle)}"></i>`;
        }

        // 🎴 FlipCard (native-pro contract): front = mirror (read-only), back = editable (inputs).
        // <flip-card>, <card> with mirror/editable/flip children, or 2-face <card> with act="flip|save|delete|..." -> 3D inner wrapper.
        const flipKids = Array.isArray(props.children || vnode.children) ? (props.children || vnode.children) : [];
        const hasFlipChild = flipKids.some(k => k && typeof k === 'object' && ['mirror', 'editable', 'flip'].includes(String((k.props && (k.props.target || k.props['data-target'])) || '').toLowerCase()));
        const _hasCardActDescendant = (node) => {
            if (!node || typeof node !== 'object') return false;
            const np = node.props || {};
            const na = String(np.act || np['data-act'] || np.target || np['data-target'] || '').toLowerCase().trim();
            if (['mirror', 'editable', 'flip', 'save', 'update', 'delete', 'add'].includes(na)) return true;
            const nc = Array.isArray(np.children || node.children) ? (np.children || node.children) : [];
            return nc.some(_hasCardActDescendant);
        };
        const hasActFlipFaces = rawTag === 'card' && !hasFlipChild && flipKids.length >= 2 && flipKids.some(_hasCardActDescendant);
        if (rawTag === 'flip-card' || rawTag === 'flipcard' || (rawTag === 'card' && (hasFlipChild || hasActFlipFaces))) {
            const flipWebClasses = String(props.className || '').replace(/\s+/g, ' ').trim();
            let front = null;
            let back = null;
            const extras = [];
            if (hasActFlipFaces) {
                front = this.vnodeToHTML(flipKids[0], stateMap);
                back = this.vnodeToHTML(flipKids[1], stateMap);
                for (let fi = 2; fi < flipKids.length; fi++) extras.push(this.vnodeToHTML(flipKids[fi], stateMap));
            } else {
                for (const kid of flipKids) {
                    const kt = kid && typeof kid === 'object' ? String((kid.props && (kid.props.target || kid.props['data-target'])) || '').toLowerCase() : '';
                    const rendered = this.vnodeToHTML(kid, stateMap);
                    if (kt === 'editable' && !back) back = rendered;
                    else if (kt === 'mirror' && !front) front = rendered;
                    else extras.push(rendered);
                }
            }
            if (!front && extras.length) front = extras.shift();
            if (!front && back) { front = back; back = null; }
            const idAttr = props.id ? ` id="${this._escapeHTML(props.id)}"` : '';
            const entVal = props.entity || props['data-entity'];
            const entAttr = entVal ? ` entity="${this._escapeHTML(String(entVal))}" data-entity="${this._escapeHTML(String(entVal))}"` : '';
            const colVal = props['data-col'] || props.dataCol || props.collection || entVal;
            const colAttr = colVal ? ` data-col="${this._escapeHTML(String(colVal))}"` : '';
            const docVal = props['data-id'] || props.dataId;
            const docAttr = docVal !== undefined && docVal !== null && docVal !== '' ? ` data-id="${this._escapeHTML(String(docVal))}"` : '';
            const fCan = props.can !== undefined ? props.can : props['data-can'];
            const fCanAttr = fCan !== undefined ? ` data-can="${this._escapeHTML(String(fCan))}"` : '';
            const fRoles = props.roles !== undefined ? props.roles : props['data-roles'];
            const fRolesAttr = fRoles !== undefined ? ` data-roles="${this._escapeHTML(String(fRoles))}"` : '';
            if (!back) {
                return `<div class="titan-flipcard ${this._escapeHTML(flipWebClasses)}"${idAttr}${entAttr}${colAttr}${docAttr}${fCanAttr}${fRolesAttr} style="${this._escapeHTML(inlineStyle)}">${front || ''}${extras.join('')}</div>`;
            }
            return `<div class="titan-flipcard flip3d ${this._escapeHTML(flipWebClasses)}"${idAttr}${entAttr}${colAttr}${docAttr}${fCanAttr}${fRolesAttr} style="${this._escapeHTML(inlineStyle)}"><div class="titan-flipcard-inner"><div class="flip-face-front">${front || ''}${extras.join('')}</div><div class="flip-face-back">${back}</div></div></div>`;
        }

        if (rawTag === 'slider' || rawTag === 'range' || compTypeProp === '0x19' || compTypeProp === 'slider') {
            const min = props.min !== undefined ? props.min : 0;
            const max = props.max !== undefined ? props.max : 255;
            const step = props.step !== undefined ? props.step : 1;
            const action = props.action || props.act || props['data-act'] || '';
            const sKey = props.stateKey || props.statekey || '';
            const curVal = (sKey && stateMap && stateMap[sKey] !== undefined)
                ? stateMap[sKey]
                : (props.value !== undefined ? props.value : (props.defaultValue !== undefined ? props.defaultValue : min));
            const webClasses = String(props.className || '').replace(/\s+/g, ' ').trim();
            const sliderStyle = `pointer-events:auto;cursor:pointer;accent-color:#38bdf8;width:100%;height:6px;background:#334155;border-radius:9999px;outline:none;${inlineStyle}`;
            const sKeyAttr = sKey ? `data-state-key="${this._escapeHTML(sKey)}" name="${this._escapeHTML(sKey)}" tb-bind="${this._escapeHTML(sKey)}"` : '';
            const actionAttr = action ? `data-action="${this._escapeHTML(action)}" tb-on:input="action:${this._escapeHTML(action)}"` : '';
            return `<input type="range" class="${this._escapeHTML(webClasses)}" min="${min}" max="${max}" step="${step}" value="${this._escapeHTML(String(curVal))}" ${actionAttr} ${sKeyAttr} style="${this._escapeHTML(sliderStyle)}" />`;
        }

        const panelHtml = PanelWebWidgets.renderPanelTag(rawTag, props, stateMap, inlineStyle, (s) => this._escapeHTML(s));
        if (panelHtml !== null) return panelHtml;

        if (rawTag === 'thorvg' || rawTag === 'nativecanvas' || compTypeProp === '0x61' || compTypeProp === 'thorvg') {
            const svgContent = props.svg || props.src || props.d || '';
            if (svgContent && typeof svgContent === 'string' && svgContent.trim().startsWith('<svg')) {
                let cleanSvg = svgContent.trim();
                if (props.className && String(props.className).includes('w-full')) {
                    cleanSvg = cleanSvg.replace(/width="[^"]*"/, 'width="100%"').replace(/height="[^"]*"/, 'height="100%"');
                } else if (!cleanSvg.includes('width=') && !cleanSvg.includes('width:')) {
                    cleanSvg = cleanSvg.replace('<svg ', '<svg width="100%" height="100%" ');
                }
                const webClasses = String(props.className || '').replace(/\s+/g, ' ').trim();
                const effAction = props.action || props.act || props['data-act'];
                const actionAttr = effAction ? `data-action="${this._escapeHTML(effAction)}" tb-on:click="action:${this._escapeHTML(effAction)}"` : '';
                return `<div class="${this._escapeHTML(webClasses)}" ${actionAttr} style="display:inline-flex;align-items:center;justify-content:center;${this._escapeHTML(inlineStyle)}">${cleanSvg}</div>`;
            } else if (props.d || (svgContent && typeof svgContent === 'string' && !svgContent.startsWith('<svg') && svgContent.length > 5)) {
                const pathD = props.d || svgContent;
                const w = props.width || 24;
                const h = props.height || 24;
                const stroke = props.stroke || 'currentColor';
                const fill = props.fill || 'none';
                const cleanSvg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${pathD}"/></svg>`;
                const webClasses = String(props.className || '').replace(/\s+/g, ' ').trim();
                const effAction = props.action || props.act || props['data-act'];
                const actionAttr = effAction ? `data-action="${this._escapeHTML(effAction)}" tb-on:click="action:${this._escapeHTML(effAction)}"` : '';
                return `<div class="${this._escapeHTML(webClasses)}" ${actionAttr} style="display:inline-flex;align-items:center;justify-content:center;${this._escapeHTML(inlineStyle)}">${cleanSvg}</div>`;
            }
        }

        // Build HTML attributes
        const attrs = [];
        if (props.id) attrs.push(`id="${this._escapeHTML(props.id)}"`);
        if (props.className) {
            const webClasses = String(props.className).replace(/\s+/g, ' ').trim();
            attrs.push(`class="${this._escapeHTML(webClasses)}"`);
        }

        if (props.style) {
            if (typeof props.style === 'string') {
                inlineStyle = inlineStyle ? `${inlineStyle};${props.style}` : props.style;
            } else if (typeof props.style === 'object') {
                const UNITLESS = new Set(['opacity', 'zIndex', 'fontWeight', 'flex', 'flexGrow', 'flexShrink', 'order', 'aspectRatio', 'lineHeight']);
                const objStyle = Object.keys(props.style).map(k => {
                    let val = props.style[k];
                    if (typeof val === 'number' && !UNITLESS.has(k)) {
                        val = val + 'px';
                    }
                    return `${k.replace(/([A-Z])/g, '-$1').toLowerCase()}:${val}`;
                }).join(';');
                inlineStyle = inlineStyle ? `${inlineStyle};${objStyle}` : objStyle;
            }
        }

        // `act` is the official directive attribute (register-plan/12); legacy
        // `action` remains an accepted alias. Both must render identically.
        const effAction = props.action || props.act || props['data-act'];
        const rawTx = props.tx !== undefined ? props.tx : (effAction || props['data-tx']);
        const rawTxBase = (rawTx && typeof rawTx === 'object')
            ? (rawTx._baseReg !== undefined ? rawTx._baseReg : (rawTx._fields ? rawTx.reg : undefined))
            : undefined;
        const txVal = (rawTx && typeof rawTx === 'object' && rawTx.fullName && rawTx._fields === undefined)
            ? rawTx.fullName
            : (rawTxBase !== undefined
                ? String(rawTxBase)
                : ((rawTx && typeof rawTx === 'object' && rawTx.name) ? `${rawTx.parent || 'nav'}::${rawTx.name}` : rawTx));
        const rawTxValue = props.txValue !== undefined ? props.txValue : (props['tx-value'] !== undefined ? props['tx-value'] : (props.val !== undefined ? props.val : (props.value !== undefined ? props.value : null)));
        let txValue = (rawTxValue && typeof rawTxValue === 'object')
            ? (rawTxValue.val !== undefined ? rawTxValue.val : (rawTxValue.fullName || rawTxValue._baseReg || String(rawTxValue)))
            : rawTxValue;
        if (rawTx && typeof rawTx === 'object' && rawTx._fields instanceof Map && typeof txValue === 'string') {
            const matchedTxField = rawTx.getField ? rawTx.getField(txValue) : rawTx._fields.get(txValue);
            if (matchedTxField && matchedTxField.val !== undefined) txValue = matchedTxField.val;
        }
        if ((txValue === null || txValue === undefined) && rawTx && typeof rawTx === 'object' && rawTx.val !== undefined) {
            txValue = rawTx.val;
        }
        if (rawTx && typeof rawTx === 'object' && rawTx.reg !== undefined) {
            attrs.push(`data-route-tx="${rawTx.reg}"`);
        }
        if (txVal !== undefined) {
            let busAction;
            if ((!isNaN(Number(txVal)) || (typeof txVal === 'string' && (txVal.startsWith('0x') || txVal.startsWith('0X')))) && !String(txVal).includes(':')) {
                busAction = (txValue !== null && txValue !== undefined) ? `bus:write:${txVal}:${txValue}` : `bus:${txVal}`;
            } else {
                const loweredTx = lowerAction(String(txVal), { strict: false });
                busAction = loweredTx.lowered ? loweredTx.action : String(txVal);
            }

            let finalAction = busAction;
            if (effAction && String(effAction) !== String(txVal) && String(effAction) !== busAction) {
                const loweredAct = lowerAction(String(effAction), { strict: false });
                const actPart = loweredAct.lowered ? loweredAct.action : String(effAction);
                if (actPart !== busAction) finalAction = `${busAction};${actPart}`;
            }

            attrs.push(`tx="${this._escapeHTML(txVal)}"`);
            attrs.push(`data-tx="${this._escapeHTML(txVal)}"`);
            if (txValue !== null && txValue !== undefined) {
                attrs.push(`data-tx-val="${this._escapeHTML(txValue)}"`);
            }
            attrs.push(`data-action="${this._escapeHTML(finalAction)}"`);
            attrs.push(`tb-on:click="action:${this._escapeHTML(finalAction)}"`);
        }

        if (props['data-web-bridge'] || props.webBridge) {
            attrs.push(`data-web-bridge="${this._escapeHTML(String(props['data-web-bridge'] || props.webBridge))}"`);
        }

        if (Array.isArray(props.mov) && props.mov.length > 0) {
            const movList = props.mov.map(m => {
                if (!m || !m.src || !m.dest) return null;
                const d = m.dest;
                const dKey = (typeof d === 'object') ? (d.fullName || d.name || String(d.reg || '')) : String(d);
                const dReg = (typeof d === 'object' && d.reg !== undefined) ? d.reg : null;
                const dSlot = (typeof d === 'object' && d.slot !== undefined) ? d.slot : 0;
                return { src: String(m.src), key: dKey, reg: dReg, slot: dSlot };
            }).filter(Boolean);
            if (movList.length > 0) {
                attrs.push(`data-mov="${this._escapeHTML(JSON.stringify(movList))}"`);
            }
        }

        const rawRx = props.rx !== undefined ? props.rx : (props.bus !== undefined ? props.bus : (props['data-rx'] || props['data-bus']));
        const isRouteWrapper = (props.page !== undefined || props['data-page'] !== undefined || props.when !== undefined || props.show !== undefined || props.notPage !== undefined || props.hideOn !== undefined);
        const rxVal = (rawRx && typeof rawRx === 'object')
            ? ((rawRx._fields && rawRx._name) ? rawRx._name : (rawRx.fullName || (rawRx._baseReg !== undefined ? String(rawRx._baseReg) : rawRx)))
            : rawRx;
        const rxBase = (rawRx && typeof rawRx === 'object')
            ? (rawRx._baseReg !== undefined ? rawRx._baseReg : (rawRx.reg !== undefined ? rawRx.reg : (rawRx._fields ? rxVal_reg(rawRx) : undefined)))
            : undefined;
        function rxVal_reg(o) { return o && o.reg !== undefined ? o.reg : undefined; }
        if (rxBase !== undefined && isRouteWrapper) {
            attrs.push(`data-route-reg="${rxBase}"`);
        }
        if (rawRx && typeof rawRx === 'object' && rawRx.slot && props.slot === undefined) {
            attrs.push(`slot="${rawRx.slot}"`);
            attrs.push(`data-slot="${rawRx.slot}"`);
        }
        if (props.rightRail !== undefined || props.rightrail !== undefined) {
            const rr = props.rightRail !== undefined ? props.rightRail : props.rightrail;
            const rrEnabled = !(rr === false || rr === 'false' || rr === 0 || rr === '0');
            attrs.push(`data-right-rail="${rrEnabled ? 'true' : 'false'}"`);
        }
        if (rxVal !== undefined) {
            attrs.push(`rx="${this._escapeHTML(rxVal)}"`);
            attrs.push(`data-rx="${this._escapeHTML(rxVal)}"`);
            // Only add data-bus & tb-text if NOT a collection repeater OR page/when route wrapper!
            if (!isRouteWrapper && !props.collection && !props['data-collection'] && !props.repeat && !props['data-repeat']) {
                attrs.push(`data-bus="${this._escapeHTML(rxVal)}"`);
                attrs.push(`tb-text="${this._escapeHTML(rxVal)}"`);
            }
        }

        // 🧭 Universal Route Viewports (matches Native page={}, when={}, show={}, plus nav.home)
        const rawPageProp = props.page !== undefined ? props.page : (props['data-page'] !== undefined ? props['data-page'] : (props.when !== undefined ? props.when : props.show));
        const rawNotPage = props.notPage !== undefined ? props.notPage : (props.hideOn !== undefined ? props.hideOn : props['data-not-page']);
        if (rawNotPage !== undefined && rawPageProp === undefined) {
            const npStr = String(rawNotPage).split(',').map(part => {
                const s = part.trim();
                if (isRouteWrapper && rawRx && typeof rawRx === 'object' && rawRx._fields instanceof Map) {
                    const matched = rawRx.getField ? rawRx.getField(s) : rawRx._fields.get(s);
                    if (matched && matched.val !== undefined) return String(matched.val);
                }
                return s;
            }).join(',');
            const negStr = '!' + npStr;
            attrs.push(`page="${this._escapeHTML(negStr)}"`);
            attrs.push(`data-page="${this._escapeHTML(negStr)}"`);
        }
        if (rawPageProp !== undefined) {
            let pageStr;
            if (rawPageProp && typeof rawPageProp === 'object') {
                pageStr = (isRouteWrapper && rawRx && rawRx._fields instanceof Map && rawPageProp.val !== undefined)
                    ? String(rawPageProp.val)
                    : (rawPageProp.fullName || (rawPageProp.val !== undefined ? String(rawPageProp.val) : String(rawPageProp)));
            } else {
                pageStr = String(rawPageProp);
                if (isRouteWrapper && rawRx && typeof rawRx === 'object' && rawRx._fields instanceof Map) {
                    const matchedPageField = rawRx.getField ? rawRx.getField(pageStr) : rawRx._fields.get(pageStr);
                    if (matchedPageField && matchedPageField.val !== undefined) pageStr = String(matchedPageField.val);
                }
            }
            attrs.push(`page="${this._escapeHTML(pageStr)}"`);
            attrs.push(`data-page="${this._escapeHTML(pageStr)}"`);
        }

        // 🧭 Nested Subpage Viewports (including settings.profile, settings.security)
        if (props.subpage !== undefined || props['data-subpage'] !== undefined) {
            const rawSub = props.subpage !== undefined ? props.subpage : props['data-subpage'];
            const subStr = (rawSub && typeof rawSub === 'object' && rawSub.fullName) ? rawSub.fullName : String(rawSub);
            attrs.push(`subpage="${this._escapeHTML(subStr)}"`);
            attrs.push(`data-subpage="${this._escapeHTML(subStr)}"`);
        }
        
        let extractedStateKey = props.statekey || props.stateKey || null;
        if (!extractedStateKey) {
            const _childStr = typeof children === 'string' ? children
                : (Array.isArray(children) && children.length === 1 && typeof children[0] === 'string') ? children[0]
                : (Array.isArray(children) && children.length === 1 && children[0] && children[0].value) ? children[0].value
                : null;
            if (_childStr && typeof _childStr === 'string' && _childStr.trim().startsWith('[stateKey:') && _childStr.trim().endsWith(']')) {
                const trimmed = _childStr.trim();
                extractedStateKey = trimmed.substring(10, trimmed.length - 1);
            }
        }
        if (extractedStateKey) {
            attrs.push(`data-state-key="${this._escapeHTML(extractedStateKey)}"`);
            attrs.push(`tb-text="${this._escapeHTML(extractedStateKey)}"`);
        }
        if (props.src) {
            let cleanSrc = String(props.src);
            if (cleanSrc.startsWith('[stateKey:') && cleanSrc.endsWith(']')) {
                const key = cleanSrc.substring(10, cleanSrc.length - 1);
                cleanSrc = (stateMap && stateMap[key] !== undefined && stateMap[key]) ? stateMap[key] : (htmlTag === 'video' ? '/assets/videos/12205.mp4' : '');
                attrs.push(`data-state-img="${this._escapeHTML(key)}"`);
            } else if (cleanSrc === 'sys_picked_video_url' || (stateMap && stateMap[cleanSrc] !== undefined)) {
                if (stateMap && stateMap[cleanSrc] !== undefined) {
                    cleanSrc = stateMap[cleanSrc];
                }
            }
            if (cleanSrc.startsWith('disk://assets/')) cleanSrc = '/assets/' + cleanSrc.substring(14);
            else if (cleanSrc.startsWith('disk://')) cleanSrc = '/' + cleanSrc.substring(7);
            else if (cleanSrc.startsWith('../assets/')) cleanSrc = '/assets/' + cleanSrc.substring(10);
            else if (cleanSrc.startsWith('./assets/')) cleanSrc = '/assets/' + cleanSrc.substring(9);
            else if (cleanSrc.startsWith('assets/')) cleanSrc = '/assets/' + cleanSrc.substring(7);
          else if (cleanSrc && !cleanSrc.startsWith('http') && !cleanSrc.startsWith('/') && !cleanSrc.startsWith('data:') && !cleanSrc.startsWith('disk://') && /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(cleanSrc)) cleanSrc = '/assets/' + cleanSrc;
            attrs.push(`src="${this._escapeHTML(cleanSrc)}"`);
        }
        if (htmlTag === 'video') {
            attrs.push('autoplay');
            attrs.push('muted');
            attrs.push('loop');
            attrs.push('playsinline');
            attrs.push('webkit-playsinline');
            attrs.push('controls');
        } else if (htmlTag === 'iframe') {
            attrs.push('allow="autoplay; fullscreen"');
            attrs.push('frameborder="0"');
        } else if (htmlTag === 'script' && props.type) {
            attrs.push(`type="${this._escapeHTML(String(props.type))}"`);
        }
        if (props.alt) attrs.push(`alt="${this._escapeHTML(props.alt)}"`);
        if (props.placeholder) attrs.push(`placeholder="${this._escapeHTML(props.placeholder)}"`);
        if (props.href) attrs.push(`href="${this._escapeHTML(props.href)}"`);
        const rawAct = props.act !== undefined ? props.act : props['data-act'];
        const cardAct = (typeof rawAct === 'string') ? rawAct.trim().toLowerCase() : '';
        const effectiveTarget = rawTarget || (['flip', 'editable', 'save', 'update', 'delete', 'mirror', 'add'].includes(cardAct) ? cardAct : '');
        if (effectiveTarget) {
            attrs.push(`data-target="${this._escapeHTML(effectiveTarget)}"`);
            attrs.push(`target="${this._escapeHTML(effectiveTarget)}"`);
        }
        if (cardAct && !attrs.some(a => a.startsWith('data-action='))) {
            const loweredCardAct = lowerAction(cardAct, { strict: false });
            if (loweredCardAct.lowered) {
                attrs.push(`data-action="${this._escapeHTML(loweredCardAct.action)}"`);
            }
        }
        if (props.slot !== undefined) {
            attrs.push(`slot="${this._escapeHTML(props.slot)}"`);
            attrs.push(`data-slot="${this._escapeHTML(props.slot)}"`);
        }
        if (props.collection !== undefined) {
            attrs.push(`collection="${this._escapeHTML(props.collection)}"`);
            attrs.push(`data-collection="${this._escapeHTML(props.collection)}"`);
            const rawSeed = props.data !== undefined ? props.data : props.rows;
            const seedArr = Array.isArray(rawSeed) ? rawSeed : (rawSeed && rawSeed._isRegList && Array.isArray(rawSeed.items) ? rawSeed.items : null);
            if (seedArr && seedArr.length > 0) {
                try { attrs.push(`data-seed="${this._escapeHTML(JSON.stringify(seedArr))}"`); } catch (_) {}
            }
        }
        if (props.entity !== undefined) {
            attrs.push(`entity="${this._escapeHTML(props.entity)}"`);
            attrs.push(`data-entity="${this._escapeHTML(props.entity)}"`);
        }
        const rawCan = props.can !== undefined ? props.can : props['data-can'];
        if (rawCan !== undefined) attrs.push(`data-can="${this._escapeHTML(rawCan)}"`);
        const rawRoles = props.roles !== undefined ? props.roles : props['data-roles'];
        if (rawRoles !== undefined) attrs.push(`data-roles="${this._escapeHTML(rawRoles)}"`);

        // Pass-through SVG & Custom HTML attributes
        const reservedProps = ['id', 'className', 'class', 'action', 'act', 'data-act', 'stateKey', 'statekey', 'src', 'alt', 'placeholder', 'href', 'style', 'children', 'target', 'platform', 'type', 'value', 'inputType', 'autoPlay', 'autoplay', 'loop', 'muted', 'playsInline', 'playsinline', 'webkit-playsinline', 'controls', 'rx', 'tx', 'val', 'txValue', 'tx-value', 'page', 'data-page', 'notPage', 'hideOn', 'data-not-page', 'fetch', 'when', 'show', 'subpage', 'data-subpage', 'can', 'data-can', 'roles', 'data-roles', 'entity'];
        Object.keys(props).forEach(key => {
            if (!reservedProps.includes(key) && typeof props[key] !== 'object' && typeof props[key] !== 'function') {
                const attrName = key === 'viewBox' ? 'viewBox' : (key.toLowerCase().startsWith('on') ? key.toLowerCase() : key.replace(/([A-Z])/g, '-$1').toLowerCase());
                attrs.push(`${attrName}="${this._escapeHTML(String(props[key]))}"`);
            }
        });

        if (htmlTag === 'input') {
            const inputType = props.type || 'text';
            attrs.push(`type="${this._escapeHTML(inputType)}"`);
            if (extractedStateKey) {
                attrs.push(`name="${this._escapeHTML(extractedStateKey)}"`);
                attrs.push(`tb-bind="${this._escapeHTML(extractedStateKey)}"`);
            }
            const initVal = extractedStateKey && stateMap[extractedStateKey] !== undefined
                ? stateMap[extractedStateKey] : (props.value || props.defaultValue || '');
            if (initVal) attrs.push(`value="${this._escapeHTML(String(initVal))}"`);
            const inputStyle = `pointer-events:auto;cursor:text;${inlineStyle}`;
            attrs.push(`style="${this._escapeHTML(inputStyle)}"`);
        } else if (inlineStyle) {
            attrs.push(`style="${this._escapeHTML(inlineStyle)}"`);
        }

        const attrString = attrs.length > 0 ? ' ' + attrs.join(' ') : '';

        if (['img', 'input', 'br', 'hr', 'meta', 'link'].includes(htmlTag)) {
            return `<${htmlTag}${attrString} />`;
        }

        let innerHTML = '';
        if (props.dangerouslySetInnerHTML && typeof props.dangerouslySetInnerHTML.__html === 'string') {
            innerHTML = props.dangerouslySetInnerHTML.__html;
        } else if (typeof children === 'string' || typeof children === 'number') {
            innerHTML = this._parseStateKeyString(String(children), stateMap);
        } else if (Array.isArray(children)) {
            innerHTML = children.map(c => this.vnodeToHTML(c, stateMap)).join('');
        } else if (children) {
            innerHTML = this.vnodeToHTML(children, stateMap);
        }

        if (props.icon) {
            const iconName = String(props.icon);
            if (iconName) {
                const normalized = iconName.replace(/^fa-/, '').toLowerCase().trim();
                const iconAliasMap = {
                    'check': 'check', 'rotate': 'rotate-right', 'refresh': 'rotate-right',
                    'reset': 'rotate-left', 'send': 'paper-plane', 'search': 'magnifying-glass',
                    'home': 'house', 'settings': 'gear', 'close': 'xmark', 'cancel': 'xmark',
                    'delete': 'trash', 'edit': 'pen', 'add': 'plus', 'plus': 'plus',
                    'minus': 'minus', 'info': 'circle-info', 'warning': 'triangle-exclamation',
                    'error': 'circle-xmark', 'success': 'circle-check', 'user': 'user',
                    'login': 'right-to-bracket', 'logout': 'right-from-bracket',
                    'arrow-right': 'arrow-right', 'arrow-left': 'arrow-left',
                    'arrow-up': 'arrow-up', 'arrow-down': 'arrow-down',
                    'menu': 'bars', 'list': 'list', 'filter': 'filter',
                    'star': 'star', 'heart': 'heart', 'bell': 'bell',
                    'lock': 'lock', 'unlock': 'lock-open', 'eye': 'eye', 'eye-off': 'eye-slash',
                    'download': 'download', 'upload': 'upload', 'link': 'link',
                    'copy': 'copy', 'save': 'floppy-disk', 'print': 'print',
                    'share': 'share-nodes', 'mail': 'envelope', 'phone': 'phone',
                    'location': 'location-dot', 'map': 'map', 'calendar': 'calendar',
                    'clock': 'clock', 'camera': 'camera', 'image': 'image',
                };
                const faName = iconAliasMap[normalized] || normalized;
                const iconGap = innerHTML ? ' ' : '';
                innerHTML = `<i class="fa-solid fa-${faName}" style="margin-right:${innerHTML ? '6px' : '0'};"></i>${iconGap}${innerHTML}`;
            }
        }

        return `<${htmlTag}${attrString}>${innerHTML}</${htmlTag}>`;
    }

    static renderToWebHTML(pageVNode, seoConfig = {}, initialState = {}, localCdnPaths = {}) {
        const engine = new DolphinWebEngine();
        return engine.renderToWebHTML(pageVNode, seoConfig, initialState, localCdnPaths);
    }

    /**
     * Generates a complete SEO-Ready HTML5 Document with Head Meta Tags & Interactive NanoStore Scripts
     */
    renderToWebHTML(pageVNode, seoConfig = {}, initialState = {}, localCdnPaths = {}) {
        const title = seoConfig.title || 'Dolphin Native Web Application';
        const description = seoConfig.description || 'Built with Dolphin Native Universal Architecture';
        const keywords = seoConfig.keywords || 'dolphin-native, web, mobile, seo, nanostore';
        const author = seoConfig.author || 'Dolphin Native Team';
        const ogImage = seoConfig.ogImage || '';
        const canonicalUrl = seoConfig.canonicalUrl || '';

        // 🐬 DYNAMICALLY LOAD DANPHE-UI 256 FONTS & 256 GPU ANIMATIONS
        let danpheFontLinks = '';
        let danpheAnimCss = '';
        let danpheFontCss = '';
        try {
            let danpheUI = null;
            try {
                danpheUI = require('danphe-ui');
            } catch (e) {
                try {
                    danpheUI = require(path.join(process.cwd(), 'node_modules', 'danphe-ui'));
                } catch (e2) {
                    danpheUI = null;
                }
            }
            if (danpheUI) {
                if (typeof danpheUI.getGoogleFontsLinkTags === 'function') {
                    danpheFontLinks = danpheUI.getGoogleFontsLinkTags();
                }
                if (typeof danpheUI.generateAnimationCSS === 'function') {
                    danpheAnimCss = danpheUI.generateAnimationCSS();
                }
                if (typeof danpheUI.generateFontCSS === 'function') {
                    danpheFontCss = danpheUI.generateFontCSS();
                }
            }
        } catch (e) {
            // ignore
        }

        const mergedInitialState = { ...WebStateEngine.getDefaultState(), ...initialState };
        const bodyHTML = this.vnodeToHTML(pageVNode, mergedInitialState);
        const screensList = Array.isArray(seoConfig.screens) && seoConfig.screens.length
            ? seoConfig.screens.map(s => String(s).trim().toLowerCase()).filter(Boolean)
            : ['home', 'telemetry', 'controls', 'settings', 'icons', 'about', 'contact'];
        const clientScreenMap = {};
        screensList.forEach((s, idx) => { clientScreenMap[s] = String(idx); });
        const defaultScreen = screensList.includes('home') ? 'home' : (screensList[0] || 'home');
        const actionEndpoint = seoConfig.actionEndpoint !== undefined ? seoConfig.actionEndpoint : '/action';
        const sseEndpoint = seoConfig.sseEndpoint !== undefined ? seoConfig.sseEndpoint : '/sse';
        // SSR the real theme on <body> (the template used a hardcoded bg-everest, so every
        // app flashed the Everest photo until the client script corrected it).
        const ssrTheme = String(mergedInitialState['theme::current'] || mergedInitialState.theme || 'danphe')
            .toLowerCase().replace(/^bg-/, '');
        const ssrBodyClass = 'bg-' + ssrTheme + (ssrTheme === 'light' ? ' theme-light' : '');
        // Cache-busting stamp for the app stylesheet. The dev server rebuilds the CSS layer on
        // start, so the served file's mtime changes exactly when the stylesheet changes. Without
        // it, browsers that cached /dolphincss.css under the old max-age policy keep a stale sheet.
        let cssVersion = '1';
        try {
            const cssPath = process.env.DANPHE_DOLPHIN_CSS_PATH;
            if (cssPath && fs.existsSync(cssPath)) cssVersion = String(Math.round(fs.statSync(cssPath).mtimeMs));
        } catch (e) {}

        return `<!DOCTYPE html>
<html lang="en" data-theme-mode="dark" data-theme="dolphin">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${this._escapeHTML(title)}</title>
    <meta name="description" content="${this._escapeHTML(description)}">
    <meta name="keywords" content="${this._escapeHTML(keywords)}">
    <meta name="author" content="${this._escapeHTML(author)}">
    
    <!-- OpenGraph SEO Tags -->
    <meta property="og:title" content="${this._escapeHTML(title)}">
    <meta property="og:description" content="${this._escapeHTML(description)}">
    <meta property="og:type" content="website">
    ${ogImage ? `<meta property="og:image" content="${this._escapeHTML(ogImage)}">` : ''}
    ${canonicalUrl ? `<link rel="canonical" href="${this._escapeHTML(canonicalUrl)}">` : ''}

    <!-- 🐬 DolphinCSS Native UI Engine (Offline-First)
         The /assets/cdn/dolphin-css.css link was a byte-for-byte duplicate of /dolphincss.css
         (DevServer maps both paths to node_modules/dolphincss) — removed, so the base sheet
         is downloaded once instead of twice.
         Font Awesome is not loaded globally any more: built-in icon tags render inline SVG and
         the stylesheet is injected on demand only when an unknown icon falls back to fa-solid. -->
    <link rel="stylesheet" href="/dolphincss.css?v=${cssVersion}" />
    <style>
        ${WebCSS.getBaseStyles()}
        .titan-flipcard, flip-card { display: block; width: 100%; position: relative; perspective: 1200px; }
    .titan-selected { position: relative !important; outline: 2px solid #38bdf8 !important; outline-offset: -2px; box-shadow: 0 0 0 3px rgba(56,189,248,0.22) !important; }
    .titan-selected::after { content: "✓"; position: absolute; bottom: 8px; right: 8px; width: 24px; height: 24px; border-radius: 9999px; background: #0ea5e9; color: #ffffff; border: 2px solid #ffffff; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800; line-height: 1; z-index: 40; pointer-events: none; box-shadow: 0 2px 6px rgba(0,0,0,0.35); }
        .titan-flipcard-inner { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform .55s cubic-bezier(.4,0,.2,1); }
        .titan-flipcard.flipped .titan-flipcard-inner { transform: rotateY(180deg); }
        .titan-flipcard .flip-face-front { position: relative; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
        .titan-flipcard .flip-face-back { position: absolute; inset: 0; overflow: auto; transform: rotateY(180deg); backface-visibility: hidden; -webkit-backface-visibility: hidden; }
        /* Legacy display-toggle cards (class-only markup without 3D inner wrapper) */
        .titan-flipcard:not(.flip3d) > [data-target*="editable"],
        .titan-flipcard:not(.flip3d) > [target*="editable"],
        flip-card:not(.flip3d) > [data-target*="editable"],
        flip-card:not(.flip3d) > [target*="editable"] { display: none !important; }
        .titan-flipcard:not(.flip3d) > [data-target*="mirror"],
        .titan-flipcard:not(.flip3d) > [target*="mirror"],
        flip-card:not(.flip3d) > [data-target*="mirror"],
        flip-card:not(.flip3d) > [target*="mirror"] { display: flex !important; }
        .titan-flipcard:not(.flip3d).flipped > [data-target*="mirror"],
        .titan-flipcard:not(.flip3d).flipped > [target*="mirror"],
        flip-card:not(.flip3d).flipped > [data-target*="mirror"],
        flip-card:not(.flip3d).flipped > [target*="mirror"] { display: none !important; }
        .titan-flipcard:not(.flip3d).flipped > [data-target*="editable"],
        .titan-flipcard:not(.flip3d).flipped > [target*="editable"],
        flip-card:not(.flip3d).flipped > [data-target*="editable"],
        flip-card:not(.flip3d).flipped > [target*="editable"] { display: flex !important; }
        .titan-flipcard:not(.flip3d).flipped > :first-child:not([target*="editable"]):not([data-target*="editable"]),
        flip-card:not(.flip3d).flipped > :first-child:not([target*="editable"]):not([data-target*="editable"]) { display: none !important; }
        /* 🖥️ Fixed Right-Center Vertical Icon Action Rail (PC / Wide Web, supports 10-20+ icons) */
        .titan-right-rail {
            position: fixed !important; right: 14px !important; top: 50% !important; left: auto !important; bottom: auto !important;
            margin: 0 !important; z-index: 9999 !important;
            width: 58px !important; max-height: 75vh !important; overflow-y: auto; overflow-x: hidden;
            display: flex !important; flex-direction: column !important; align-items: center !important; gap: 8px; padding: 10px 6px;
            background: rgba(15, 23, 42, 0.90); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
            border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 16px;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
            transform: translate3d(120%, -50%, 0); opacity: 0; pointer-events: none;
            transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease;
        }
        .titan-right-rail.flipped { transform: translate3d(0, -50%, 0) !important; opacity: 1 !important; pointer-events: auto !important; }
        .titan-right-rail button {
            width: 44px; min-height: 44px; padding: 0; border-radius: 12px;
            display: flex; align-items: center; justify-content: center; font-size: 16px;
        }
        .titan-right-rail .rail-count { font-size: 11px; font-weight: 700; color: #38bdf8; text-align: center; line-height: 1.1; }
        /* Fixed Native Right Rail (drawer.right / 0x0560 / page=1) mapped identically on Web (slide-out, closed by default) */
        .titan-native-right-rail {
            position: fixed !important; right: 0 !important; top: 0 !important; bottom: 0 !important; left: auto !important;
            height: 100vh !important; max-height: 100vh !important; margin: 0 !important; z-index: 950 !important;
            display: flex !important; flex-direction: column !important; overflow-y: auto !important; overflow-x: hidden !important;
            background: rgba(15, 23, 42, 0.94) !important; backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
            border-left: 1px solid #334155 !important; border-top: 1px solid #334155 !important; border-bottom: 1px solid #334155 !important;
            border-radius: 18px 0 0 18px !important;
            box-shadow: -8px 0 28px rgba(0, 0, 0, 0.45);
            transform: translateX(100%) !important;
            transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .titan-native-right-rail.open {
            transform: translateX(0) !important;
        }
        .titan-native-rail-handle {
            position: fixed; right: 0; top: 50%; transform: translateY(-50%); z-index: 951;
            width: 22px; height: 64px; padding: 0; margin: 0;
            display: flex; align-items: center; justify-content: center;
            background: rgba(15, 23, 42, 0.92); color: #e2e8f0;
            border: 1px solid #334155; border-right: none; border-radius: 12px 0 0 12px;
            font-size: 16px; font-weight: 700; cursor: pointer;
            box-shadow: -4px 0 14px rgba(0, 0, 0, 0.35);
            transition: right 0.24s cubic-bezier(0.16, 1, 0.3, 1), background 0.15s ease;
        }
        .titan-native-rail-handle:hover { background: rgba(30, 41, 59, 0.98); }
        .titan-native-rail-handle.open { right: 96px; }
        @media (min-width: 768px) {
            appbar.titan-flipcard.flipped {
                position: fixed; right: 14px; top: 50%; left: auto; width: 58px; max-height: 75vh;
                overflow-y: auto; flex-direction: column; transform: translateY(-50%); z-index: 60;
                border-radius: 16px; padding: 10px 6px;
            }
        }
    </style>

    <!-- 🐬 DANPHE-UI 256 FONTS SUITE & 256 120FPS GPU ANIMATIONS -->
    ${danpheFontLinks}
    <style id="danphe-ui-animations">
        ${danpheAnimCss}
    </style>
    <style id="danphe-ui-fonts">
        ${danpheFontCss}
    </style>

    <!-- 🐬 TITAN-DOM High-Performance Zero-VDOM Engine -->
    <script>
    ${titanDomBundle}
    </script>
    ${seoConfig.extraHead || ''}
</head>
<body class="${ssrBodyClass}">
    <div id="root">${bodyHTML}</div>

    ${WebNavigation.getDrawerHTML(Array.isArray(seoConfig.screens) ? seoConfig.screens : null)}
    ${WebNavigation.getBottomDrawerHTML()}

    <!-- Pure Web-Native In-Browser State Engine & Action Router -->
    <script>
      (function() {
        var state = ${JSON.stringify(mergedInitialState)};
        var initialState = JSON.parse(JSON.stringify(state));
        window.__danpheWebState = state;
        var tempTimers = {};
        var stateListeners = [];
        var _rxNodeMap = null;
        function buildRxIndex() {
          var map = Object.create(null);
          function addKey(k, el) {
            if (!k) return;
            var lk = String(k).toLowerCase();
            if (!map[lk]) map[lk] = [];
            if (map[lk].indexOf(el) === -1) map[lk].push(el);
          }
          document.querySelectorAll('[data-state-key], [data-bus], [data-rx], [rx], [data-panel-op][data-rx]').forEach(function(el) {
            if (el.hasAttribute('collection') || el.hasAttribute('data-collection') || el.hasAttribute('data-route-reg')) return;
            addKey(el.getAttribute('data-state-key'), el);
            addKey(el.getAttribute('data-bus'), el);
            addKey(el.getAttribute('data-rx') || el.getAttribute('rx'), el);
          });
          _rxNodeMap = map;
        }
        window.__danpheInvalidateSlotIndex = function() { _rxNodeMap = null; };
        function applyScalarToEl(el, val) {
          if (val === undefined || val === null || typeof val === 'object') return;
          if (el.hasAttribute('data-panel-op')) {
            if (window.__danpheUpdatePanelWidget) {
              var prx = el.getAttribute('data-rx');
              var pslot = el.getAttribute('data-slot');
              window.__danpheUpdatePanelWidget(prx, val, pslot && pslot !== '0' ? pslot : undefined);
            }
            return;
          }
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
            if (document.activeElement !== el) el.value = String(val);
          } else {
            el.textContent = String(val);
          }
        }
        function notifyStateListeners(changedKey, changedVal) {
          stateListeners.forEach(function(l) { try { l(changedKey, changedVal); } catch (e) {} });
        }
        window.__danpheUpdateDOM = updateDOM;
        window.__danpheOnStateChange = function(fn) {
          if (typeof fn !== 'function') return function(){};
          stateListeners.push(fn);
          return function() {
            var idx = stateListeners.indexOf(fn);
            if (idx >= 0) stateListeners.splice(idx, 1);
          };
        };
        window.__danpheWriteSlot = function(regKey, val, slotId) {
          var sKey = (slotId !== undefined && slotId !== null && slotId !== '') ? (String(regKey) + ':' + String(slotId)) : String(regKey);
          state[sKey] = val;
          if (slotId === undefined || slotId === null || slotId === '') state['bus:' + regKey] = val;
          if (!_rxNodeMap) buildRxIndex();
          var lk = sKey.toLowerCase();
          var hits = _rxNodeMap[lk] || _rxNodeMap[String(regKey).toLowerCase()];
          if (hits && hits.length && typeof val !== 'object' && lk !== 'nav' && lk !== 'route' && lk.indexOf('tab') === -1 && lk.indexOf('auth') === -1) {
            hits.forEach(function(el) { if (document.contains(el)) applyScalarToEl(el, val); });
            notifyStateListeners(sKey, val);
            return;
          }
          notifyStateListeners(sKey, val);
          updateDOM();
        };
        window.__danpheSetAuthCapabilities = function(info) {
          var d = info || {};
          if (d.role !== undefined) {
            state['auth::role'] = String(d.role).toLowerCase();
            state['auth.role'] = String(d.role).toUpperCase();
            state['5'] = state['auth::role'];
          }
          var capsVal = d.caps !== undefined ? d.caps : d.modules;
          if (capsVal !== undefined) {
            var capArr = Array.isArray(capsVal) ? capsVal : String(capsVal).split(',').map(function(s){ return s.trim(); }).filter(Boolean);
            state['auth::caps'] = capArr;
            state['6'] = capArr.join(',');
          }
          if (d.tenant !== undefined || d.schoolId !== undefined || d.schoolCode !== undefined) {
            var tid = String(d.tenant !== undefined ? d.tenant : (d.schoolId !== undefined ? d.schoolId : d.schoolCode));
            state['auth::tenant'] = tid;
            state['auth.schoolId'] = tid;
            state['7'] = tid;
          }
          notifyStateListeners('auth', d);
          updateDOM();
        };
        var defaultScreen = ${JSON.stringify(defaultScreen)};
        var screenMap = ${JSON.stringify(clientScreenMap)};
        var actionEndpoint = ${JSON.stringify(actionEndpoint)};
        var sseEndpoint = ${JSON.stringify(sseEndpoint)};
        var basePrefix = '';
        try {
          var _bpMatch = (typeof window !== 'undefined' && window.location && window.location.pathname) ? window.location.pathname.match(/^(\\/t\\/[^\\/]+)/i) : null;
          if (_bpMatch) basePrefix = _bpMatch[1];
        } catch (e) {}
        var authToken = '';
        try {
          authToken = new URLSearchParams(window.location.search).get('token') || '';
          if (authToken && window.sessionStorage) window.sessionStorage.setItem('danphe_token', authToken);
          else if (!authToken && window.sessionStorage) authToken = window.sessionStorage.getItem('danphe_token') || '';
        } catch (e) {}

        function postAction(act, val, vals) {
          if (!actionEndpoint) return Promise.resolve(null);
          var hdrs = { 'Content-Type': 'application/json' };
          if (authToken) hdrs['x-danphe-token'] = authToken;
          var bearer = window.danpheAuthToken || '';
          try { if (!bearer && window.localStorage) bearer = window.localStorage.getItem('danphe_auth_token') || ''; } catch (e) {}
          if (bearer) hdrs['Authorization'] = 'Bearer ' + bearer;
          var body = { action: act, value: (val !== undefined && val !== null) ? String(val) : '' };
          if (vals && typeof vals === 'object') body.values = vals;
          if (window.__danpheBridgeBase) {
            fetch(window.__danpheBridgeBase + '/action', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            }).catch(function() {});
          }
          try {
            return fetch(actionEndpoint, {
              method: 'POST',
              credentials: 'same-origin',
              headers: hdrs,
              body: JSON.stringify(body)
            }).then(function(res) {
              if (res && (res.status === 401 || res.status === 403 || res.status === 429)) {
                return res.json().catch(function() { return {}; }).then(function(data) {
                  var errMsg = (data && data.error) ? String(data.error) : ('HTTP ' + res.status);
                  state.alert_msg = 'Security gate (' + res.status + '): ' + errMsg;
                  if (res.status === 401) state['auth::status'] = 'कृपया पहिले login गर्नुहोस् (' + errMsg + ')।';
                  updateDOM();
                  return res;
                });
              }
              return res;
            }).catch(function() {});
          } catch (e) {}
        }

        function collectInputValues(triggerEl) {
          var out = {};
          if (!triggerEl || typeof document === 'undefined') return out;
          var scope = triggerEl.closest('form, [page], [data-page], main') || document;
          scope.querySelectorAll('input, textarea, select').forEach(function(inp) {
            if (!inp || inp.disabled) return;
            var t = (inp.type || '').toLowerCase();
            if (t === 'button' || t === 'submit' || t === 'reset') return;
            if (t === 'radio' && !inp.checked) return;
            var v = (t === 'checkbox') ? inp.checked : inp.value;
            var k1 = inp.getAttribute('name');
            var k2 = inp.getAttribute('data-state-key');
            var k3 = inp.getAttribute('rx') || inp.getAttribute('data-rx');
            if (k1) out[k1] = v;
            if (k2) out[k2] = v;
            if (k3) out[k3] = v;
          });
          return out;
        }

        // 🧭 Universal HTML5 History & URL Path Synchronizer (Generic for any URL)
        if (typeof window !== 'undefined' && window.location) {
          var syncFromUrl = function() {
            var rawPath = (window.location.pathname || '').toLowerCase();
            if (basePrefix && rawPath.indexOf(basePrefix.toLowerCase()) === 0) {
              rawPath = rawPath.substring(basePrefix.length);
            }
            while (rawPath.indexOf('/') === 0) rawPath = rawPath.substring(1);
            while (rawPath.lastIndexOf('/') === rawPath.length - 1 && rawPath.length > 0) rawPath = rawPath.substring(0, rawPath.length - 1);
            if (rawPath) {
              var segments = rawPath.split('/').filter(Boolean);
              if (segments[0]) {
                var seg0 = screenMap[segments[0]] !== undefined ? segments[0] : defaultScreen;
                state['nav'] = seg0;
                state['nav::current'] = seg0;
                if (screenMap[seg0] !== undefined) {
                  state['10'] = screenMap[seg0];
                  state['bus:10'] = screenMap[seg0];
                }
              }
              if (segments[1]) {
                state[segments[0]] = segments[1];
                state[segments[0] + '::current'] = segments[1];
              }
            } else {
              state['nav'] = defaultScreen;
              state['nav::current'] = defaultScreen;
              if (screenMap[defaultScreen] !== undefined) {
                state['10'] = screenMap[defaultScreen];
                state['bus:10'] = screenMap[defaultScreen];
              }
            }
            if (window.location.search) {
              try {
                var qParams = new URLSearchParams(window.location.search);
                if (qParams.get('theme')) {
                  var qTheme = qParams.get('theme').toLowerCase();
                  state['theme'] = qTheme;
                  state['theme::current'] = qTheme;
                }
              } catch (e) {}
            }
            updateDOM();
          };
          syncFromUrl();
          window.addEventListener('popstate', syncFromUrl);
        }

        // 🌟 Seed Titan Register Store with Initial State
        if (window.Titan && window.Titan.store) {
          for (var k in state) {
            window.Titan.write(k, state[k]);
          }
          window.Titan.store.on(-1, function(val, reg) {
            state[reg] = val;
          });
        }

        ${WebNavigation.getClientScript()}
        ${WebMultimedia.getClientScript()}
        ${WebResilienceRuntime.getClientScript()}

                // ⚡ TITAN-BUS MICRO ENGINE CLIENT (window.TitanBus & window.TitanBusClient)
        // Provides 0ms in-memory reactivity and immediate 6-byte SISO packet bridge to DevServer
        window.TitanBus = {
          registers: new Int16Array(65536),
          write: function(reg, val) {
            var r = Number(reg) & 0xFFFF;
            var v = Number(val);
            if (isNaN(r) || isNaN(v)) return;
            this.registers[r] = v;
            state[r] = v;
            state['bus:' + r] = v;
            state['0x' + r.toString(16).toLowerCase()] = v;
            state['bus:0x' + r.toString(16).toLowerCase()] = v;
            updateDOM();
            if (actionEndpoint) {
              try {
                if (window.__danpheBridgeBase) {
            fetch(window.__danpheBridgeBase + '/action', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            }).catch(function() {});
          }
          fetch(actionEndpoint, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ action: 'bus:write:' + r + ':' + v, value: v })
                }).catch(function() {});
              } catch (e) {}
            }
          },
          read: function(reg) {
            var r = Number(reg) & 0xFFFF;
            return this.registers[r];
          }
        };
        window.TitanBusClient = window.TitanBus;

        if (!window.Titan) {
          window.Titan = {
            read: function(reg, def) {
              var val = window.TitanBus.read(reg);
              return val !== undefined && val !== 0 ? val : (def !== undefined ? def : state[reg]);
            },
            write: function(reg, val) {
              window.TitanBus.write(reg, val);
            },
            call: {
              dial: function(peerId, mode) {
                window.TitanBus.write(100, 2);
                try {
                  fetch('/action', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'calldial', peerId: peerId, mode: mode || 'p2p_mesh' })
                  }).catch(function() {});
                } catch(e) {}
              },
              accept: function() {
                window.TitanBus.write(100, 1);
                try {
                  fetch('/action', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'callanswer' })
                  }).catch(function() {});
                } catch(e) {}
              },
              hangup: function() {
                window.TitanBus.write(100, 0);
                try {
                  fetch('/action', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'callhangup' })
                  }).catch(function() {});
                } catch(e) {}
              }
            },
            stream: {
              startBroadcast: function() { window.TitanBus.write(0x3071, 1); },
              stopBroadcast: function() { window.TitanBus.write(0x3071, 0); },
              setAudioVu: function(lvl) { window.TitanBus.write(0x3034, lvl); }
            },
            hoster: {
              openTunnel: function() { window.TitanBus.write(0x3072, 1); },
              closeTunnel: function() { window.TitanBus.write(0x3072, 0); },
              getShareUrl: function() { return window.location.protocol + '//' + window.location.hostname + ':9090/live'; }
            },
            disk: {
              saveFile: function() { window.TitanBus.write(0x3062, 1); },
              fetchRemoteFile: function() { window.TitanBus.write(0x3063, 1); },
              sync: function() { window.TitanBus.write(0x3075, 1); }
            }
          };
        }

        // 🌟 Expose Universal Reactive Hooks & NanoStore to Browser Window
        window.DolphinWebStore = {
          state: state,
          get: function(key) {
            if (window.Titan && window.Titan.store) {
              return window.Titan.read(key, state[key]);
            }
            return state[key];
          },
          set: function(key, val) {
            state[key] = val;
            if (window.Titan && window.Titan.store) {
              window.Titan.write(key, val);
            }
            updateDOM();
            stateListeners.forEach(function(l) { try { l(key, val); } catch (e) {} });
          },
          updateState: function(key, val) { this.set(key, val); },
          subscribe: function(fn) {
            stateListeners.push(fn);
            return function() {
              var idx = stateListeners.indexOf(fn);
              if (idx >= 0) stateListeners.splice(idx, 1);
            };
          }
        };

        // 🌟 Universal useTitan Hook (Works identically on Web, Android, and LVGL!)
        window.useTitan = function(keyOrReg, initial) {
          var reg = !isNaN(Number(keyOrReg)) ? Number(keyOrReg) : String(keyOrReg);
          if (initial !== undefined && window.Titan && window.Titan.read(reg, null) === null) {
            window.Titan.write(reg, initial);
          }
          var val = window.Titan ? window.Titan.read(reg, initial !== undefined ? initial : 0) : state[reg];
          var setVal = function(newVal) {
            var current = window.Titan ? window.Titan.read(reg) : state[reg];
            var next = typeof newVal === 'function' ? newVal(current) : newVal;
            if (window.Titan) window.Titan.write(reg, next);
            else window.DolphinWebStore.set(reg, next);
          };
          return [val, setVal];
        };

        window.useState = function(initial) {
          var hookKey = '_hook_' + Math.random().toString(36).substring(2, 9);
          if (state[hookKey] === undefined) {
            state[hookKey] = typeof initial === 'function' ? initial() : initial;
          }
          var setState = function(newVal) {
            state[hookKey] = typeof newVal === 'function' ? newVal(state[hookKey]) : newVal;
            updateDOM();
          };
          return [state[hookKey], setState];
        };

        window.useEffect = function(callback, deps) {
          setTimeout(function() {
            try { callback(); } catch (e) {}
          }, 0);
        };

        window.useRef = function(initial) {
          return { current: initial };
        };

        window.useNanoState = function(key, initial) {
          if (state[key] === undefined && initial !== undefined) {
            state[key] = initial;
          }
          var setNanoState = function(newVal) {
            state[key] = typeof newVal === 'function' ? newVal(state[key]) : newVal;
            updateDOM();
            stateListeners.forEach(function(l) { try { l(key, state[key]); } catch (e) {} });
          };
          return [state[key] !== undefined ? state[key] : initial, setNanoState];
        };

        function updateDOM() {
          // 0. Value-Bound Icons (battery/wifi level auto-swap from numeric register)
          document.querySelectorAll('[data-icon-family]').forEach(function(el) {
            var fam = el.getAttribute('data-icon-family');
            var key = el.getAttribute('data-icon-key');
            if (!fam || !key) return;
            var v = state[key] !== undefined ? state[key] : state['bus:' + key];
            var n = Number(v);
            if (v === undefined || v === null || isNaN(n)) return;
            var bucket = null;
            if (fam === 'battery') bucket = n >= 100 ? 'battery_100' : n >= 75 ? 'battery_75' : n >= 50 ? 'battery_50' : n >= 25 ? 'battery_25' : 'battery_critical';
            else if (fam === 'wifi') bucket = n >= 75 ? 'wifi_full' : n >= 40 ? 'wifi_med' : n > 0 ? 'wifi_low' : 'wifi_off';
            if (!bucket) return;
            var paths = {};
            try { paths = JSON.parse(el.getAttribute('data-icon-paths') || '{}'); } catch(e) {}
            var svg = el.querySelector('svg');
            if (svg && paths[bucket]) svg.innerHTML = paths[bucket];
          });

          // 1. Primitive State Elements (Guarded against Objects & Collections)
          var stateElements = document.querySelectorAll('[data-state-key]');
          stateElements.forEach(function(el) {
            if (el.hasAttribute('collection') || el.hasAttribute('data-collection')) return;
            if (el.hasAttribute('data-icon-family') || el.hasAttribute('data-panel-op')) return;
            var key = el.getAttribute('data-state-key');
            if (key && state[key] !== undefined) {
              var sVal = state[key];
              if (typeof sVal === 'object') return; // 🛡️ GUARD: NEVER dump Object to textContent!
              if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
                if (document.activeElement !== el) el.value = String(sVal);
              } else {
                el.textContent = String(sVal);
              }
            }
          });

          // 2. Direct Register Bus Elements (Guarded against Objects & Collections)
          var busElements = document.querySelectorAll('[data-bus]');
          busElements.forEach(function(el) {
            if (el.hasAttribute('collection') || el.hasAttribute('data-collection') || el.hasAttribute('data-panel-op')) return;
            var busKey = el.getAttribute('data-bus');
            if (busKey) {
              var isNested = busKey.indexOf('.') >= 0;
              var regId = isNested ? busKey.split('.')[0] : busKey;
              var propPath = isNested ? busKey.split('.').slice(1) : [];

              var val = state['bus:' + regId] !== undefined ? state['bus:' + regId] : (state[regId] !== undefined ? state[regId] : (state['bus:' + busKey] !== undefined ? state['bus:' + busKey] : state[busKey]));
              if (isNested && val && typeof val === 'object') {
                var cur = val;
                for (var p = 0; p < propPath.length; p++) {
                  if (cur && cur[propPath[p]] !== undefined) cur = cur[propPath[p]];
                  else { cur = ''; break; }
                }
                val = cur;
              }
              if (val !== undefined && val !== null) {
                if (typeof val === 'object') return; // 🛡️ GUARD: NEVER dump Object to textContent!
                if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
                  if (document.activeElement !== el) el.value = String(val);
                } else if (el.tagName === 'IMG') {
                  var imgS = String(val).trim();
                  if (imgS) el.src = imgS.startsWith('assets/') ? ('/' + imgS) : imgS;
                } else {
                  el.textContent = String(val);
                }
              }
            }
          });

          // 3. 📡 Titan Carrier & Direct Hardware Register Binding (Guarded against Objects & Collections)
          var rxElements = document.querySelectorAll('[data-rx], [rx]');
          rxElements.forEach(function(el) {
            if (el.hasAttribute('collection') || el.hasAttribute('data-collection')) return;
            if (el.hasAttribute('data-icon-family') || el.hasAttribute('data-panel-op')) return;
            if (el.hasAttribute('data-route-reg') || el.hasAttribute('page') || el.hasAttribute('data-page') || el.hasAttribute('when') || el.hasAttribute('show')) return;
            var rxVal = el.getAttribute('data-rx') || el.getAttribute('rx');
            if (rxVal) {
              var rxSlotAttr = el.getAttribute('data-slot') || el.getAttribute('slot');
              // 1. Direct slot or state key check (e.g. 'reg:slot', 'auth.role', 'counter::value')
              var val = (rxSlotAttr && state[rxVal + ':' + rxSlotAttr] !== undefined)
                ? state[rxVal + ':' + rxSlotAttr]
                : (state[rxVal] !== undefined ? state[rxVal] : (state['bus:' + rxVal] !== undefined ? state['bus:' + rxVal] : undefined));

              // 2. Numeric / Hex hardware fallback
              if (val === undefined && (!isNaN(Number(rxVal)) || rxVal.startsWith('0x') || rxVal.startsWith('0X'))) {
                var hexKey = (rxVal.startsWith('0x') || rxVal.startsWith('0X')) ? rxVal.toLowerCase() : '0x' + parseInt(rxVal, 10).toString(16);
                var decKey = (rxVal.startsWith('0x') || rxVal.startsWith('0X')) ? String(parseInt(rxVal, 16)) : rxVal;
                val = state[hexKey] !== undefined ? state[hexKey] : (state[decKey] !== undefined ? state[decKey] : (state['bus:' + hexKey] !== undefined ? state['bus:' + hexKey] : state['bus:' + decKey]));
              }
              
              if (val !== undefined && val !== null) {
                if (typeof val === 'object') return; // 🛡️ GUARD: NEVER dump Object to textContent!
                if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                  if (document.activeElement !== el) el.value = String(val);
                } else if (el.tagName === 'IMG') {
                  var imgS2 = String(val).trim();
                  if (imgS2) el.src = imgS2.startsWith('assets/') ? ('/' + imgS2) : imgS2;
                } else {
                  el.textContent = String(val);
                }
              }
            }
          });
          document.querySelectorAll('[data-panel-op][data-rx]').forEach(function(pel) {
            var prx = pel.getAttribute('data-rx');
            var pslot = pel.getAttribute('data-slot');
            var pval = (pslot && pslot !== '0' && state[prx + ':' + pslot] !== undefined)
              ? state[prx + ':' + pslot]
              : state[prx];
            if (prx && pval !== undefined && window.__danpheUpdatePanelWidget) {
              window.__danpheUpdatePanelWidget(prx, pval, pslot && pslot !== '0' ? pslot : undefined);
            }
          });

          // 📋 Dynamic Slot List & Collection Hydration (menu, rooms, orders)
          var listContainers = document.querySelectorAll('[collection], [data-collection]');
          listContainers.forEach(function(listEl) {
            var colName = listEl.getAttribute('collection') || listEl.getAttribute('data-collection');
            if (!colName) return;
            var rxVal = listEl.getAttribute('data-rx') || '';
            var rawData = state[colName] || state['hotel_' + colName] || (rxVal && state[rxVal]) || (rxVal && state['bus:' + rxVal]) || listEl.getAttribute('data-seed');
            if (!rawData) return;
            var items = null;
            if (typeof rawData === 'string') {
              try { items = JSON.parse(rawData); } catch(e) {}
            } else if (Array.isArray(rawData)) {
              items = rawData;
            }
            if (!items || !Array.isArray(items)) return;
            if (!listEl._titanTemplate) {
              var firstChild = listEl.firstElementChild;
              if (firstChild) {
                listEl._titanTemplate = firstChild.cloneNode(true);
              }
            }
            if (!listEl._titanTemplate) return;
            if (items.length === 0) {
              if (listEl.getAttribute('data-rendered-ids')) {
                listEl.innerHTML = '';
                listEl.setAttribute('data-rendered-ids', '');
                listEl.setAttribute('data-rendered-sig', '[]');
              }
              return;
            }

            var newIds = items.map(function(it) { return it._id || it.code || it.id || ''; }).join(',');
            var dataSig = '';
            try { dataSig = JSON.stringify(items); } catch (_) { dataSig = newIds + ':' + items.length; }
            var currentRenderedIds = listEl.getAttribute('data-rendered-ids');
            var currentDataSig = listEl.getAttribute('data-rendered-sig');
            if (currentRenderedIds === newIds && currentDataSig === dataSig && listEl.children.length === items.length) {
              return;
            }

            listEl.innerHTML = '';
            listEl.setAttribute('data-rendered-ids', newIds);
            listEl.setAttribute('data-rendered-sig', dataSig);
            var isRooms = false;
            
            items.forEach(function(item) {
              var clone = listEl._titanTemplate.cloneNode(true);
              var docId = String(item._id || item.code || item.id || '');
              clone.setAttribute('data-id', docId);
              clone.setAttribute('data-col', colName);
              clone._titanRow = item;
              try { clone.setAttribute('data-row-json', JSON.stringify(item)); } catch(_) {}

              var slot1 = item.slot_1 || (isRooms ? ('Room ' + item.roomNumber) : item.name) || item.title || '';
              var slot2 = item.slot_2 || (isRooms ? (item.guest || item.guestName || '— Vacant —') : item.category) || '';
              var slot3 = item.slot_3 || (isRooms ? (item.type || item.roomType || 'Standard') : item.category) || '';
              var slot4 = item.slot_4 || (isRooms ? (item.status || 'VACANT') : (item.price !== undefined ? ('Rs. ' + item.price) : ''));
              var slot5 = item.slot_5 || (isRooms ? ('Rs. ' + item.price) : (item.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200'));
              var slot6 = item.slot_6 !== undefined ? item.slot_6 : (item.price !== undefined ? item.price : '');
              var slot7 = item.slot_7 || (isRooms ? (item.type || item.roomType || '') : (item.category || ''));
              var slot8 = item.slot_8 || item.phone || item.mobile || '';

              var slotElements = clone.querySelectorAll('[slot], [data-slot]');
              slotElements.forEach(function(sEl) {
                var sId = parseInt(sEl.getAttribute('slot') || sEl.getAttribute('data-slot'), 10);
                var val = sId === 1 ? slot1 : (sId === 2 ? slot2 : (sId === 3 ? slot3 : (sId === 4 ? slot4 : (sId === 5 ? slot5 : (sId === 6 ? slot6 : (sId === 7 ? slot7 : (sId === 8 ? slot8 : '')))))));
                if (val !== undefined && val !== null) {
                  if (sEl.tagName === 'INPUT' || sEl.tagName === 'TEXTAREA') {
                    sEl.value = String(val);
                  } else if (sEl.tagName === 'IMG') {
                    var sVal = String(val);
                    if (sVal.startsWith('http') || sVal.startsWith('/') || sVal.startsWith('./') || sVal.startsWith('assets/')) {
                      sEl.src = sVal;
                    } else {
                      sEl.src = isRooms ? 'https://images.unsplash.com/photo-1590490360182-c33d57733427?w=200' : 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200';
                    }
                  } else {
                    sEl.textContent = String(val);
                    // 🌟 High-Contrast Dynamic Badge Color Modulation
                    if (isRooms && sId === 4) {
                      var st = String(val).toUpperCase();
                      if (st.includes('OCCUPIED') || st.includes('CALL') || st.includes('RING')) {
                        sEl.style.backgroundColor = '#4c0519';
                        sEl.style.color = '#fda4af';
                        sEl.style.border = '1px solid rgba(244, 63, 94, 0.6)';
                      } else {
                        sEl.style.backgroundColor = '#064e3b';
                        sEl.style.color = '#6ee7b7';
                        sEl.style.border = '1px solid rgba(16, 185, 129, 0.6)';
                      }
                    }
                  }
                }
              });

              var keyElements = clone.querySelectorAll('[data-action^="key:"], [action^="key:"]');
              keyElements.forEach(function(kEl) {
                var rawAct = kEl.getAttribute('data-action') || kEl.getAttribute('action') || '';
                var field = rawAct.slice(4).trim();
                if (!field) return;
                var val = item[field];
                if (val === undefined) val = item[field.toLowerCase()];
                if (val !== undefined && val !== null && String(val).trim() !== '') {
                  if (kEl.tagName === 'INPUT' || kEl.tagName === 'TEXTAREA') {
                    kEl.value = String(val);
                    kEl.style.removeProperty('display');
                  } else if (kEl.tagName === 'IMG') {
                    kEl.src = String(val);
                    kEl.style.removeProperty('display');
                  } else {
                    kEl.textContent = String(val);
                    kEl.style.removeProperty('display');
                  }
                } else if (field === 'thumb' || field === 'filePct' || field === 'fileAction' || field === 'relBadge') {
                  kEl.style.setProperty('display', 'none', 'important');
                  if (field === 'fileAction' && kEl.parentElement && kEl.parentElement.tagName === 'BUTTON') {
                    kEl.parentElement.style.setProperty('display', 'none', 'important');
                  }
                }
              });
              var mediaUri = String(item.avatar || item.image || item.photo || '');
              if (mediaUri && (mediaUri.startsWith('http') || mediaUri.startsWith('/') || mediaUri.startsWith('./') || mediaUri.startsWith('assets/'))) {
                clone.querySelectorAll('img').forEach(function(im) {
                  im.src = mediaUri.startsWith('assets/') ? ('/' + mediaUri) : mediaUri;
                });
              }
              listEl.appendChild(clone);
            });
            listEl.setAttribute('data-rendered-ids', newIds);
          });

          // 📑 Page Router & Role Viewport & Drawer
          var activeNav = String(state['nav'] || state['nav::current'] || defaultScreen).toLowerCase();
          var pageMap = screenMap;

          var setViewportVisible = function(el, show) {
            if (show) {
              el.style.removeProperty('display');
            } else {
              el.style.setProperty('display', 'none', 'important');
            }
          };

          var applyRouteVisible = function(el, showRoute) {
            el.setAttribute('data-route-hidden', showRoute ? '0' : '1');
            var capHidden = el.getAttribute('data-cap-hidden') === '1';
            setViewportVisible(el, showRoute && !capHidden);
          };

          document.querySelectorAll('[data-page], [data-screen], [data-route-url], route, [page]').forEach(function(p) {
            var pTarget = (p.getAttribute('page') || p.getAttribute('data-page') || p.getAttribute('data-screen') || p.getAttribute('data-route-url') || p.getAttribute('url') || '').trim();
            if (!pTarget) return;

            // 0. Native Right Rail mapping (drawer.right / 0x0560, page=1) — collapsed by default with edge handle
            var pRouteReg = p.getAttribute('data-route-reg') || '';
            var pRx = (p.getAttribute('data-rx') || p.getAttribute('rx') || '').toLowerCase();
            if ((pRouteReg === '1376' || pRx === 'drawer::right' || pRx === 'drawer.right') && pTarget === '1') {
              p.classList.add('titan-native-right-rail');
              applyRouteVisible(p, true);
              if (!document.getElementById('titan-native-rail-handle')) {
                var rHandle = document.createElement('button');
                rHandle.id = 'titan-native-rail-handle';
                rHandle.type = 'button';
                rHandle.className = 'titan-native-rail-handle';
                rHandle.setAttribute('aria-label', 'Toggle Right Rail');
                rHandle.textContent = '\u2039';
                rHandle.addEventListener('click', function(ev) {
                  ev.stopPropagation();
                  var nowOpen = p.classList.toggle('open');
                  rHandle.classList.toggle('open', nowOpen);
                  rHandle.style.right = nowOpen ? ((p.offsetWidth || 96) + 'px') : '0px';
                  rHandle.textContent = nowOpen ? '\u203A' : '\u2039';
                });
                document.body.appendChild(rHandle);
              }
              return;
            }

            // 1. Drawer Screen Handler
            if (pTarget.toLowerCase().includes('drawer')) {
              var isDrawerOpen = state.drawerOpen === true || state['drawer'] === 'open' || state['drawer:open'] === true;
              applyRouteVisible(p, isDrawerOpen);
              return;
            }

            // 2. Hardware Register Mapped Viewports (e.g. data-page="5:0")
            if (pTarget.indexOf(':') > 0 && pTarget.indexOf('::') === -1) {
              var parts = pTarget.split(':');
              var reg = parts[0];
              var expectedVal = parts[1];
              var actualVal = String(state[reg] !== undefined ? state[reg] : (state['bus:' + reg] !== undefined ? state['bus:' + reg] : '0'));
              applyRouteVisible(p, actualVal === expectedVal);
              return;
            }

            // 3. Universal Namespace-Slot Viewport Matching (page="namespace::slot" or page="slot")
            if (pTarget.indexOf('::') !== -1) {
              var nParts = pTarget.split('::');
              var ns = nParts[0].trim().toLowerCase();
              var slot = nParts[1].trim().toLowerCase();
              var curSlot = String(state[ns] !== undefined ? state[ns] : (state[ns + '::current'] || (ns === 'nav' ? activeNav : ''))).toLowerCase();
              applyRouteVisible(p, curSlot === slot);
              return;
            }

            // 4. Simple, Comma-Separated, or Negated (!login) Route Match
            var routeReg = p.getAttribute('data-route-reg');
            var routeSlot = p.getAttribute('data-slot') || p.getAttribute('slot') || '';
            var hasSlot = !!(routeSlot && routeSlot !== '0');
            var pRxKey = p.getAttribute('data-rx') || p.getAttribute('rx') || '';
            var regStateVal = routeReg ? String(
              hasSlot
                ? (state[routeReg + ':' + routeSlot] !== undefined ? state[routeReg + ':' + routeSlot]
                  : (pRxKey && state[pRxKey] !== undefined ? state[pRxKey] : '0'))
                : (state[routeReg] !== undefined ? state[routeReg]
                  : (pRxKey && state[pRxKey] !== undefined ? state[pRxKey]
                    : (state['bus:' + routeReg] !== undefined ? state['bus:' + routeReg] : '0')))
            ) : null;
            var checkSingleMatch = function(tok) {
              var cleanTarget = tok.trim().toLowerCase();
              if (!cleanTarget) return false;
              if (routeReg) return cleanTarget === regStateVal.toLowerCase();
              if (state['10'] !== undefined && state['10'] !== null && String(state['10']) !== '') {
                var r10 = String(state['10']).toLowerCase();
                return cleanTarget === r10 || (pageMap[cleanTarget] !== undefined && String(pageMap[cleanTarget]).toLowerCase() === r10);
              }
              return cleanTarget === activeNav ||
                cleanTarget === pageMap[activeNav] ||
                (pageMap[cleanTarget] !== undefined && pageMap[cleanTarget] === pageMap[activeNav]);
            };
            var isNegated = pTarget.charAt(0) === '!';
            var tokenStr = isNegated ? pTarget.substring(1) : pTarget;
            var tokenList = tokenStr.split(',');
            var anyMatched = tokenList.some(checkSingleMatch);
            applyRouteVisible(p, isNegated ? !anyMatched : anyMatched);
          });
          // Per-page RightRail handle enable/disable sync (matches Native switchRoutePage)
          var rrHandleEl = document.getElementById('titan-native-rail-handle');
          if (rrHandleEl) {
            var rrDisabled = false;
            var rrExplicitOn = false;
            document.querySelectorAll('[data-right-rail]').forEach(function(el) {
              var st = window.getComputedStyle(el);
              if (st.display === 'none' || st.visibility === 'hidden') return;
              var flag = el.getAttribute('data-right-rail');
              if (flag === 'false') rrDisabled = true;
              else if (flag === 'true') rrExplicitOn = true;
            });
            var showRr = rrExplicitOn ? true : !rrDisabled;
            rrHandleEl.style.display = showRr ? 'flex' : 'none';
            if (!showRr) {
              document.querySelectorAll('.titan-native-right-rail.open').forEach(function(r) { r.classList.remove('open'); });
              rrHandleEl.classList.remove('open');
              rrHandleEl.style.right = '0px';
              rrHandleEl.textContent = '\u2039';
            }
          }

          // 🛡️ Universal Capability & Role Slot Modulator ([data-can], [data-mod], [data-roles])
          var activeRole = String(state['auth::role'] || state['auth.role'] || state['5'] || '').trim().toLowerCase();
          var rawCaps = state['auth::caps'] !== undefined ? state['auth::caps'] : (state['auth::modules'] !== undefined ? state['auth::modules'] : state['6']);
          if (activeRole || rawCaps !== undefined) {
            var capList = Array.isArray(rawCaps)
              ? rawCaps.map(function(x){ return String(x).trim().toLowerCase(); }).filter(Boolean)
              : String(rawCaps || '').split(',').map(function(x){ return x.trim().toLowerCase(); }).filter(Boolean);
            var hasWildcardCap = capList.indexOf('*') >= 0;
            document.querySelectorAll('[data-can], [data-mod], [data-roles]').forEach(function(el) {
              var ok = true;
              var reqCan = (el.getAttribute('data-can') || el.getAttribute('data-mod') || '').trim();
              if (reqCan && rawCaps !== undefined) {
                var reqList = reqCan.split(',').map(function(x){ return x.trim().toLowerCase(); }).filter(Boolean);
                ok = hasWildcardCap || reqList.some(function(c){ return capList.indexOf(c) >= 0; });
              }
              var reqRoles = (el.getAttribute('data-roles') || '').trim();
              if (ok && reqRoles && activeRole) {
                var tokens = reqRoles.split(',').map(function(x){ return x.trim().toLowerCase(); }).filter(Boolean);
                var denies = tokens.filter(function(t){ return t.indexOf('!') === 0; }).map(function(t){ return t.slice(1); });
                var allows = tokens.filter(function(t){ return t.indexOf('!') !== 0; });
                if (denies.indexOf(activeRole) >= 0) ok = false;
                else if (allows.length > 0 && allows.indexOf('*') === -1 && allows.indexOf(activeRole) === -1) ok = false;
              }
              el.setAttribute('data-cap-hidden', ok ? '0' : '1');
              setViewportVisible(el, ok && el.getAttribute('data-route-hidden') !== '1');
            });
            document.querySelectorAll('.tabbar, [data-tabbar]').forEach(function(bar) {
              var container = bar.parentElement;
              if (!container || container.getAttribute('data-route-hidden') === '1' || container.getAttribute('data-cap-hidden') === '1') return;
              var btns = Array.prototype.slice.call(bar.querySelectorAll('button[data-tx]'));
              var visibleBtns = btns.filter(function(b){ return b.getAttribute('data-cap-hidden') !== '1'; });
              if (!visibleBtns.length) return;
              var hasVisibleActive = visibleBtns.some(function(b) {
                var bTx = b.getAttribute('data-tx'), bVal = String(b.getAttribute('data-tx-val') || b.getAttribute('tx-value') || '').toLowerCase();
                var cur = String(state[bTx] !== undefined ? state[bTx] : (state['bus:' + bTx] || '')).toLowerCase();
                return bVal && cur === bVal;
              });
              if (!hasVisibleActive) {
                var fb = visibleBtns[0], fbTx = fb.getAttribute('data-tx'), fbVal = fb.getAttribute('data-tx-val') || fb.getAttribute('tx-value') || '';
                if (fbTx && fbVal && String(state[fbTx]) !== String(fbVal)) {
                  state[fbTx] = fbVal;
                  state['bus:' + fbTx] = fbVal;
                  document.querySelectorAll('[data-route-reg="' + fbTx + '"][page], [data-route-reg="' + fbTx + '"][data-page]').forEach(function(vp) {
                    var vpVal = String(vp.getAttribute('page') || vp.getAttribute('data-page') || '').toLowerCase();
                    var isOk = vpVal === String(fbVal).toLowerCase();
                    vp.setAttribute('data-route-hidden', isOk ? '0' : '1');
                    setViewportVisible(vp, isOk && vp.getAttribute('data-cap-hidden') !== '1');
                  });
                }
              }
            });
          }

          // 🎨 Dynamic Himalayan Theme Background Synchronizer (bg-everest, bg-danphe, bg-laligurans, etc.)
          // Keep the client fallback in sync with SSR (see ssrTheme above): never force
          // the Everest photo wallpaper on apps that did not opt into a theme.
          var activeTheme = String(state['theme::current'] || state['theme'] || localStorage.getItem('danphe_theme') || 'danphe').toLowerCase();
          if (activeTheme.startsWith('bg-')) activeTheme = activeTheme.replace(/^bg-/, '');
          var isLight = (activeTheme === 'light');
          var expectedBodyClass = 'bg-' + activeTheme + (isLight ? ' theme-light' : '');
          if (document.documentElement) {
            document.documentElement.setAttribute('data-theme-mode', isLight ? 'light' : 'dark');
            document.documentElement.classList.toggle('theme-light', isLight);
          }
          if (document.body && !document.body.classList.contains('bg-' + activeTheme)) {
            document.body.className = expectedBodyClass;
          }
          var appCont = document.getElementById('app-root-container');
          if (appCont && !appCont.classList.contains('bg-' + activeTheme)) {
            // APPEND the theme class only. Overwriting className used to wipe the app's
            // own layout classes (flex/grid/min-h-screen ...), which broke desktop layouts.
            var stale = Array.prototype.slice.call(appCont.classList).filter(function (c) {
              return c.indexOf('bg-') === 0 || c === 'theme-light';
            });
            stale.forEach(function (c) { appCont.classList.remove(c); });
            expectedBodyClass.split(' ').forEach(function (c) {
              if (c) appCont.classList.add(c);
            });
            // Layout defaults stay additive: never replace the app's own classes.
            appCont.classList.add('min-h-screen', 'w-full');
          }

          try { if (window.__danphePatro) window.__danphePatro.hydrateDefaults(); } catch (_) {}
          try { if (window.__danpheI18n) window.__danpheI18n.apply(); } catch (_) {}

          // 🔤 Font Awesome on demand — engine renders unknown icon names as fa-solid classes.
          // Inject the stylesheet only when such a fallback element actually exists, so apps that
          // use only built-in inline-SVG icons make zero third-party requests.
          if (!document.getElementById('danphe-fa-css') && document.querySelector('.fa-solid, .fa-regular, .fa-brands')) {
            var faCss = document.createElement('link');
            faCss.id = 'danphe-fa-css';
            faCss.rel = 'stylesheet';
            faCss.href = '/assets/fontawesome/css/all.min.css';
            document.head.appendChild(faCss);
          }

          // 🔘 Universal Button Active State Highlighting (nav::, tab::, [data-tab], or sub-page namespaces)
          document.querySelectorAll('[data-tab], [tx*="::"], [action*="::"]').forEach(function(btn) {
            var rawAct = (btn.getAttribute('tx') || btn.getAttribute('data-tab') || btn.getAttribute('action') || '').trim();
            if (rawAct.indexOf('::') !== -1) {
              var bParts = rawAct.split('::');
              var bNs = bParts[0].trim().toLowerCase();
              var bSlot = bParts[1].trim().toLowerCase();
              var isTabNamespace = btn.hasAttribute('data-tab') || bNs === 'nav' || bNs === 'tab' || !!document.querySelector('[page^="' + bNs + '::"], [data-page^="' + bNs + '::"]');
              if (!isTabNamespace) return;
              var curActive = String(state[bNs] !== undefined ? state[bNs] : (state[bNs + '::current'] || (bNs === 'nav' ? activeNav : ''))).toLowerCase();
              var isBtnActive = (bSlot === curActive);
              btn.classList.toggle('active', isBtnActive);
              if (isBtnActive) {
                btn.classList.add('filled', 'primary', 'glow');
                btn.classList.remove('outlined');
              } else {
                btn.classList.remove('filled', 'glow');
                btn.classList.add('outlined');
              }
            }
          });

          // ⚡ Dynamic Route & Sub-Tab Active Highlighting across ALL route registers (plus legacy reg 11)
          var routeRegs = { '11': true };
          document.querySelectorAll('[data-route-reg]').forEach(function(p) {
            var rr = p.getAttribute('data-route-reg');
            if (rr) routeRegs[rr] = true;
          });
          Object.keys(routeRegs).forEach(function(rReg) {
            var curSubTab = String(state[rReg] !== undefined ? state[rReg] : (state['bus:' + rReg] !== undefined ? state['bus:' + rReg] : '0'));
            document.querySelectorAll('[data-tx="' + rReg + '"]').forEach(function(btn) {
              var btnVal = btn.getAttribute('data-tx-val') || btn.getAttribute('tx-value');
              if (btnVal === null) return;
              var isBtnMatch = String(btnVal) === curSubTab;
              var dualMeta = btn.getAttribute('data-tx-meta');
              if (isBtnMatch && dualMeta) {
                dualMeta.split(';').forEach(function(pair) {
                  var eq = pair.indexOf('=');
                  if (eq > 0) {
                    var mk = pair.slice(0, eq).trim(), mv = pair.slice(eq + 1).trim();
                    var curMv = state[mk] !== undefined ? state[mk] : state['bus:' + mk];
                    if (curMv !== undefined && String(curMv).toLowerCase() !== mv.toLowerCase()) isBtnMatch = false;
                  }
                });
              }
              btn.classList.toggle('active', isBtnMatch);
              if (rReg === '11' || btn.classList.contains('bg-slate-900') || btn.classList.contains('bg-indigo-600')) {
                if (isBtnMatch) {
                  btn.classList.add('bg-indigo-600', 'text-white', 'shadow-lg');
                  btn.classList.remove('bg-slate-900', 'text-slate-300');
                } else {
                  btn.classList.remove('bg-indigo-600', 'text-white', 'shadow-lg');
                  btn.classList.add('bg-slate-900');
                }
              }
            });
          });

          var imgElements = document.querySelectorAll('[data-state-img]');
          imgElements.forEach(function(img) {
            var imgKey = img.getAttribute('data-state-img');
            if (imgKey && state[imgKey] !== undefined) {
              var newSrc = String(state[imgKey]);
              if (img.getAttribute('src') !== newSrc) {
                img.setAttribute('src', newSrc);
                if (img.tagName === 'VIDEO') { try { img.load(); img.play().catch(function() {}); } catch (_) {} }
              }
            }
          });
          try { if (typeof window.__danpheAfterUpdateDOM === 'function') window.__danpheAfterUpdateDOM(); } catch (_) {}
        }

        // Live input binding for forms, carrier slots, and registers
        document.addEventListener('input', function(e) {
          var el = e.target;
          if (!el) return;
          if (el.hasAttribute && el.hasAttribute('data-bs-default')) el.setAttribute('data-user-edited', '1');
          var key = el.getAttribute('data-state-key') || el.getAttribute('name');
          var rxAttr = el.getAttribute('data-rx') || el.getAttribute('rx');
          var slotAttr = el.getAttribute('slot') || el.getAttribute('data-slot');
          var val = el.value;

          if (key) {
            state[key] = val;
            document.querySelectorAll('[data-state-key="' + key + '"], [name="' + key + '"]').forEach(function(t) {
              if (t !== el && t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') t.textContent = val;
            });
          }

          if (rxAttr) {
            state[rxAttr] = val;
            state['bus:' + rxAttr] = val;
            document.querySelectorAll('[data-rx="' + rxAttr + '"], [rx="' + rxAttr + '"], [tb-text="' + rxAttr + '"]').forEach(function(t) {
              if (t !== el && t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') t.textContent = val;
            });
          }

          if (slotAttr) {
            state['slot_' + slotAttr] = val;
            document.querySelectorAll('[slot="' + slotAttr + '"], [data-slot="' + slotAttr + '"]').forEach(function(t) {
              if (t !== el && t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') t.textContent = val;
            });
          }
        });

        if ('scrollRestoration' in history) { history.scrollRestoration = 'manual'; }
        window.scrollTo(0, 0);
        updateDOM();

        // ⚡ Sovereign External Route Commutator Auto-Runner
        document.querySelectorAll('route[url], [data-external-route]').forEach(function(r) {
          var url = r.getAttribute('url') || r.getAttribute('data-external-route');
          if (!url || (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/api/'))) return;
          var interval = parseInt(r.getAttribute('interval') || '0', 10);

          function runRouteFetch() {
            fetch(url)
              .then(function(res) { return res.text(); })
              .then(function(data) {
                var parsed = null;
                try { parsed = JSON.parse(data); } catch(_) {}
                if (parsed && typeof parsed === 'object') {
                  Object.keys(parsed).forEach(function(key) {
                    var val = typeof parsed[key] === 'object' ? JSON.stringify(parsed[key]) : String(parsed[key]);
                    var targets = document.querySelectorAll('[data-rx], [rx], [data-bus], [tb-text]');
                    targets.forEach(function(el) {
                      var rxAttr = el.getAttribute('data-rx') || el.getAttribute('rx') || el.getAttribute('data-bus') || el.getAttribute('tb-text') || '';
                      if (rxAttr === key || rxAttr.endsWith('::' + key) || rxAttr.endsWith('.' + key)) {
                        if (el.tagName === 'IMG') {
                          el.setAttribute('src', val);
                          el.src = val;
                        } else {
                          el.textContent = val;
                        }
                      }
                    });
                  });
                }
              })
              .catch(function(err) {
                console.warn('[TitanRoute Web] Fetch error:', err);
              });
          }

          runRouteFetch();
          if (interval > 0) setInterval(runRouteFetch, interval);
        });

        // Global Long-Press Multi-Select Mode (with visual tick badge .titan-selected)
        var _lpTimer = null;
        var _lpStartX = 0;
        var _lpStartY = 0;
        var _lpSuppressClickAt = 0;
        function _toggleWebSelection(cardEl) {
          if (!cardEl) return;
          cardEl.classList.toggle('titan-selected');
          var sel = Array.prototype.slice.call(document.querySelectorAll('.titan-selected'));
          state.bulkSelected = sel.map(function(el, i) { return el.getAttribute('data-id') || el.id || String(i); });
          document.querySelectorAll('[data-bulk-count]').forEach(function(el) { el.textContent = sel.length + ' Selected'; });
          var hasSel = sel.length > 0;
          document.querySelectorAll('appbar.titan-flipcard, tabbar.titan-flipcard, header.titan-flipcard, .titan-right-rail').forEach(function(bar) {
            if (bar.classList.contains('titan-right-rail') && bar.parentElement !== document.body) {
              document.body.appendChild(bar);
            }
            if (hasSel) bar.classList.add('flipped');
            else bar.classList.remove('flipped');
          });
          updateDOM();
        }
        document.addEventListener('pointerdown', function(e) {
          if (e.button && e.button !== 0) return;
          if (e.target.closest('button, input, textarea, a, select, [data-action], [role="button"], [data-target]:not([data-target="mirror"]):not([data-target="editable"]), [target]:not([target="mirror"]):not([target="editable"])')) return;
          var card = e.target.closest('.titan-flipcard, flip-card, [data-selectable], [data-entity][data-id]');
          if (!card) return;
          _lpStartX = e.clientX;
          _lpStartY = e.clientY;
          clearTimeout(_lpTimer);
          _lpTimer = setTimeout(function() {
            _lpTimer = null;
            _lpSuppressClickAt = Date.now();
            _toggleWebSelection(card);
          }, 500);
        });
        document.addEventListener('pointermove', function(e) {
          if (!_lpTimer) return;
          if (Math.abs(e.clientX - _lpStartX) > 10 || Math.abs(e.clientY - _lpStartY) > 10) {
            clearTimeout(_lpTimer);
            _lpTimer = null;
          }
        });
        document.addEventListener('pointerup', function() { clearTimeout(_lpTimer); _lpTimer = null; });
        document.addEventListener('pointercancel', function() { clearTimeout(_lpTimer); _lpTimer = null; });

        // Handle Web Actions locally (0ms UI latency)
        document.addEventListener('click', function(e) {
          if (Date.now() - _lpSuppressClickAt < 400) { e.preventDefault(); e.stopPropagation(); return; }
          var selCard = e.target.closest('.titan-flipcard, flip-card, [data-selectable], [data-entity][data-id]');
          if (selCard && document.querySelector('.titan-selected') && !e.target.closest('button, input, textarea, a, select, [data-action], [role="button"], [data-target]:not([data-target="mirror"]):not([data-target="editable"]), [target]:not([target="mirror"]):not([target="editable"])')) {
            e.preventDefault();
            e.stopPropagation();
            _toggleWebSelection(selCard);
            return;
          }
          // Universal Target Actions (target="flip", target="save", target="delete")
          var clickedCard = e.target.closest('.titan-flipcard, flip-card, [class*="flipcard"]');
          var targetTrigger = e.target.closest('[data-target], [target]');
          if (targetTrigger && targetTrigger.tagName === 'FORM') targetTrigger = null;
          if (clickedCard && !targetTrigger && !e.target.closest('button, input, textarea, a, select, [data-action], [role="button"]')) {
            clickedCard.classList.toggle('flipped');
          }
          if (targetTrigger) {
            var tVal = (targetTrigger.getAttribute('data-target') || targetTrigger.getAttribute('target') || '').toLowerCase().trim();
            if (tVal === 'bulk-clear' || tVal === 'bulk:clear' || tVal === 'bulk:cancel' || tVal === 'bulk-cancel') {
              e.preventDefault(); e.stopPropagation();
              document.querySelectorAll('.titan-selected').forEach(function(el) { el.classList.remove('titan-selected'); });
              state.bulkSelected = [];
              document.querySelectorAll('[data-bulk-count]').forEach(function(el) { el.textContent = '0 Selected'; });
              document.querySelectorAll('appbar.titan-flipcard, tabbar.titan-flipcard, header.titan-flipcard, .titan-right-rail').forEach(function(bar) { bar.classList.remove('flipped'); });
              updateDOM();
              return;
            }
            if (tVal === 'bulk-delete' || tVal === 'bulk:delete') {
              e.preventDefault(); e.stopPropagation();
              var selEls = Array.prototype.slice.call(document.querySelectorAll('.titan-selected'));
              selEls.forEach(function(el) {
                var id = el.getAttribute('data-id') || '';
                var col = el.getAttribute('data-col') || (el.parentElement && el.parentElement.getAttribute('collection')) || 'items';
                if (id) {
                  fetch('/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'target:delete:' + col + ':' + id, value: '', values: {} }) }).catch(function(){});
                }
                el.remove();
              });
              state.bulkSelected = [];
              document.querySelectorAll('[data-bulk-count]').forEach(function(el) { el.textContent = '0 Selected'; });
              document.querySelectorAll('appbar.titan-flipcard, tabbar.titan-flipcard, header.titan-flipcard, .titan-right-rail').forEach(function(bar) { bar.classList.remove('flipped'); });
              updateDOM();
              return;
            }
            if (['flip', 'save', 'update', 'delete', 'add', 'swap', 'morph', 'filter', 'search', 'paginate', 'print', 'ack', 'batch'].indexOf(tVal) >= 0) {
              var _bearer = window.danpheAuthToken || '';
              try { if (!_bearer && window.localStorage) _bearer = window.localStorage.getItem('danphe_auth_token') || ''; } catch(_) {}
              var _hdrs = { 'Content-Type': 'application/json' };
              if (_bearer) _hdrs['Authorization'] = 'Bearer ' + _bearer;

              if (tVal === 'swap' || tVal === 'morph' || tVal === 'filter' || tVal === 'search' || tVal === 'paginate' || tVal === 'print' || tVal === 'ack' || tVal === 'batch') {
                if (tVal !== 'filter' && tVal !== 'search') { e.preventDefault(); e.stopPropagation(); }
                var sNs = targetTrigger.getAttribute('data-swap-ns') || targetTrigger.getAttribute('data-tx') || '';
                var sVal = targetTrigger.getAttribute('data-swap-val') || targetTrigger.getAttribute('data-tx-val') || targetTrigger.getAttribute('data-val') || '';
                if (sNs && sVal !== '') {
                  state[sNs] = sVal; state['bus:' + sNs] = sVal;
                  notifyStateListeners(sNs, sVal); updateDOM();
                }
                try { targetTrigger.dispatchEvent(new CustomEvent('danphe:target-action', { bubbles: true, detail: { target: tVal, ns: sNs, val: sVal, id: targetTrigger.getAttribute('data-id') || '' } })); } catch(_) {}
                return;
              }
              if (tVal === 'add') {
                e.preventDefault();
                e.stopPropagation();
                var srcCard = targetTrigger.closest('.titan-flipcard, flip-card, [class*="flip-card"]');
                var addEntity = targetTrigger.getAttribute('data-entity') || targetTrigger.getAttribute('entity') || '';
                var addCol = addEntity || targetTrigger.getAttribute('data-col') || targetTrigger.getAttribute('data-collection') || targetTrigger.getAttribute('collection') || '';
                var hostBox = targetTrigger.closest('[data-entity], [entity], [collection], [data-collection]');
                if (!addCol && hostBox) {
                  addEntity = hostBox.getAttribute('data-entity') || hostBox.getAttribute('entity') || '';
                  addCol = addEntity || hostBox.getAttribute('collection') || hostBox.getAttribute('data-collection') || '';
                }
                addCol = addCol || 'menu';
                try {
                  var addUrl = targetTrigger.getAttribute('data-api') || '';
                  if (!addUrl && (addEntity || targetTrigger.hasAttribute('data-siso')) && typeof window.__danpheSisoEntityMutation === 'function') {
                    var initVals = collectInputValues(targetTrigger);
                    window.__danpheSisoEntityMutation('PUT', addCol, '', initVals, hostBox || targetTrigger).then(function(resData) {
                      if (resData && resData.ok !== false && srcCard) srcCard.classList.remove('flipped');
                      try { targetTrigger.dispatchEvent(new CustomEvent('danphe:flip-saved', { bubbles: true, detail: { target: 'add', col: addCol, response: resData } })); } catch(_) {}
                    });
                    return;
                  }
                  var finalAddUrl = addUrl || '/action';
                  fetch((finalAddUrl.indexOf('/api/') === 0 ? basePrefix + finalAddUrl : finalAddUrl), {
                    method: 'POST',
                    headers: _hdrs,
                    body: JSON.stringify({ action: 'target:add:' + addCol + ':', value: '', values: {} })
                  }).then(function(r){ return r.json().catch(function(){ return { ok: r.ok }; }).then(function(d){ return { ok: r.ok && (!d || d.ok !== false), data: d }; }); }).then(function(wrap) {
                    var resData = wrap.data || {};
                    if (wrap.ok && srcCard) srcCard.classList.remove('flipped');
                    try { targetTrigger.dispatchEvent(new CustomEvent('danphe:flip-saved', { bubbles: true, detail: { target: 'add', col: addCol, response: resData } })); } catch(_) {}
                    if (wrap.ok) {
                      setTimeout(function() {
                        try {
                          var box = hostBox && document.contains(hostBox) ? hostBox : document.querySelector('[collection="' + addCol + '"], [data-collection="' + addCol + '"]');
                          if (box && box.lastElementChild && box.lastElementChild !== srcCard) box.lastElementChild.classList.add('flipped');
                        } catch(e3) {}
                      }, 350);
                    }
                  }).catch(function() {});
                } catch(e2) {}
                return;
              }
              var card = targetTrigger.closest('.titan-flipcard, flip-card, [class*="flip-card"], tr[data-entity]') || (targetTrigger.parentElement ? targetTrigger.parentElement.closest('[data-entity][data-id]') : null);
              if (card) {
                var cardEntity = targetTrigger.getAttribute('data-entity') || card.getAttribute('data-entity') || card.getAttribute('entity') || '';
                var col = cardEntity || card.getAttribute('data-col') || (card.parentElement && (card.parentElement.getAttribute('data-entity') || card.parentElement.getAttribute('collection') || card.parentElement.getAttribute('data-collection'))) || 'menu';
                var docId = targetTrigger.getAttribute('data-id') || card.getAttribute('data-id') || '';

                if (tVal === 'flip') {
                  e.preventDefault();
                  e.stopPropagation();
                  card.classList.toggle('flipped');
                  return;
                }

                if (tVal === 'save' || tVal === 'update') {
                  e.preventDefault();
                  e.stopPropagation();
                  var inputs = card.querySelectorAll('input, select, textarea');
                  var formValues = {}, namedValues = {}, rxValues = {};
                  inputs.forEach(function(inp) {
                    var sId = inp.getAttribute('slot') || inp.getAttribute('data-slot');
                    var fName = inp.getAttribute('name');
                    var rKey = inp.getAttribute('data-rx') || inp.getAttribute('rx');
                    var fVal = inp.type === 'checkbox' ? !!inp.checked : inp.value;
                    if (sId) formValues['slot_' + sId] = fVal;
                    if (fName) namedValues[fName] = fVal;
                    if (rKey) rxValues[rKey] = fVal;
                  });
                  var applySaveToCard = function() {
                    card.querySelectorAll('[data-mirror-for]').forEach(function(mEl) {
                      var mk = mEl.getAttribute('data-mirror-for');
                      if (mk && formValues['slot_' + mk] !== undefined) mEl.textContent = formValues['slot_' + mk];
                      else if (mk && namedValues[mk] !== undefined) mEl.textContent = namedValues[mk];
                    });
                    card.querySelectorAll('[slot], [data-slot]').forEach(function(sEl) {
                      var sTag = sEl.tagName;
                      if (sTag === 'INPUT' || sTag === 'TEXTAREA' || sTag === 'SELECT' || sTag === 'BUTTON' || sTag === 'A') return;
                      var sid = sEl.getAttribute('slot') || sEl.getAttribute('data-slot');
                      if (sid && formValues['slot_' + sid] !== undefined) sEl.textContent = formValues['slot_' + sid];
                    });
                    var rxKeys = Object.keys(rxValues);
                    if (rxKeys.length) {
                      rxKeys.forEach(function(rk) {
                        state[rk] = rxValues[rk];
                        state['bus:' + rk] = rxValues[rk];
                        card.querySelectorAll('[data-rx="' + rk + '"], [rx="' + rk + '"]').forEach(function(rEl) {
                          if (rEl.tagName !== 'INPUT' && rEl.tagName !== 'TEXTAREA' && rEl.tagName !== 'SELECT') {
                            rEl.textContent = String(rxValues[rk]);
                          }
                        });
                        notifyStateListeners(rk, rxValues[rk]);
                      });
                      updateDOM();
                    }
                    card.classList.remove('flipped');
                  };
                  var handleSaveFailure = function(msg) {
                    state.alert_msg = msg || 'Save failed — please retry';
                    updateDOM();
                    console.warn('[FlipCard] save failed:', msg);
                  };
                  var apiTpl = targetTrigger.getAttribute('data-api') || card.getAttribute('data-api') || (card.parentElement && card.parentElement.getAttribute('data-save-api')) || '';
                  if (apiTpl) {
                    var restUrl = basePrefix + apiTpl.replace(/\{id\}/g, encodeURIComponent(docId));
                    var restMethod = (targetTrigger.getAttribute('data-method') || card.getAttribute('data-method') || (docId ? 'PUT' : 'POST')).toUpperCase();
                    var _siso = window.__danpheSiso;
                    var saveHdrs = Object.assign({}, _hdrs, _siso ? { 'Content-Type': 'text/x-siso; charset=utf-8', 'Accept': 'text/x-siso, application/json, */*', 'X-Danphe-Wire': 'siso' } : {});
                    var savePayload = Object.keys(namedValues).length ? namedValues : (Object.keys(formValues).length ? formValues : rxValues);
                    fetch(restUrl, { method: restMethod, headers: saveHdrs, body: _siso ? _siso.encode(savePayload) : JSON.stringify(savePayload) })
                      .then(function(r){ return r.text().then(function(t){ var d = (_siso && _siso.isWire(t)) ? _siso.decode(t) : (t ? JSON.parse(t) : { ok: r.ok }); return { ok: r.ok && (!d || d.ok !== false), data: d }; }).catch(function(){ return { ok: r.ok, data: { ok: r.ok } }; }); })
                      .then(function(wrap){
                        if (wrap.ok) applySaveToCard();
                        else handleSaveFailure((wrap.data && (wrap.data.error || wrap.data.message)) || 'Save rejected');
                        try { card.dispatchEvent(new CustomEvent('danphe:flip-saved', { bubbles: true, detail: { target: tVal, col: col, id: docId, payload: namedValues, response: wrap.data, ok: wrap.ok } })); } catch(_) {}
                      })
                      .catch(function(err){ handleSaveFailure((err && err.message) || 'Network error'); });
                  } else if ((cardEntity || card.hasAttribute('data-siso')) && typeof window.__danpheSisoEntityMutation === 'function') {
                    var sisoSavePayload = Object.keys(namedValues).length ? namedValues : (Object.keys(formValues).length ? formValues : rxValues);
                    window.__danpheSisoEntityMutation(docId ? 'PATCH' : 'PUT', col, docId, sisoSavePayload, card)
                      .then(function(resData){
                        var ok = !!(resData && resData.ok !== false);
                        if (ok) applySaveToCard();
                        else handleSaveFailure((resData && (resData.error || resData.message)) || 'Save rejected');
                        try { card.dispatchEvent(new CustomEvent('danphe:flip-saved', { bubbles: true, detail: { target: tVal, col: col, id: docId, payload: namedValues, response: resData, ok: ok } })); } catch(_) {}
                      })
                      .catch(function(err){ handleSaveFailure((err && err.message) || 'Network error'); });
                  } else {
                    try {
                      fetch('/action', {
                        method: 'POST',
                        headers: _hdrs,
                        body: JSON.stringify({ action: 'target:save:' + col + ':' + docId, value: docId, values: Object.assign({}, formValues, namedValues, rxValues) })
                      }).then(function(r){ return r.json().catch(function(){ return { ok: r.ok }; }).then(function(d){ return { ok: r.ok && (!d || d.ok !== false), data: d }; }); })
                        .then(function(wrap){
                          if (wrap.ok) applySaveToCard();
                          else handleSaveFailure((wrap.data && (wrap.data.error || wrap.data.message)) || 'Save rejected');
                          try { card.dispatchEvent(new CustomEvent('danphe:flip-saved', { bubbles: true, detail: { target: tVal, col: col, id: docId, payload: namedValues, response: wrap.data, ok: wrap.ok } })); } catch(_) {}
                        })
                        .catch(function(err){ handleSaveFailure((err && err.message) || 'Network error'); });
                    } catch(e) { handleSaveFailure(e && e.message); }
                  }
                  return;
                }

                if (tVal === 'delete') {
                  e.preventDefault();
                  e.stopPropagation();
                  var skipConfirm = targetTrigger.hasAttribute('data-no-confirm');
                  if (skipConfirm || confirm('Delete this item?')) {
                    var removed = false;
                    var doRemove = function() {
                      if (removed) return;
                      removed = true;
                      card.classList.remove('flipped');
                      card.style.transition = 'all 0.25s ease';
                      card.style.opacity = '0';
                      card.style.transform = 'scale(0.95)';
                      setTimeout(function() { card.remove(); }, 250);
                    };
                    var handleDelFailure = function(msg) {
                      state.alert_msg = msg || 'Delete failed';
                      updateDOM();
                      console.warn('[FlipCard] delete failed:', msg);
                    };
                    var delTpl = targetTrigger.getAttribute('data-api') || card.getAttribute('data-del-api') || '';
                    if (delTpl) {
                      fetch(basePrefix + delTpl.replace(/\{id\}/g, encodeURIComponent(docId)), { method: 'DELETE', headers: _hdrs })
                        .then(function(r){
                          if (r.ok) doRemove();
                          else handleDelFailure('Delete rejected (' + r.status + ')');
                          try { document.dispatchEvent(new CustomEvent('danphe:flip-saved', { detail: { target: 'delete', col: col, id: docId, ok: r.ok } })); } catch(_) {}
                        })
                        .catch(function(err){ handleDelFailure((err && err.message) || 'Network error'); });
                    } else if ((cardEntity || card.hasAttribute('data-siso')) && typeof window.__danpheSisoEntityMutation === 'function') {
                      window.__danpheSisoEntityMutation('DEL', col, docId, {}, card)
                        .then(function(r){
                          var ok = !!(r && r.ok !== false);
                          if (ok) doRemove();
                          else handleDelFailure((r && (r.error || r.message)) || 'Delete rejected');
                          try { document.dispatchEvent(new CustomEvent('danphe:flip-saved', { detail: { target: 'delete', col: col, id: docId, ok: ok } })); } catch(_) {}
                        })
                        .catch(function(err){ handleDelFailure((err && err.message) || 'Network error'); });
                    } else {
                      try {
                        fetch('/action', {
                          method: 'POST',
                          headers: _hdrs,
                          body: JSON.stringify({ action: 'target:delete:' + col + ':' + docId, value: docId })
                        }).then(function(r){
                          if (r.ok) doRemove();
                          else handleDelFailure('Delete rejected (' + r.status + ')');
                          try { document.dispatchEvent(new CustomEvent('danphe:flip-saved', { detail: { target: 'delete', col: col, id: docId, ok: r.ok } })); } catch(_) {}
                        }).catch(function(err){ handleDelFailure((err && err.message) || 'Network error'); });
                      } catch(e) { handleDelFailure(e && e.message); }
                    }
                  }
                  return;
                }
              }
            }
          }

          var btn = e.target.closest('[data-action]:not(form):not([data-action^="key:"]), [action]:not(form):not([action^="key:"]), [data-mov], button[data-tx], a[data-tx], [role="button"][data-tx]');
          if (!btn) return;
          var movEl = btn.hasAttribute('data-mov') ? btn : btn.closest('[data-mov]');
          var rawMov = movEl ? movEl.getAttribute('data-mov') : null;
          if (rawMov) {
            try {
              var movList = JSON.parse(rawMov);
              var rowHost = movEl.closest('[data-row-json]') || movEl;
              var rowObj = rowHost._titanRow || (rowHost.getAttribute('data-row-json') ? JSON.parse(rowHost.getAttribute('data-row-json')) : null);
              if (rowObj && Array.isArray(movList)) {
                movList.forEach(function(m) {
                  var srcs = String(m.src || '').split('|');
                  var picked = '';
                  for (var si = 0; si < srcs.length; si++) {
                    var sk = srcs[si].trim();
                    if (sk && rowObj[sk] !== undefined && rowObj[sk] !== null && String(rowObj[sk]).trim() !== '') {
                      picked = String(rowObj[sk]);
                      break;
                    }
                  }
                  var finalVal = picked !== '' ? picked : (String(m.key || '').toLowerCase().includes('img') ? '/assets/default_profile.jpg' : '--');
                  if (m.key) {
                    state[m.key] = finalVal;
                    state['bus:' + m.key] = finalVal;
                    notifyStateListeners(m.key, finalVal);
                    if ((m.key === 'deviceInfo::id' || m.key === 'deviceInfo.id') && window.__danpheSelfNodeId) {
                      var isSelfNode = String(finalVal) === String(window.__danpheSelfNodeId) ? 1 : 0;
                      state['role::isSelf'] = isSelfNode;
                      state['bus:role::isSelf'] = isSelfNode;
                    }
                  }
                  if (m.reg !== null && m.reg !== undefined && picked !== '') {
                    var rSlot = m.slot || 0;
                    state[m.reg + ':' + rSlot] = picked;
                    if (rSlot === 0) { state[m.reg] = picked; state['bus:' + m.reg] = picked; }
                    postAction('tx:' + m.reg + ':' + rSlot, picked);
                  }
                });
                updateDOM();
              }
            } catch(_) {}
          }
          var dualMeta = btn.getAttribute('data-tx-meta');
          if (dualMeta) {
            dualMeta.split(';').forEach(function(pair) {
              var eq = pair.indexOf('=');
              if (eq > 0) {
                var mk = pair.slice(0, eq).trim(), mv = pair.slice(eq + 1).trim();
                state[mk] = mv; state['bus:' + mk] = mv;
                notifyStateListeners(mk, mv);
              }
            });
          }
          var fullAction = btn.getAttribute('data-action') || btn.getAttribute('action');
          if (!fullAction && btn.hasAttribute('data-tx')) {
            var dTx = btn.getAttribute('data-tx');
            var dTxVal = btn.getAttribute('data-tx-val') || btn.getAttribute('tx-value');
            fullAction = (dTxVal !== null && dTxVal !== undefined) ? ('bus:write:' + dTx + ':' + dTxVal) : ('bus:' + dTx);
          }
          if (fullAction) {
            var navTxVal = btn.getAttribute('data-tx-val');
            if (navTxVal === null) navTxVal = btn.getAttribute('tx-value');
            var navTxReg = btn.getAttribute('data-route-tx') || btn.getAttribute('data-tx');
            if (navTxReg && navTxVal !== null) {
              state[String(navTxReg)] = String(navTxVal);
              state['bus:' + navTxReg] = String(navTxVal);
              var navTxKey = btn.getAttribute('data-tx') || '';
              if (navTxKey) state[navTxKey] = String(navTxVal);
              updateDOM();
            }
          }
          if (!fullAction) return;
          e.preventDefault();
          var triggerTxVal = btn.getAttribute('data-tx-val');
          if (triggerTxVal === null) triggerTxVal = btn.getAttribute('tx-value');
          var triggerValues = collectInputValues(btn);

          function executeSingleAction(action) {
            if (!action) return;
            var actionStr = String(action).trim();
            var lowerAct = actionStr.toLowerCase();

            // Semicolon or pipe separated composite actions (e.g. tx:1856:1:1|tx:1856:8:1)
            if (actionStr.includes(';') || actionStr.includes('|')) {
              var subs = actionStr.split(/[;|]/).map(function(s) { return s.trim(); }).filter(Boolean);
              subs.forEach(function(sub) { executeSingleAction(sub); });
              return;
            }

            // Official 16-Bit Register Dispatcher (SSOT: TitanRegisters.js)
            function dispatchRegister(reg, slot, targetVal, rawActionStr) {
              var numVal = (targetVal !== null && targetVal !== undefined && targetVal !== '' && !isNaN(Number(targetVal))) ? Number(targetVal) : targetVal;

              // 0x0001 SYS_POWER (2 = toggle, 0/1 = set)
              if (reg === 0x0001) {
                var nextPow = (numVal === 2 || numVal === undefined) ? ((state.power !== undefined ? state.power : 1) ? 0 : 1) : (numVal ? 1 : 0);
                state.power = nextPow;
                state[reg] = nextPow;
                notifyStateListeners(String(reg), nextPow);
                updateDOM();
                return true;
              }

              // 0x0005 SYS_AUTH_ROLE (0 = logout / clear session)
              if (reg === 0x0005 && numVal === 0) {
                state[0x0003] = '';
                state[0x0005] = 0;
                state['user.role'] = '';
                notifyStateListeners(String(reg), 0);
                updateDOM();
                postAction(rawActionStr, 0, triggerValues);
                return true;
              }

              // 0x000C SYS_THEME_MODE (0=system, 1=light, 2=dark, 3=toggle)
              if (reg === 0x000C) {
                var curTheme = state.theme === 'light' ? 'light' : 'dark';
                var nextTheme = numVal === 1 ? 'light' : (numVal === 2 ? 'dark' : (numVal === 0 ? 'system' : (curTheme === 'dark' ? 'light' : 'dark')));
                state.theme = nextTheme;
                state[reg] = nextTheme === 'light' ? 1 : (nextTheme === 'dark' ? 2 : 0);
                document.documentElement.classList.toggle('dark', nextTheme === 'dark');
                document.body.classList.toggle('dark', nextTheme === 'dark');
                notifyStateListeners(String(reg), state[reg]);
                updateDOM();
                return true;
              }

              // 0x00A2 REG_DEV_DEVICES (Live LAN Device Discovery -> <list>)
              if (reg === 0x00A2) {
                fetch('/dolphin/server').then(function(r) { return r.json(); }).then(function(info) {
                  var rows = [];
                  if (info && Array.isArray(info.ips)) {
                    info.ips.forEach(function(ip) {
                      rows.push({ name: 'DanpheHost (' + ip + ')', subtitle: ip + ' · TCP', status: 'ONLINE' });
                      rows.push({ name: 'HTTP (' + ip + ':' + (info.httpPort || 9090) + ')', subtitle: ip + ' · HTTP', status: 'ONLINE' });
                    });
                  }
                  if (info && Array.isArray(info.devices)) {
                    info.devices.forEach(function(d) {
                      rows.push({ name: 'Device ' + (d.id || ''), subtitle: String(d.addr || '').replace(/^::ffff:/, '') + ' · ' + (d.screen || 'Home'), status: 'ONLINE' });
                    });
                  }
                  var rxKey = btn.getAttribute('data-rx') || btn.getAttribute('rx') || '';
                  var targetList = rxKey ? document.querySelector('div[data-rx="' + rxKey + '"], div[rx="' + rxKey + '"], list[data-rx="' + rxKey + '"], list[rx="' + rxKey + '"]') : null;
                  if (!targetList) {
                    var scope = btn.closest('[data-page], [page]') || document.body;
                    targetList = scope.querySelector('[data-collection], list');
                  }
                  if (targetList) {
                    targetList.removeAttribute('tb-text');
                    if (!targetList.hasAttribute('data-row-tpl')) targetList.setAttribute('data-row-tpl', targetList.innerHTML);
                    var tpl = targetList.getAttribute('data-row-tpl') || '';
                    targetList.innerHTML = rows.map(function(row) {
                      var wrap = document.createElement('div');
                      wrap.innerHTML = tpl;
                      wrap.querySelectorAll('[data-action^="key:"], [action^="key:"]').forEach(function(el) {
                        var k = (el.getAttribute('data-action') || el.getAttribute('action') || '').slice(4).trim().toLowerCase();
                        if (row[k] !== undefined) el.textContent = String(row[k]);
                      });
                      return wrap.innerHTML;
                    }).join('');
                  }
                }).catch(function() {});
                return true;
              }

              // 0x00A0 REG_DEVICE_INFO (Device Identity Slots)
              if (reg === 0x00A0) {
                fetch('/dolphin/server').then(function(r) { return r.json(); }).then(function(info) {
                  var ip = (info && Array.isArray(info.ips) && info.ips[0]) ? info.ips[0] : (window.location.hostname || '127.0.0.1');
                  var devId = (info && Array.isArray(info.devices) && info.devices[0] && info.devices[0].id) ? info.devices[0].id : 'web-admin';
                  var ua = String(navigator.userAgent || '');
                  var model = (ua.indexOf('Windows') >= 0 ? 'Windows' : (ua.indexOf('Mac') >= 0 ? 'macOS' : (ua.indexOf('Linux') >= 0 ? 'Linux' : 'Browser'))) + ' Web Admin';
                  var rxBase = (btn.getAttribute('data-rx') || btn.getAttribute('rx') || 'devInfo').split('::')[0].split('.')[0];
                  var slots = { id: devId, ip: ip, ispIp: ip, model: model, username: 'Web Admin (' + ip + ')', status: 'ONLINE' };
                  Object.keys(slots).forEach(function(k) {
                    var key1 = rxBase + '::' + k;
                    var key2 = rxBase + '.' + k;
                    state[key1] = slots[k];
                    state[key2] = slots[k];
                    document.querySelectorAll('[data-rx="' + key1 + '"], [rx="' + key1 + '"], [data-rx="' + key2 + '"], [rx="' + key2 + '"]').forEach(function(el) {
                      el.textContent = slots[k];
                    });
                  });
                }).catch(function() {});
                return true;
              }

              // 0x00EF TARGET_BATCH (1=delete, 2=cancel/clear, 3=all, 4=download, 5=share)
              if (reg === 0x00EF) {
                var resetBulkChrome = function() {
                  document.querySelectorAll('.titan-selected').forEach(function(el) { el.classList.remove('titan-selected'); });
                  document.querySelectorAll('appbar.flipped, tabbar.flipped, .titan-flipcard.flipped, flip-card.flipped').forEach(function(el) { el.classList.remove('flipped'); });
                  state.bulkSelected = [];
                  updateDOM();
                };
                if (numVal === 2) { resetBulkChrome(); return true; }
                if (numVal === 1) {
                  if (!btn.hasAttribute('data-no-confirm') && !confirm('Delete selected item(s)?')) return true;
                  postAction(rawActionStr, numVal, triggerValues);
                  resetBulkChrome();
                  return true;
                }
                if (numVal === 4 || numVal === 5) {
                  postAction(rawActionStr, numVal, triggerValues);
                  resetBulkChrome();
                  return true;
                }
                return true;
              }

              // 0x0201 - 0x0203 Starter Counter Registers
              if (reg === 0x0201 || reg === 0x0202 || reg === 0x0203) {
                var curCnt = parseInt(state['counter::value'] !== undefined ? state['counter::value'] : (state['512'] !== undefined ? state['512'] : (state.counter || 0)), 10);
                var nextCnt = reg === 0x0201 ? ((isNaN(curCnt) ? 0 : curCnt) + 1) : (reg === 0x0202 ? Math.max(0, (isNaN(curCnt) ? 0 : curCnt) - 1) : 0);
                state['counter::value'] = nextCnt;
                state['512'] = nextCnt;
                state['0x200'] = nextCnt;
                state.counter = nextCnt;
                notifyStateListeners('512', nextCnt);
                updateDOM();
                return true;
              }

              // 0x0500 REG_NAV_CTRL (slot=0, val=2 POP / back)
              if (reg === 0x0500 && slot === 0 && numVal === 2) {
                if (typeof window !== 'undefined' && window.history) window.history.back();
                return true;
              }

              // 0x0520 REG_MODAL_CTRL (0=close, 1=open, 2=toggle)
              if (reg === 0x0520) {
                var nextModal = numVal === 2 ? (state[reg] ? 0 : 1) : (numVal ? 1 : 0);
                state[reg] = nextModal;
                state['bus:' + reg] = nextModal;
                notifyStateListeners(String(reg), nextModal);
                updateDOM();
                return true;
              }

              // 0x0560 - 0x0563 drawer.* (right/bottom/top/left: 0=close, 1=open, 2=toggle)
              if (reg >= 0x0560 && reg <= 0x0563) {
                var drawerKey = reg + ':' + (slot || 0);
                var curOpen = !!(state[drawerKey] || (reg === 0x0563 && state.drawerOpen));
                var nextOpen = numVal === 2 ? !curOpen : !!numVal;
                state[drawerKey] = nextOpen ? 1 : 0;
                state[reg] = nextOpen ? 1 : 0;
                if (reg === 0x0563) {
                  state.drawerOpen = nextOpen;
                  state['drawer'] = nextOpen ? 'open' : 'closed';
                }
                notifyStateListeners(String(reg), nextOpen ? 1 : 0);
                updateDOM();
                return true;
              }

              // 0x5001 REG_TIMER_PULSE_MS: slot 3 = Analog Wave Loop (0=stop, 1=ramp, 2=pingpong, 3=sine)
              if (reg === 0x5001) {
                window.__titanWave = window.__titanWave || { mode: 0, targetReg: 0x4102, periodMs: 1200, min: 0, max: 255, raf: 0, ticks: 0 };
                var wv = window.__titanWave;
                if (slot === 4 && numVal >= 0x4000 && numVal <= 0x44FF) { wv.targetReg = numVal; return true; }
                if (slot === 5 && numVal >= 50) { wv.periodMs = numVal; return true; }
                if (slot === 6) { wv.min = Math.max(0, Math.min(255, Number(numVal) | 0)); return true; }
                if (slot === 7) { wv.max = Math.max(0, Math.min(255, Number(numVal) | 0)); return true; }
                if (slot === 3) {
                  wv.mode = Number(numVal) | 0;
                  if (wv.raf) { cancelAnimationFrame(wv.raf); wv.raf = 0; }
                  if (wv.mode >= 1 && wv.mode <= 3) {
                    var startT = performance.now();
                    var stepWave = function(now) {
                      if (!wv.mode) return;
                      var t = ((now - startT) % wv.periodMs) / wv.periodMs;
                      var norm = wv.mode === 1 ? t : (wv.mode === 2 ? (t < 0.5 ? t * 2 : (1 - t) * 2) : (0.5 - 0.5 * Math.cos(t * 2 * Math.PI)));
                      var bv = Math.max(0, Math.min(255, Math.round(wv.min + (wv.max - wv.min) * norm)));
                      wv.ticks++;
                      state[0x5101] = wv.ticks;
                      dispatchRegister(wv.targetReg, 0, bv, 'bus:analog:' + wv.targetReg + ':' + bv);
                      wv.raf = requestAnimationFrame(stepWave);
                    };
                    wv.raf = requestAnimationFrame(stepWave);
                  }
                  return true;
                }
              }

              // 0x0740 (1856) Universal Media Engine (Live Web Audio / Video Call via WebRTC)
              if (reg === 0x0740) {
                if (window.__danpheWebRtc) {
                  if (slot === 1) {
                    if (numVal === 1) window.__danpheWebRtc.startCall(false);
                    else if (numVal === 3) window.__danpheWebRtc.startCall(true);
                    else if (numVal === 2) window.__danpheWebRtc.endCall();
                  } else if (slot === 4) {
                    window.__danpheWebRtc.toggleMute();
                  }
                }
                var mVals = Object.assign({}, triggerValues || {});
                var uName = state['deviceInfo::username'] || state['deviceInfo.username'] || '';
                var cExt = state['call::calleeExt'] || state['call.calleeExt'] || '';
                if (uName) { mVals['deviceInfo::username'] = uName; mVals['deviceInfo.username'] = uName; }
                if (cExt) { mVals['call::calleeExt'] = cExt; mVals['call.calleeExt'] = cExt; }
                postAction(rawActionStr, numVal, mVals);
                return true;
              }

              // 0x4000 - 0x44FF Titan-Bus Analog Byte Channels (UINT8 0..255 clamped)
              if (reg >= 0x4000 && reg <= 0x44FF) {
                var aVal = isNaN(Number(numVal)) ? 0 : Math.max(0, Math.min(255, Number(numVal) | 0));
                state[reg] = aVal;
                state['bus:' + reg] = aVal;
                document.documentElement.style.setProperty('--titan-analog-' + reg, String(aVal));
                document.documentElement.style.setProperty('--titan-analog-' + reg + '-pct', (aVal / 255).toFixed(3));
                document.querySelectorAll('input[type="range"][data-tx="' + reg + '"], input[type="range"][tx="' + reg + '"]').forEach(function(sl) { sl.value = String(aVal); });
                notifyStateListeners(String(reg), aVal);
                updateDOM();
                return true;
              }

              return false;
            }

            // 0. Media Engine & Dialpad fast-path (must run BEFORE generic :: slot return!)
            var preNormAct = lowerAct.replace(/::/g, '.');
            if (preNormAct === 'media.mute' && window.__danpheWebRtc) {
              window.__danpheWebRtc.toggleMute();
              postAction(actionStr, triggerTxVal, triggerValues);
              return;
            }
            if (preNormAct === 'media.ctrl') {
              if (window.__danpheWebRtc) {
                if (String(triggerTxVal) === '2') {
                  window.__danpheWebRtc.endCall();
                  state['media::ring'] = 0; state['media.ring'] = 0; state['1856:7'] = 0;
                } else if (String(triggerTxVal) === '1') {
                  window.__danpheWebRtc.startCall(false);
                } else if (String(triggerTxVal) === '3') {
                  window.__danpheWebRtc.startCall(true);
                }
              }
              updateDOM();
              postAction(actionStr, triggerTxVal, triggerValues);
              return;
            }

            // 1. Universal Navigation and Slot Action Handler
            if (lowerAct.startsWith('nav::') || lowerAct.startsWith('nav:') || lowerAct.startsWith('tab:') || lowerAct.startsWith('nav.to:') || lowerAct.startsWith('app:nav:')) {
              var screenName = actionStr.indexOf('::') !== -1
                ? actionStr.split('::').slice(1).join('::').trim()
                : actionStr.split(':').slice(1).join(':').trim();
              if (screenName) {
                var routeVal = screenMap[screenName.toLowerCase()] !== undefined ? screenMap[screenName.toLowerCase()] : screenName;
                state['10'] = routeVal;
                state['bus:10'] = routeVal;
                state['nav'] = screenName.toLowerCase();
                state['nav::current'] = screenName.toLowerCase();
                state['currentScreen'] = screenName;
                state.activeNav = screenName;
                state.activeTab = screenName;

                // 🌐 Two-Way HTML5 History URL Path Sync (/settings, /about, /home)
                if (typeof window !== 'undefined' && window.history && window.history.pushState) {
                  var targetUrl = basePrefix + (screenName.toLowerCase() === 'home' ? '/' : '/' + screenName.toLowerCase());
                  if (window.location.pathname !== targetUrl) {
                    window.history.pushState(null, '', targetUrl);
                  }
                }

                updateDOM();
                postAction(actionStr, triggerTxVal);
                return;
              }
            }

            // 1b. Universal Nested Namespace Slot Selector (only mutate URL when a nested page viewport exists)
            if (actionStr.indexOf('::') !== -1 && !actionStr.includes('inc') && !actionStr.includes('dec') && !actionStr.includes('reset') && !actionStr.includes('save') && !actionStr.includes('toggle')) {
              var nParts = actionStr.split('::');
              var pName = nParts[0].trim().toLowerCase();
              var subName = nParts[1].trim().toLowerCase();
              if (pName && subName) {
                var isRouteSlot = !!document.querySelector('[page="' + pName + '::' + subName + '"], [data-page="' + pName + '::' + subName + '"]');
                if (isRouteSlot || pName === 'theme') {
                  state[pName] = subName;
                  state[pName + '::current'] = subName;
                  if (isRouteSlot && typeof window !== 'undefined' && window.history && window.history.pushState) {
                    var nestedUrl = basePrefix + '/' + pName + '/' + subName;
                    if (window.location.pathname !== nestedUrl) {
                      window.history.pushState(null, '', nestedUrl);
                    }
                  }
                  updateDOM();
                }
                postAction(actionStr, triggerTxVal, triggerValues);
                return;
              }
            }

            // 2. Direct Official 16-Bit Hardware Bus Actions
            // Supports: bus:analog:<reg>:<0..255>, bus:<reg>:<slot>:<val>, tx:<reg>:<slot>:<val>, bus:write:<reg>:<val>, bus:<reg>:<val>, bus:<reg>
            if (lowerAct.startsWith('bus:') || lowerAct.startsWith('tx:') || !isNaN(Number(actionStr))) {
              var parts = (lowerAct.startsWith('bus:') || lowerAct.startsWith('tx:')) ? actionStr.split(':') : ['bus', actionStr];
              var mode = parts[1] ? parts[1].toLowerCase() : '';
              var isWrite = (mode === 'write' || mode === 'analog');
              var regStr = isWrite ? (parts[2] || '') : (parts[1] || '');
              var slotNum = 0;
              var explicitValStr;
              if (!isWrite && parts.length >= 4) {
                slotNum = parseInt(parts[2], 10) || 0;
                explicitValStr = parts[3];
              } else {
                explicitValStr = isWrite ? parts[3] : parts[2];
              }
              var reg = (regStr.startsWith('0x') || regStr.startsWith('0X')) ? parseInt(regStr, 16) : parseInt(regStr, 10);
              if (!isNaN(reg)) {
                var targetVal = explicitValStr !== undefined ? explicitValStr : triggerTxVal;
                if (dispatchRegister(reg, slotNum, targetVal, actionStr)) {
                  return;
                }
                if (targetVal !== null && targetVal !== undefined && targetVal !== '') {
                  var numTarget = !isNaN(Number(targetVal)) ? Number(targetVal) : targetVal;
                  if (slotNum > 0) {
                    state[reg + ':' + slotNum] = numTarget;
                  } else {
                    state[reg] = numTarget;
                    state['bus:' + reg] = numTarget;
                  }
                  if (reg === 10) {
                    var matchedScreen = Object.keys(screenMap).find(function(k) { return String(screenMap[k]) === String(numTarget); });
                    if (matchedScreen) {
                      state['nav'] = matchedScreen;
                      state['nav::current'] = matchedScreen;
                      state['currentScreen'] = matchedScreen;
                      state.activeNav = matchedScreen;
                    } else {
                      state['nav'] = String(numTarget);
                      state['nav::current'] = String(numTarget);
                    }
                    if (typeof window !== 'undefined' && window.history && window.history.pushState) {
                      var urlPart = basePrefix + (matchedScreen ? (matchedScreen === 'home' ? '/' : '/' + matchedScreen) : ('/' + String(numTarget)));
                      if (window.location.pathname !== urlPart) window.history.pushState(null, '', urlPart);
                    }
                  }
                } else {
                  var cur = state[reg] !== undefined ? state[reg] : 0;
                  state[reg] = cur == 0 ? 1 : 0;
                }
                notifyStateListeners(String(reg), state[reg]);
                updateDOM();
                postAction(actionStr, targetVal !== undefined ? targetVal : triggerTxVal, triggerValues);
                return;
              }
            }

            // Universal Action Forwarder to Backend Server (app.logic.js)
            var normAct = lowerAct.replace(/::/g, '.');
            if (lowerAct.startsWith('dial:')) {
              var dKey = actionStr.slice(5).trim();
              var curDial = String(state['call::calleeExt'] || state['call.calleeExt'] || '');
              var nextDial = dKey.toLowerCase() === 'del' ? curDial.slice(0, -1) : (curDial + dKey);
              state['call::calleeExt'] = nextDial;
              state['call.calleeExt'] = nextDial;
              state['bus:call::calleeExt'] = nextDial;
              updateDOM();
              return;
            }
            if (normAct === 'media.mute' && window.__danpheWebRtc) {
              window.__danpheWebRtc.toggleMute();
              return;
            }
            if (normAct === 'media.ctrl' && String(triggerTxVal) === '2' && window.__danpheWebRtc) {
              window.__danpheWebRtc.endCall();
            }
            if (normAct === 'p2p.send' || lowerAct === 'bus:945:4' || lowerAct === 'tx:945:4') {
              var sendVals = Object.assign({}, triggerValues || {});
              var liveText = sendVals['p2p::payload'] || sendVals['p2p.payload'] || state['p2p::payload'] || state['p2p.payload'] || '';
              if (!liveText) {
                var activePage = btn.closest('[data-page], [page]') || document;
                var inpEl = activePage.querySelector('input[data-tx="p2p::payload"], input[tx="p2p::payload"], input[data-tx="p2p.payload"], input[tx="p2p.payload"]');
                if (inpEl && inpEl.value) liveText = inpEl.value;
              }
              if (liveText) {
                sendVals['p2p::payload'] = liveText;
                sendVals['p2p.payload'] = liveText;
                sendVals['p2p::group'] = state['p2p::group'] || state['p2p.group'] || state['group::name'] || state['group.name'] || '';
                state['p2p::payload'] = '';
                state['p2p.payload'] = '';
                document.querySelectorAll('input[data-tx="p2p::payload"], input[tx="p2p::payload"], input[data-tx="p2p.payload"], input[tx="p2p.payload"]').forEach(function(inp) { inp.value = ''; });
              }
              postAction(actionStr, triggerTxVal, sendVals);
              return;
            }
            postAction(actionStr, triggerTxVal, triggerValues);
          }

          executeSingleAction(fullAction);
        });

        // Forward live input/range slider events directly onto Official 16-Bit Registers (Zero onChange!)
        document.addEventListener('input', function(e) {
          var el = e.target;
          if (!el) return;
          var txAttr = el.getAttribute('data-tx') || el.getAttribute('tx') || '';
          var act = el.getAttribute('data-action') || el.getAttribute('action') || '';
          if (txAttr) {
            state[txAttr] = el.value;
            state['bus:' + txAttr] = el.value;
          }
          var regStr = txAttr;
          if (!regStr && act.toLowerCase().startsWith('bus:')) {
            var p = act.split(':');
            regStr = (p[1] === 'write' || p[1] === 'analog') ? (p[2] || '') : (p[1] || '');
          }
          var regNum = (regStr.startsWith('0x') || regStr.startsWith('0X')) ? parseInt(regStr, 16) : parseInt(regStr, 10);
          if (!isNaN(regNum) && regNum >= 0x4000 && regNum <= 0x44FF) {
            var aVal = Math.max(0, Math.min(255, Number(el.value) | 0));
            var pct = (aVal / 255).toFixed(3);
            state[regNum] = aVal;
            state['bus:' + regNum] = aVal;
            document.documentElement.style.setProperty('--titan-analog-' + regNum, String(aVal));
            document.documentElement.style.setProperty('--titan-analog-' + regNum + '-pct', pct);
            notifyStateListeners(String(regNum), aVal);
            updateDOM();
          }
          if (act) {
            postAction(act, el.value);
          }
        });

        // 📡 Universal 0x0740 WebRTC Audio/Video Engine (Browser Mic/Camera + SSE Signalling)
        window.__danpheWebRtc = (function() {
          var clientId = 'web_' + Math.random().toString(36).slice(2, 8);
          var pc = null, localStream = null, muted = false;
          function attachStream(selector, stream, isMuted) {
            document.querySelectorAll(selector).forEach(function(v) {
              if (v.tagName !== 'VIDEO' && v.tagName !== 'AUDIO') return;
              v.srcObject = stream;
              v.autoplay = true;
              v.playsInline = true;
              if (isMuted) v.muted = true;
              try { v.play().catch(function() {}); } catch(_) {}
            });
          }
          function ensurePc() {
            if (pc) return pc;
            if (typeof RTCPeerConnection === 'undefined') return null;
            pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
            pc.onicecandidate = function(ev) {
              if (ev.candidate) postAction('webrtc:ice', ev.candidate, { clientId: clientId });
            };
            pc.ontrack = function(ev) {
              if (ev.streams && ev.streams[0]) {
                attachStream('video[data-rx="videoOut.surface"], video[rx="videoOut.surface"], video[data-rx="1858"]', ev.streams[0], false);
              }
            };
            return pc;
          }
          function startCall(withVideo) {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
            navigator.mediaDevices.getUserMedia({ audio: true, video: !!withVideo }).then(function(stream) {
              localStream = stream;
              muted = false;
              if (withVideo) attachStream('video[data-rx="videoIn.surface"], video[rx="videoIn.surface"], video[data-rx="1857"]', stream, true);
              var conn = ensurePc();
              if (!conn) return;
              stream.getTracks().forEach(function(t) { conn.addTrack(t, stream); });
              return conn.createOffer().then(function(offer) {
                return conn.setLocalDescription(offer).then(function() {
                  postAction('webrtc:offer', { sdp: offer, withVideo: !!withVideo }, { clientId: clientId });
                });
              });
            }).catch(function(err) {
              console.warn('[Danphe WebRTC] Media permission/device unavailable:', err && err.message);
            });
          }
          function handleSignal(msg) {
            if (!msg || msg.from === clientId) return;
            if (msg.kind === 'hangup') { endCall(true); return; }
            if (msg.kind === 'offer' && msg.payload && msg.payload.sdp) {
              var withVideo = !!msg.payload.withVideo;
              var conn = ensurePc();
              if (!conn) return;
              var mediaP = (navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
                ? navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo }).catch(function() { return null; })
                : Promise.resolve(null);
              mediaP.then(function(stream) {
                if (stream) {
                  localStream = stream;
                  if (withVideo) attachStream('video[data-rx="videoIn.surface"], video[rx="videoIn.surface"], video[data-rx="1857"]', stream, true);
                  stream.getTracks().forEach(function(t) { conn.addTrack(t, stream); });
                }
                return conn.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp));
              }).then(function() { return conn.createAnswer(); }).then(function(ans) {
                return conn.setLocalDescription(ans).then(function() {
                  postAction('webrtc:answer', { sdp: ans }, { clientId: clientId });
                });
              }).catch(function() {});
            } else if (msg.kind === 'answer' && pc && msg.payload && msg.payload.sdp) {
              pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp)).catch(function() {});
            } else if (msg.kind === 'ice' && pc && msg.payload) {
              pc.addIceCandidate(new RTCIceCandidate(msg.payload)).catch(function() {});
            }
          }
          function toggleMute() {
            muted = !muted;
            if (localStream) localStream.getAudioTracks().forEach(function(t) { t.enabled = !muted; });
          }
          function endCall(silent) {
            if (localStream) { localStream.getTracks().forEach(function(t) { t.stop(); }); localStream = null; }
            if (pc) { try { pc.close(); } catch(_) {} pc = null; }
            if (!silent) postAction('webrtc:hangup', 1, { clientId: clientId });
          }
          return { startCall: startCall, handleSignal: handleSignal, toggleMute: toggleMute, endCall: endCall };
        })();

        // 🔌 Optional Standalone Web Bridge SSE (e.g. data-web-bridge="http://localhost:9095")
        (function() {
          var bridgeHost = document.querySelector('[data-web-bridge]');
          if (!bridgeHost || typeof EventSource === 'undefined') return;
          var rawBridge = bridgeHost.getAttribute('data-web-bridge') || '';
          if (!rawBridge) return;
          var bridgeUrl = rawBridge.replace('{host}', window.location.hostname);
          window.__danpheBridgeBase = bridgeUrl;
          try {
            var bsse = new EventSource(bridgeUrl + '/events');
            bsse.onmessage = function(ev) {
              try {
                var msg = JSON.parse(ev.data);
                if (msg.type === 'webrtc' && window.__danpheWebRtc) {
                  window.__danpheWebRtc.handleSignal(msg);
                } else if (msg.type === 'patch' && msg.key) {
                  if (msg.key === 'web_node_self' && msg.value && msg.value._id) {
                    window.__danpheSelfNodeId = String(msg.value._id);
                    var curList = Array.isArray(state.device_info) ? state.device_info.slice() : [];
                    var idx = curList.findIndex(function(d) { return String(d._id || d.deviceId) === String(msg.value._id); });
                    if (idx >= 0) curList[idx] = msg.value;
                    else curList.unshift(msg.value);
                    state.device_info = curList;
                    state['bus:device_info'] = curList;
                    updateDOM();
                    return;
                  }
                  state[msg.key] = msg.value;
                  state['bus:' + msg.key] = msg.value;
                  updateDOM();
                  notifyStateListeners(msg.key, msg.value);
                }
              } catch(_) {}
            };
          } catch(_) {}
        })();

        // ⚡ Live SSE Reactive Subscriber (Real-Time Zero-Reload Register & State Updates)
        if (sseEndpoint && typeof EventSource !== 'undefined') {
          try {
            var sse = new EventSource(sseEndpoint);
            sse.onopen = function() {
              state['conn::status'] = 'LIVE';
              updateDOM();
            };
            sse.onerror = function() {
              state['conn::status'] = 'RECONNECTING';
              updateDOM();
            };
            var _sseRafPending = false;
            function scheduleSseDomUpdate() {
              if (_sseRafPending) return;
              _sseRafPending = true;
              var flush = function() { _sseRafPending = false; updateDOM(); };
              if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
              else setTimeout(flush, 32);
            }
            var _boundRegCache = null;
            function isRegBoundInDom(reg) {
              if (!_boundRegCache) {
                _boundRegCache = {};
                document.querySelectorAll('[data-rx],[rx],[data-bus],[tb-text],[data-panel-op]').forEach(function(el) {
                  var k = el.getAttribute('data-rx') || el.getAttribute('rx') || el.getAttribute('data-bus') || el.getAttribute('tb-text') || '';
                  if (k) {
                    _boundRegCache[k.toLowerCase()] = true;
                    var n = (k.startsWith('0x') || k.startsWith('0X')) ? parseInt(k, 16) : parseInt(k, 10);
                    if (!isNaN(n)) _boundRegCache[String(n)] = true;
                  }
                });
              }
              return !!(_boundRegCache[String(reg)] || (typeof reg === 'number' && _boundRegCache['0x' + reg.toString(16).toLowerCase()]));
            }
            sse.onmessage = function(ev) {
              try {
                var msg = JSON.parse(ev.data);
                if (msg.type === 'reload') {
                  window.location.reload();
                } else if (msg.type === 'register_update' || msg.type === 'register') {
                  var reg = msg.reg !== undefined ? msg.reg : msg.register;
                  var val = msg.value !== undefined ? msg.value : msg.val;
                  state[reg] = val;
                  state['bus:' + reg] = val;
                  if (window.TitanBus && !isNaN(Number(reg))) {
                    window.TitanBus.registers[Number(reg) & 0xFFFF] = Number(val);
                  }
                  if (typeof reg === 'number') {
                    state['0x' + reg.toString(16).toLowerCase()] = val;
                    state['bus:0x' + reg.toString(16).toLowerCase()] = val;
                    if (reg === 10) {
                      var sseNav = Object.keys(screenMap).find(function(k) { return String(screenMap[k]) === String(val); });
                      state['nav'] = sseNav || String(val);
                      state['nav::current'] = state['nav'];
                      scheduleSseDomUpdate();
                      return;
                    }
                  }
                  if (isRegBoundInDom(reg)) {
                    scheduleSseDomUpdate();
                    notifyStateListeners(reg, val);
                    if (window.__danpheUpdatePanelWidget) window.__danpheUpdatePanelWidget(reg, val);
                  }
                } else if (msg.type === 'patch') {
                  var key = msg.key;
                  var val = msg.value;
                  state[key] = val;
                  state['bus:' + key] = val;
                  if (key === 'nav::current' || key === 'nav') {
                    var navStr = String(val || '').toLowerCase();
                    if (navStr) {
                      state['nav'] = navStr;
                      state['nav::current'] = navStr;
                      if (screenMap[navStr] !== undefined) {
                        state['10'] = screenMap[navStr];
                        state['bus:10'] = screenMap[navStr];
                      }
                      if (typeof window !== 'undefined' && window.history && window.history.pushState) {
                        var nextUrl = basePrefix + (navStr === 'home' ? '/' : '/' + navStr);
                        if (window.location.pathname !== nextUrl) {
                          window.history.pushState(null, '', nextUrl);
                        }
                      }
                    }
                  }
                  scheduleSseDomUpdate();
                  notifyStateListeners(key, val);
                  if (window.__danpheUpdatePanelWidget) window.__danpheUpdatePanelWidget(key, val);
                } else if (msg.type === 'webrtc' && window.__danpheWebRtc) {
                  window.__danpheWebRtc.handleSignal(msg);
                } else if (msg.type === 'slot_stream') {
                  var reg = msg.reg;
                  var items = msg.items || msg.value;
                  state[reg] = items;
                  state['bus:' + reg] = items;
                  scheduleSseDomUpdate();
                  notifyStateListeners(reg, items);
                }
              } catch(e) {}
            };
          } catch(e) {}
        }
      })();
      ${PanelWebWidgets.getClientRuntimeScript()}
    </script>
    ${seoConfig.extraScripts || ''}
</body>
</html>`;
    }

    _resolveGradientString(gradStr) {
        if (!gradStr) return '';
        if (gradStr.includes('danphe')) {
            return 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 33%, #047857 66%, #f59e0b 100%)';
        }
        if (gradStr.includes('aurora')) {
            return 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 33%, #065f46 66%, #10b981 100%)';
        }
        const parts = String(gradStr).split('-');
        let dir = '135deg';
        let c1Name = 'blue-600', c2Name = 'cyan-400';
        if (parts.length >= 6 && parts[1] === 'vert') {
            dir = 'to bottom'; c1Name = parts[2] + '-' + parts[3]; c2Name = parts[4] + '-' + parts[5];
        } else if (parts.length >= 6 && parts[1] === 'horiz') {
            dir = 'to right'; c1Name = parts[2] + '-' + parts[3]; c2Name = parts[4] + '-' + parts[5];
        } else if (parts.length >= 6 && parts[1].endsWith('deg')) {
            dir = parts[1]; c1Name = parts[2] + '-' + parts[3]; c2Name = parts[4] + '-' + parts[5];
        } else if (parts.length >= 5) {
            c1Name = parts[1] + '-' + parts[2]; c2Name = parts[3] + '-' + parts[4];
        } else if (parts.length >= 3) {
            c1Name = parts[1]; c2Name = parts[2];
        }

        const colorMap = {
            'blue-600': '#2563eb', 'cyan-400': '#22d3ee', 'purple-600': '#9333ea', 'pink-500': '#ec4899',
            'slate-800': '#1e293b', 'slate-950': '#020617', 'indigo-600': '#4f46e5', 'rose-500': '#f43f5e',
            'amber-500': '#f59e0b', 'emerald-500': '#10b981', 'teal-500': '#14b8a6', 'sky-400': '#38bdf8'
        };

        const hex1 = colorMap[c1Name] || '#2563eb';
        const hex2 = colorMap[c2Name] || '#ec4899';
        return `linear-gradient(${dir}, ${hex1}, ${hex2})`;
    }

    _classNameToStyle(className) {
        if (!className) return '';
        const TW_COLOR_MAP = {
            'orange-50': '#fff7ed', 'orange-100': '#ffedd5', 'orange-200': '#fed7aa', 'orange-300': '#fdba74', 'orange-400': '#fb923c', 'orange-500': '#f97316', 'orange-600': '#ea580c', 'orange-700': '#c2410c', 'orange-800': '#9a3412', 'orange-900': '#7c2d12',
            'red-50': '#fef2f2', 'red-100': '#fee2e2', 'red-200': '#fecaca', 'red-300': '#fca5a5', 'red-400': '#f87171', 'red-500': '#ef4444', 'red-600': '#dc2626', 'red-700': '#b91c1c', 'red-800': '#991b1b', 'red-900': '#7f1d1d',
            'rose-400': '#fb7185', 'rose-500': '#f43f5e', 'rose-600': '#e11d48', 'rose-700': '#be123c',
            'blue-50': '#eff6ff', 'blue-100': '#dbeafe', 'blue-200': '#bfdbfe', 'blue-300': '#93c5fd', 'blue-400': '#60a5fa', 'blue-500': '#3b82f6', 'blue-600': '#2563eb', 'blue-700': '#1d4ed8', 'blue-800': '#1e40af', 'blue-900': '#1e3a8a',
            'indigo-50': '#eef2ff', 'indigo-100': '#e0e7ff', 'indigo-200': '#c7d2fe', 'indigo-300': '#a5b4fc', 'indigo-400': '#818cf8', 'indigo-500': '#6366f1', 'indigo-600': '#4f46e5', 'indigo-700': '#4338ca', 'indigo-800': '#3730a3', 'indigo-900': '#312e81',
            'cyan-400': '#22d3ee', 'cyan-500': '#06b6d4', 'cyan-600': '#0891b2',
            'sky-400': '#38bdf8', 'sky-500': '#0ea5e9', 'sky-600': '#0284c7',
            'teal-400': '#2dd4bf', 'teal-500': '#14b8a6', 'teal-600': '#0d9488',
            'green-50': '#f0fdf4', 'green-100': '#dcfce7', 'green-200': '#bbf7d0', 'green-300': '#86efac', 'green-400': '#4ade80', 'green-500': '#22c55e', 'green-600': '#16a34a', 'green-700': '#15803d', 'green-800': '#166534', 'green-900': '#14532d',
            'emerald-50': '#ecfdf5', 'emerald-100': '#d1fae5', 'emerald-200': '#a7f3d0', 'emerald-300': '#6ee7b7', 'emerald-400': '#34d399', 'emerald-500': '#10b981', 'emerald-600': '#059669', 'emerald-700': '#047857', 'emerald-800': '#065f46', 'emerald-900': '#064e3b',
            'fuchsia-400': '#e879f9', 'fuchsia-500': '#d946ef', 'fuchsia-600': '#c026d3',
            'violet-400': '#a78bfa', 'violet-500': '#8b5cf6', 'violet-600': '#7c3aed',
            'pink-400': '#f472b6', 'pink-500': '#ec4899', 'pink-600': '#db2777',
            'slate-50': '#f8fafc', 'slate-100': '#f1f5f9', 'slate-200': '#e2e8f0', 'slate-300': '#cbd5e1', 'slate-400': '#94a3b8', 'slate-500': '#64748b', 'slate-600': '#475569', 'slate-700': '#334155', 'slate-800': '#1e293b', 'slate-900': '#0f172a',
            'gray-50': '#f9fafb', 'gray-100': '#f3f4f6', 'gray-200': '#e5e7eb', 'gray-300': '#d1d5db', 'gray-400': '#9ca3af', 'gray-500': '#6b7280', 'gray-600': '#4b5563', 'gray-700': '#374151', 'gray-800': '#1f2937', 'gray-900': '#111827',
            'amber-50': '#fffbeb', 'amber-100': '#fef3c7', 'amber-200': '#fde68a', 'amber-300': '#fcd34d', 'amber-400': '#fbbf24', 'amber-500': '#f59e0b', 'amber-600': '#d97706', 'amber-700': '#b45309', 'amber-800': '#92400e', 'amber-900': '#78350f',
            'purple-50': '#faf5ff', 'purple-100': '#f3e8ff', 'purple-200': '#e9d5ff', 'purple-300': '#d8b4fe', 'purple-400': '#c084fc', 'purple-500': '#a855f7', 'purple-600': '#9333ea', 'purple-700': '#7e22ce', 'purple-800': '#6b21a8', 'purple-900': '#581c87',
        };

        const normalizedClass = String(className)
            .replace(/\[([^\]]+)\]/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
        const classes = normalizedClass.split(/\s+/);
        const styles = [];

        // Parse Gradient Backgrounds (bg-gradient-to-*, from-*, via-*, to-*)
        const hasGradient = classes.some(c => c.startsWith('bg-gradient-to-'));
        if (hasGradient) {
            const dirClass = classes.find(c => c.startsWith('bg-gradient-to-')) || 'bg-gradient-to-r';
            let dir = 'to right';
            if (dirClass.includes('-r')) dir = 'to right';
            else if (dirClass.includes('-l')) dir = 'to left';
            else if (dirClass.includes('-t')) dir = 'to top';
            else if (dirClass.includes('-b')) dir = 'to bottom';
            else if (dirClass.includes('-tr')) dir = 'to top right';
            else if (dirClass.includes('-br')) dir = 'to bottom right';

            const fromClass = classes.find(c => c.startsWith('from-'));
            const viaClass = classes.find(c => c.startsWith('via-'));
            const toClass = classes.find(c => c.startsWith('to-'));

            const resolveColor = (cls) => {
                if (!cls) return null;
                const name = cls.replace(/^(from|via|to)-/, '');
                if (TW_COLOR_MAP[name]) return TW_COLOR_MAP[name];
                if (name === 'white') return '#ffffff';
                if (name === 'black') return '#000000';
                if (name.startsWith('#')) return name;
                return null;
            };

            const fromColor = resolveColor(fromClass) || '#3b82f6';
            const viaColor = resolveColor(viaClass);
            const toColor = resolveColor(toClass) || '#ec4899';

            let gradCss = `linear-gradient(${dir}, ${fromColor}`;
            if (viaColor) gradCss += `, ${viaColor}`;
            gradCss += `, ${toColor})`;

            styles.push(`background-image:${gradCss} !important`);
        }

        const resolveColorWithOpacity = (raw) => {
            if (!raw) return null;
            let base = raw;
            let alpha = 1;
            if (raw.includes('/')) {
                const parts = raw.split('/');
                base = parts[0];
                const num = parseFloat(parts[1]);
                if (!isNaN(num)) alpha = num > 1 ? num / 100 : num;
            }
            let hex = TW_COLOR_MAP[base] || (base === 'white' ? '#ffffff' : (base === 'black' ? '#000000' : (base.startsWith('#') ? base : null)));
            if (!hex) return null;
            if (alpha < 1 && hex.startsWith('#') && hex.length === 7) {
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                return `rgba(${r}, ${g}, ${b}, ${alpha})`;
            }
            return hex;
        };

        const isLightBackground = (color) => {
            if (!color) return false;
            let r = 0, g = 0, b = 0, a = 1;
            const hex6 = /^#([0-9a-f]{6})$/i.exec(color);
            if (hex6) {
                r = parseInt(hex6[1].slice(0, 2), 16);
                g = parseInt(hex6[1].slice(2, 4), 16);
                b = parseInt(hex6[1].slice(4, 6), 16);
            } else {
                const rgb = /^rgba?\(([^)]+)\)$/i.exec(color);
                if (!rgb) return false;
                const parts = rgb[1].split(',').map(v => parseFloat(v.trim()));
                if (parts.length < 3 || parts.some(v => isNaN(v))) return false;
                r = parts[0]; g = parts[1]; b = parts[2];
                if (parts.length > 3) a = parts[3];
            }
            if (a < 0.7) return false;
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            return lum >= 0.72;
        };

        let hasLightBackground = false;
        let hasExplicitTextColor = false;

        classes.forEach(c => {
            if (!c) return;
            if (c.startsWith('web:')) c = c.slice(4);
            // Responsive / state variants (sm: md: lg: xl: hover: focus: dark: ...) belong to
            // the stylesheet. Inlining them used to collapse e.g. `grid-cols-1 xl:grid-cols-5`
            // into a single inline `grid-template-columns`, killing every breakpoint.
            if (c.indexOf(':') !== -1) return;
            if (c.startsWith('px-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-left:${parseFloat(val) * 4}px;padding-right:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-left:${val};padding-right:${val}`);
            } else if (c.startsWith('py-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-top:${parseFloat(val) * 4}px;padding-bottom:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-top:${val};padding-bottom:${val}`);
            } else if (c.startsWith('pt-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-top:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-top:${val}`);
            } else if (c.startsWith('pb-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-bottom:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-bottom:${val}`);
            } else if (c.startsWith('pl-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-left:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-left:${val}`);
            } else if (c.startsWith('pr-')) {
                const val = c.slice(3);
                if (!isNaN(parseFloat(val))) styles.push(`padding-right:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding-right:${val}`);
            } else if (c.startsWith('p-')) {
                const val = c.slice(2);
                if (!isNaN(parseFloat(val))) styles.push(`padding:${parseFloat(val) * 4}px`);
                else if (val.endsWith('px') || val.endsWith('rem')) styles.push(`padding:${val}`);
            }

            else if (c === 'relative') styles.push('position:relative');
            else if (c === 'absolute') styles.push('position:absolute');
            else if (c === 'fixed') styles.push('position:fixed');
            else if (c === 'sticky') styles.push('position:sticky');
            else if (c === 'top-0') styles.push('top:0');
            else if (c === 'bottom-0') styles.push('bottom:0');
            else if (c === 'left-0') styles.push('left:0');
            else if (c === 'right-0') styles.push('right:0');
            else if (c === 'z-50') styles.push('z-index:50');
            else if (c === 'z-40') styles.push('z-index:40');
            else if (c === 'z-30') styles.push('z-index:30');
            else if (c === 'z-20') styles.push('z-index:20');
            else if (c === 'z-10') styles.push('z-index:10');
            else if (c === 'overflow-y-auto') styles.push('overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch');
            else if (c === 'overflow-x-auto') styles.push('overflow-x:auto;overflow-y:hidden');
            else if (c === 'overflow-auto') styles.push('overflow:auto');
            else if (c === 'overflow-hidden') styles.push('overflow:hidden');
            else if (c === '-top-3') styles.push('top:-10px');
            else if (c === 'left-3') styles.push('left:12px');
            else if (c === 'm-4') styles.push('margin:16px');
            else if (c === 'mt-1') styles.push('margin-top:4px');
            else if (c === 'mt-2') styles.push('margin-top:8px');
            else if (c === 'mb-2') styles.push('margin-bottom:8px');

            else if (c === 'gap-1') styles.push('gap:4px');
            else if (c === 'gap-2') styles.push('gap:8px');
            else if (c === 'gap-3') styles.push('gap:12px');
            else if (c === 'gap-4') styles.push('gap:16px');
            else if (c === 'gap-6') styles.push('gap:24px');
            else if (c === 'gap-8') styles.push('gap:32px');

            else if (c === 'flex') styles.push('display:flex');
            else if (c === 'grid') styles.push('display:grid');
            else if (c === 'flex-row') styles.push('flex-direction:row');
            else if (c === 'flex-column' || c === 'flex-col') styles.push('flex-direction:column');
            else if (c === 'center' || c === 'flex-center' || c === 'row-center' || c === 'flex-row-center') styles.push('display:flex;flex-direction:row;align-items:center;justify-content:center');
            else if (c === 'col-center' || c === 'flex-col-center' || c === 'flexcol-center') styles.push('display:flex;flex-direction:column;align-items:center;justify-content:center');
            else if (c === 'items-center') styles.push('align-items:center');
            else if (c === 'justify-center') styles.push('justify-content:center');
            else if (c === 'justify-between') styles.push('justify-content:space-between');
            else if (c === 'flex-1') styles.push('flex:1;min-height:0;min-width:0');
            else if (c === 'w-full') styles.push('width:100%');
            else if (c === 'h-full') styles.push('height:100%');
            else if (c === 'w-screen') styles.push('width:100vw');
            else if (c === 'w-auto') styles.push('width:auto');
            else if (c === 'w-fit') styles.push('width:fit-content');
            else if (c === 'w-1/2') styles.push('width:50%');
            else if (c === 'w-1/3') styles.push('width:33.333333%');
            else if (c === 'w-2/3') styles.push('width:66.666667%');
            else if (c === 'w-1/4') styles.push('width:25%');
            else if (c === 'w-3/4') styles.push('width:75%');
            else if (c === 'h-auto') styles.push('height:auto !important');
            else if (c === 'h-fit') styles.push('height:fit-content');
            else if (c === 'h-1/2') styles.push('height:50%');
            else if (c === 'h-1/3') styles.push('height:33.333333%');
            else if (c === 'h-2/3') styles.push('height:66.666667%');
            else if (c === 'h-1/4') styles.push('height:25%');
            else if (c === 'h-3/4') styles.push('height:75%');
            else if (c === 'min-h-screen') styles.push('min-height:100vh');
            else if (c === 'h-screen') styles.push('height:100vh');
            else if (c === 'max-h-screen') styles.push('max-height:100vh');
            else if (c === 'max-h-none') styles.push('max-height:none !important');
            else if (c === 'overflow-visible') styles.push('overflow:visible !important');
            else if (c === 'aspect-video') styles.push('aspect-ratio:16/9');
            else if (c === 'aspect-square') styles.push('aspect-ratio:1/1');
            else if (c === 'select-none') styles.push('user-select:none');

            else if (c.startsWith('w-') && c !== 'w-full') {
                const val = c.slice(2);
                if (val.indexOf('/') !== -1) {
                    // Fractions are resolved in the explicit branches above; never parseFloat('1/2').
                } else if (!isNaN(parseFloat(val)) && !val.includes('px') && !val.includes('%')) {
                    styles.push(`width:${parseFloat(val) * 4}px`);
                } else if (val.endsWith('px') || val.endsWith('rem') || val.endsWith('%') || val.endsWith('vw')) {
                    styles.push(`width:${val}`);
                }
            } else if (c.startsWith('h-') && c !== 'h-full') {
                const val = c.slice(2);
                if (val.indexOf('/') !== -1) {
                    // Fractions are resolved in the explicit branches above; never parseFloat('1/2').
                } else if (!isNaN(parseFloat(val)) && !val.includes('px') && !val.includes('%')) {
                    styles.push(`height:${parseFloat(val) * 4}px`);
                } else if (val.endsWith('px') || val.endsWith('rem') || val.endsWith('%') || val.endsWith('vh')) {
                    styles.push(`height:${val}`);
                }
            }

            else if (c.startsWith('grid-cols-')) {
                const n = c.replace('grid-cols-', '');
                styles.push(`grid-template-columns:repeat(${n}, minmax(0, 1fr))`);
            } else if (c.startsWith('col-span-')) {
                const n = c.replace('col-span-', '');
                styles.push(`grid-column:span ${n} / span ${n}`);
            } else if (c.startsWith('min-h-')) {
                const h = c.replace('min-h-', '');
                if (h.endsWith('px') || h.endsWith('rem') || h.endsWith('vh') || h.endsWith('%')) styles.push(`min-height:${h}`);
            } else if (c.startsWith('max-h-')) {
                const h = c.replace('max-h-', '');
                if (h.endsWith('px') || h.endsWith('rem') || h.endsWith('vh') || h.endsWith('%')) styles.push(`max-height:${h}`);
            } else if (c.startsWith('max-w-')) {
                const w = c.replace('max-w-', '');
                if (w.endsWith('px') || w.endsWith('rem') || w.endsWith('vw') || w.endsWith('%')) styles.push(`max-width:${w}`);
            }

            else if (c.startsWith('rounded-')) {
                const rVal = c.replace('rounded-', '');
                if (rVal === 'sm') styles.push('border-radius:2px');
                else if (rVal === 'md') styles.push('border-radius:6px');
                else if (rVal === 'lg') styles.push('border-radius:8px');
                else if (rVal === 'xl') styles.push('border-radius:12px');
                else if (rVal === '2xl') styles.push('border-radius:16px');
                else if (rVal === '3xl') styles.push('border-radius:24px');
                else if (rVal === 'full') styles.push('border-radius:9999px');
                else {
                    const num = parseInt(rVal, 10);
                    if (!isNaN(num)) styles.push(`border-radius:${num}px`);
                }
            } else if (c === 'rounded') {
                styles.push('border-radius:4px');
            } else if (c === 'border') {
                styles.push('border:1px solid #1e293b');
            } else if (c === 'border-t') {
                styles.push('border-top:1px solid #1e293b');
            } else if (c === 'border-b') {
                styles.push('border-bottom:1px solid #1e293b');
            } else if (c === 'border-l') {
                styles.push('border-left:1px solid #1e293b');
            } else if (c === 'border-r') {
                styles.push('border-right:1px solid #1e293b');
            } else if (c === 'border-2') {
                styles.push('border-width:2px');
            } else if (c === 'border-0') {
                styles.push('border:none');
            } else if (c.startsWith('border-') && !c.startsWith('border-radius')) {
                const colorKey = c.replace('border-', '');
                const resolved = resolveColorWithOpacity(colorKey);
                if (resolved) styles.push(`border-color:${resolved}`);
            } else if (c.startsWith('bg-') && !c.startsWith('bg-gradient-to-')) {
                const colorKey = c.replace('bg-', '');
                const resolved = resolveColorWithOpacity(colorKey);
                if (resolved) {
                    styles.push(`background-color:${resolved}`);
                    if (isLightBackground(resolved)) hasLightBackground = true;
                }
            } else if (c.startsWith('text-')) {
                const colorKey = c.replace('text-', '');
                const resolved = resolveColorWithOpacity(colorKey);
                if (resolved) {
                    styles.push(`color:${resolved}`);
                    hasExplicitTextColor = true;
                }
            }
        });

        // Explicit light background (e.g. card bg-white) needs a readable dark default
        // text colour so inherited headings/labels never become white-on-white.
        if (hasLightBackground && !hasExplicitTextColor) {
            styles.push('color:#0f172a');
        }

        return styles.join(';');
    }

    _escapeHTML(str) {
        if (str === undefined || str === null || str === '') return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
}

module.exports = DolphinWebEngine;
