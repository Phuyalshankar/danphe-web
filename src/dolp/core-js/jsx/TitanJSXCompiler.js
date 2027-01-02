/**
 * TitanJSXCompiler.js
 * Danphe-Native Pro
 *
 * Compiles Declarative JSX AST / Object trees into 24-Byte Binary Components.
 * Supports Declarative Register Definitions:
 *   const route    = reg('nav { home, sensors, hardware, media, icons }');
 *   const battery  = reg('battery { level, wifi, status }');
 *   const hardware = reg('hardware { torch, volume, haptic, brightness }');
 *   const sensors  = reg('sensors { accelX, accelY, accelZ, gyroX, gyroY, gyroZ, light, proximity, pressure, temp, magX, magY, magZ }');
 *
 * 100% ZERO-JSON, ZERO-REGEX. Aligned with Android ComponentBuilders & TitanBus.
 * Kept strictly <= 1000 lines (Rule 1).
 */

'use strict';

const { resolveHtmlTag, HtmlOpcode } = require('./HtmlOpcodes');
const { canonicalSvgTag } = require('./SvgTagCanonical');
const Titan24ByteEncoder = require('../compiler/Titan24ByteEncoder');
const { globalSymbolTable } = require('../compiler/TitanSymbolTable');
const GestureEvents = require('../intent/GestureEvents');
const TitanLogicCompiler = require('../compiler/TitanLogicCompiler');
const { bindDeclaredDomainFields } = require('./RegisterDomainBinder');
const { lowerAction } = require('../../../compiler/ActionLowerer');

function decodeHtmlEntities(str) {
    if (typeof str !== 'string' || str.indexOf('&') === -1) return str;
    return str
        .split('&amp;').join('&')
        .split('&lt;').join('<')
        .split('&gt;').join('>')
        .split('&quot;').join('"')
        .split('&#39;').join("'")
        .split('&apos;').join("'")
        .split('&nbsp;').join(' ');
}

function stripQuotes(str) {
    let out = '';
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        if (ch !== 39 && ch !== 34) out += str[i];
    }
    return out;
}

const WEB_ONLY_TAGS = new Set(['webonly', 'browseronly', 'desktoponly', 'lvglonly', 'embeddedonly', 'mcuonly']);
const NATIVE_FORCE_EXCLUDE_TOKENS = new Set(['!native', '!android', '!mobile', '!phone']);
const NATIVE_EXCLUDE_TOKENS = new Set(['web', 'webonly', 'browser', 'desktop', 'seo', 'lvgl', 'embedded', 'mcu', '!native', '!android', '!mobile', '!phone']);
const NATIVE_INCLUDE_TOKENS = new Set(['native', 'nativeonly', 'android', 'mobile', 'mobileonly', 'phone', 'all', 'universal', 'any']);

function splitTargetTokens(raw) {
    if (raw === undefined || raw === null) return [];
    const cleaned = String(raw).toLowerCase()
        .split(',').join(' ')
        .split(';').join(' ')
        .split('\t').join(' ')
        .split('\n').join(' ')
        .split('\r').join(' ');
    const parts = cleaned.split(' ');
    const tokens = [];
    for (let i = 0; i < parts.length; i++) {
        if (parts[i].length > 0) tokens.push(parts[i]);
    }
    return tokens;
}

function shouldIncludeForNative(node) {
    if (!node || typeof node !== 'object') return false;
    const tag = String(node.tag || 'div').toLowerCase();
    if (WEB_ONLY_TAGS.has(tag)) return false;
    const props = node.props || {};
    const rawTarget = props.target !== undefined ? props.target : (props.platform !== undefined ? props.platform : node.target);
    const tokens = splitTargetTokens(rawTarget);
    if (tokens.length === 0) return true;

    let hasInclude = false;
    let hasExclude = false;
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (NATIVE_FORCE_EXCLUDE_TOKENS.has(tok)) return false;
        if (NATIVE_INCLUDE_TOKENS.has(tok)) hasInclude = true;
        else if (NATIVE_EXCLUDE_TOKENS.has(tok)) hasExclude = true;
    }
    if (hasInclude) return true;
    if (hasExclude) return false;
    return true;
}

// `<list cols="3">` / `class="... grid-cols-3 ..."` -> column count (or null).
function extractGridCols(className) {
    if (!className) return null;
    const parts = className.split(' ');
    for (let i = 0; i < parts.length; i++) {
        const token = parts[i].trim();
        if (token.startsWith('grid-cols-')) {
            const numStr = token.slice(10);
            if (numStr.length > 0) {
                let allDigits = true;
                for (let j = 0; j < numStr.length; j++) {
                    const c = numStr.charCodeAt(j);
                    if (c < 48 || c > 57) { allDigits = false; break; }
                }
                if (allDigits) return parseInt(numStr, 10);
            }
        }
    }
    return null;
}

function svgAttrKey(key) {
    switch (key) {
        case 'strokeWidth': return 'stroke-width';
        case 'strokeLinecap': return 'stroke-linecap';
        case 'strokeLinejoin': return 'stroke-linejoin';
        case 'fillRule': return 'fill-rule';
        case 'clipRule': return 'clip-rule';
        case 'strokeDasharray': return 'stroke-dasharray';
        case 'strokeDashoffset': return 'stroke-dashoffset';
        case 'strokeMiterlimit': return 'stroke-miterlimit';
        case 'stopColor': return 'stop-color';
        case 'stopOpacity': return 'stop-opacity';
        default: return key;
    }
}

function serializeSvgTree(node) {
    if (!node) return '';
    if (typeof node === 'string') return node;
    const tag = canonicalSvgTag(node.rawTag, node.tag || 'g');
    const props = node.props || {};
    const attrs = [];
    if (node.className) attrs.push(`class="${node.className}"`);
    for (const [k, v] of Object.entries(props)) {
        if (k !== 'children' && k !== 'className' && k !== 'class' && k !== 'tag' && k !== 'text') {
            attrs.push(`${svgAttrKey(k)}="${v}"`);
        }
    }
    const attrStr = attrs.length > 0 ? ' ' + attrs.join(' ') : '';
    let childrenStr = '';
    if (node.text !== undefined && node.text !== null) childrenStr += String(node.text);
    if (Array.isArray(node.children)) {
        for (const child of node.children) {
            childrenStr += (child && child.jsxText) ? String(child.text) : serializeSvgTree(child);
        }
    }
    return `<${tag}${attrStr}>${childrenStr}</${tag}>`;
}

const { extractInlineStyleTokens } = require('../compiler/InlineStyleMapper');
const { resolveRouteAction, resolveSecondaryTx } = require('./RouteActionHelper');

function hasClassTokenPrefix(tokens, prefixes) {
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        for (let j = 0; j < prefixes.length; j++) {
            const p = prefixes[j];
            if (p.endsWith('-') ? t.startsWith(p) : t === p) return true;
        }
    }
    return false;
}

const INLINE_FLOW_TAGS = new Set(['span', 'b', 'i', 'em', 'strong', 'small', 'code', 'a', 'icon', 'label']);

function shouldFlowInlineChildren(tag, tokens, children) {
    if ((tag !== 'div' && tag !== 'p') || !children || children.length < 2) return false;
    const hasExplicitWrap = hasClassTokenPrefix(tokens, ['flex-wrap']);
    const isExplicitRowFlex = hasClassTokenPrefix(tokens, ['flex', 'flex-row']) &&
        !hasClassTokenPrefix(tokens, hasExplicitWrap
            ? ['flex-col', 'flex-col-', 'flexcol-', 'flex-row-reverse', 'flex-col-reverse', 'flex-nowrap', 'overflow-x-auto', 'grid', 'grid-', 'grid-cols-', 'space-y-']
            : ['flex-col', 'flex-col-', 'flexcol-', 'flex-row-reverse', 'flex-col-reverse', 'flex-nowrap', 'overflow-x-auto', 'justify-between', 'justify-around', 'justify-evenly', 'flex-between', 'flex-around', 'flex-evenly', 'grid', 'grid-', 'grid-cols-', 'space-y-']);
    const isPlainBlock = !hasClassTokenPrefix(tokens, ['flex', 'flex-row', 'flex-col', 'flex-col-', 'flexcol-', 'flex-row-reverse', 'flex-col-reverse', 'flex-between', 'flex-around', 'flex-evenly', 'grid', 'grid-', 'grid-cols-', 'space-y-']);
    if (!isPlainBlock && !isExplicitRowFlex) return false;
    for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        if (!ch || typeof ch === 'string') continue;
        const cTag = String(ch.tag || ch.rawTag || '').toLowerCase();
        if (!ch.jsxText && !INLINE_FLOW_TAGS.has(cTag)) return false;
    }
    return true;
}

class TitanJSXCompiler {
    constructor(options = {}) {
        this.baseRegister = options.baseRegister || 0x6100;
        this.currentReg = this.baseRegister;
        this.stringPool = [];
        this.componentHeaders = [];
        this.declaredRegisters = {};
        // Product packs inject their register symbols here. Core must never embed
        // product numbers: a `reg('...')` declaration or this provider is the only
        // way an app-specific register may enter the trunk compiler.
        this.symbolProvider = options.symbolProvider || null;
        this.unknownSymbols = [];
        this._nestedRouteMap = {};
        this._nestedRouteNext = 0x0542;
    }

    /**
     * Parse declarative `const ... = reg(...)` statements from source code
     */
    parseDeclarations(source) {
        if (!source || typeof source !== 'string') return;
        let pos = 0;
        while (pos < source.length) {
            const regIdx = source.indexOf('reg(', pos);
            if (regIdx === -1) break;

            const eqIdx = source.lastIndexOf('=', regIdx);
            if (eqIdx !== -1 && (regIdx - eqIdx) < 40) {
                let varStart = eqIdx - 1;
                while (varStart >= 0 && (source[varStart] === ' ' || source[varStart] === '\t')) varStart--;
                let varEnd = varStart + 1;
                while (varStart >= 0 && (source[varStart] !== ' ' && source[varStart] !== '\t' && source[varStart] !== '\n')) varStart--;
                const varName = source.slice(varStart + 1, varEnd).trim();

                const q1 = source.indexOf("'", regIdx + 4);
                const q2 = source.indexOf('"', regIdx + 4);
                let quoteChar = null;
                let strStart = -1;
                if (q1 !== -1 && (q2 === -1 || q1 < q2)) {
                    quoteChar = "'";
                    strStart = q1 + 1;
                } else if (q2 !== -1) {
                    quoteChar = '"';
                    strStart = q2 + 1;
                }

                if (quoteChar && strStart !== -1) {
                    const strEnd = source.indexOf(quoteChar, strStart);
                    if (strEnd !== -1) {
                        const dsl = source.slice(strStart, strEnd).trim();
                        let explicitBase = null;
                        const commaAfter = source.indexOf(',', strEnd);
                        const closeParen = source.indexOf(')', strEnd);
                        if (commaAfter !== -1 && closeParen !== -1 && commaAfter < closeParen) {
                            const numPart = stripQuotes(source.slice(commaAfter + 1, closeParen).trim());
                            // `reg('x { ... }', SYMBOL)` — a pack may name its base through
                            // the provider instead of a literal number.
                            const provider = this.symbolProvider;
                            if (provider) {
                                const hit = (typeof provider === 'function')
                                    ? provider(numPart)
                                    : (provider.lookup ? provider.lookup(numPart) : provider[numPart]);
                                if (typeof hit === 'number') explicitBase = hit;
                                else if (hit && hit.reg !== undefined) explicitBase = hit.reg;
                            }
                            if (explicitBase === null || explicitBase === undefined) {
                                explicitBase = numPart.startsWith('0x') ? parseInt(numPart.slice(2), 16) : parseInt(numPart, 10);
                            }
                        }
                        this.registerDsl(varName, dsl, explicitBase);
                    }
                }
            }
            pos = regIdx + 4;
        }
    }

    registerDsl(varName, dsl, explicitBase = null) {
        let openBrace = dsl.indexOf('{');
        if (openBrace === -1) openBrace = dsl.indexOf('(');
        const dcIdx = (openBrace === -1) ? dsl.indexOf('::') : -1;
        let entityName = (openBrace !== -1 ? dsl.slice(0, openBrace) : (dcIdx !== -1 ? dsl.slice(0, dcIdx) : dsl)).trim();
        let fieldsStr = openBrace !== -1
            ? dsl.slice(openBrace + 1, dsl.lastIndexOf(dsl.indexOf('}') !== -1 ? '}' : ')')).trim()
            : (dcIdx !== -1 ? dsl.slice(dcIdx + 2).trim() : '');
        // `field: TARGET` binds a domain field to a named register the pack owns;
        // core only resolves TARGET, it never knows the number.
        const fieldBindings = {};
        const fields = [];
        for (const rawEntry of fieldsStr.split(',')) {
            const entry = rawEntry.trim();
            if (!entry) continue;
            const colonIdx = entry.indexOf(':');
            if (colonIdx !== -1) {
                const fName = entry.slice(0, colonIdx).trim();
                const fTarget = entry.slice(colonIdx + 1).trim();
                if (fName) {
                    fields.push(fName);
                    if (fTarget) fieldBindings[fName] = fTarget;
                }
            } else {
                fields.push(entry);
            }
        }

        const lower = entityName.toLowerCase();
        // The project resolver hoists every `reg(...)` line; the same variable may be
        // declared in several files (e.g. `drawer { top }` and `drawer { right }`).
        // Merge their fields instead of letting the last declaration win.
        const existingDecl = this.declaredRegisters[varName];
        if (existingDecl && existingDecl.lower === lower) {
            for (const f of fields) {
                if (!existingDecl.fields.includes(f)) existingDecl.fields.push(f);
            }
            existingDecl.fieldBindings = Object.assign(existingDecl.fieldBindings || {}, fieldBindings);
        } else {
            this.declaredRegisters[varName] = { entityName, fields, fieldBindings, lower };
        }
        const mergedFields = this.declaredRegisters[varName].fields;
        const mergedBindings = this.declaredRegisters[varName].fieldBindings || fieldBindings;

        const isNestedRoute = (lower !== 'nav' && lower !== 'route') && (
            lower.startsWith('nav') || lower.startsWith('route') ||
            lower.endsWith('nav') || lower.endsWith('route') ||
            lower.endsWith('tab') || lower.endsWith('folder') ||
            lower.includes('category') || lower.includes('subroute')
        );

        if (lower === 'nav' || lower === 'route') {
            this.declaredRegisters[varName].reg = 10;
            this.declaredRegisters[varName].isRoute = true;
            fields.forEach((f, idx) => {
                const sym = { reg: 10, slot: 0, val: idx };
                this.declaredRegisters[`${varName}.${f}`] = sym;
                globalSymbolTable.register(`${varName}.${f}`, 10, idx);
            });
        } else if (isNestedRoute) {
            let subReg = explicitBase || this._nestedRouteMap[lower];
            if (!subReg) {
                if (this._nestedRouteNext <= 0x055F) {
                    subReg = this._nestedRouteNext++;
                } else {
                    if (!TitanJSXCompiler._userRegNext) TitanJSXCompiler._userRegNext = 0x8000;
                    subReg = TitanJSXCompiler._userRegNext++;
                }
                this._nestedRouteMap[lower] = subReg;
            }
            this.declaredRegisters[varName].reg = subReg;
            this.declaredRegisters[varName].isRoute = true;
            fields.forEach((f, idx) => {
                const sym = { reg: subReg, slot: 0, val: idx };
                this.declaredRegisters[`${varName}.${f}`] = sym;
                globalSymbolTable.register(`${varName}.${f}`, subReg, idx);
            });
        } else if (lower === 'battery' || lower === 'power') {
            fields.forEach((f) => {
                const fLow = f.toLowerCase();
                let sym;
                if (fLow === 'health') sym = { reg: 0x0106, slot: 0 };
                else if (fLow === 'level') sym = { reg: 0x0106, slot: 1 };
                else if (fLow === 'charging' || fLow === 'status') sym = { reg: 0x0106, slot: 2 };
                else if (fLow === 'temp') sym = { reg: 0x0106, slot: 3 };
                else if (fLow === 'voltage' || fLow === 'volt') sym = { reg: 0x0106, slot: 4 };
                else if (fLow === 'wifi') sym = { reg: 0x4400, slot: 0 };
                else sym = { reg: 0x0106, slot: 1 };
                this.declaredRegisters[`${varName}.${f}`] = sym;
                globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
            });
        } else if (lower === 'location' || lower === 'gps') {
            fields.forEach((f) => {
                const fLow = f.toLowerCase();
                let sym;
                if (fLow === 'power' || fLow === 'status') sym = { reg: 0x0163, slot: 0 };
                else if (fLow.includes('lat')) sym = { reg: 0x0163, slot: 1 };
                else if (fLow.includes('lng') || fLow.includes('lon')) sym = { reg: 0x0163, slot: 2 };
                else if (fLow.includes('alt')) sym = { reg: 0x0163, slot: 3 };
                else if (fLow.includes('speed')) sym = { reg: 0x0163, slot: 4 };
                else if (fLow.includes('acc')) sym = { reg: 0x0163, slot: 5 };
                else sym = { reg: 0x0163, slot: 1 };
                this.declaredRegisters[`${varName}.${f}`] = sym;
                globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
            });
        } else {
            TitanJSXCompiler._currentProvider = this.symbolProvider;
            bindDeclaredDomainFields(
                lower,
                varName,
                mergedFields,
                mergedBindings,
                explicitBase,
                this.declaredRegisters,
                globalSymbolTable,
                (s) => this.resolveSymbol(s),
                TitanJSXCompiler
            );
        }
    }

    resolveSymbol(identifier, recordUnknown = true) {
        if (!identifier) return null;
        if (typeof identifier === 'object') {
            if (identifier.reg !== undefined) return identifier;
            return null;
        }
        if (typeof identifier === 'number') return { reg: identifier, slot: 0 };
        const str = String(identifier).trim();
        if (str.length === 0) return null;

        // Direct numeric / hex register literal support (e.g. rx={1793} or rx="0x0701")
        if (str.startsWith('0x') || str.startsWith('0X')) {
            let validHex = str.length > 2;
            for (let i = 2; i < str.length; i++) {
                const c = str.charCodeAt(i);
                if (!((c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102))) {
                    validHex = false; break;
                }
            }
            if (validHex) return { reg: parseInt(str, 16), slot: 0 };
        }

        if (this.declaredRegisters[str]) return this.declaredRegisters[str];
        if (str.includes('::')) {
            const dotAlias = str.split('::').join('.');
            if (this.declaredRegisters[dotAlias]) return this.declaredRegisters[dotAlias];
        }

        // Product symbols arrive through the provider, never through core edits.
        if (this.symbolProvider) {
            const provider = this.symbolProvider;
            const hit = (typeof provider === 'function')
                ? provider(str)
                : (provider.lookup ? provider.lookup(str) : provider[str]);
            if (hit !== undefined && hit !== null) {
                const resolved = (typeof hit === 'number') ? { reg: hit, slot: 0 } : hit;
                if (resolved && resolved.reg !== undefined) return resolved;
            }
        }

        const fromTable = globalSymbolTable.lookup(str);
        if (fromTable) return fromTable;

        // System Zone 0 (0..255) core register strings (e.g. tx="10" = SYS_ROUTE) are allowed.
        // Application/pack magic numbers (>= 256 like "50050") must come from `reg(...)` or `symbolProvider`.
        let isNumeric = str.length > 0;
        for (let i = 0; i < str.length && isNumeric; i++) {
            const c = str.charCodeAt(i);
            if (c < 48 || c > 57) isNumeric = false;
        }
        if (isNumeric) {
            const regNum = parseInt(str, 10);
            if (!Number.isNaN(regNum) && regNum >= 0 && regNum <= 255) {
                return { reg: regNum, slot: 0 };
            }
        }

        // Unresolved named symbol: report (diagnostic 0xE00C) instead of silently writing 0.
        if (recordUnknown && this.unknownSymbols && this.unknownSymbols.indexOf(str) === -1) {
            this.unknownSymbols.push(str);
        }
        return null;
    }

    /**
     * Resolve a route/page index from a numeric literal, a declared symbol
     * (`nav.devices`), or a bare route name (`"devices"`) against declared routes.
     */
    resolveRouteIndex(valStr, preferredRegName) {
        if (valStr === undefined || valStr === null) return undefined;
        const s = String(valStr).trim();
        if (s.length === 0) return undefined;

        let allDigits = true;
        let numeric = s;
        if (s.charAt(0) === '-') numeric = s.slice(1);
        if (numeric.length === 0) allDigits = false;
        for (let i = 0; i < numeric.length; i++) {
            const c = numeric.charCodeAt(i);
            if (c < 48 || c > 57) { allDigits = false; break; }
        }
        if (allDigits) return parseInt(s, 10);

        const directSym = this.resolveSymbol(s, false);
        if (directSym && directSym.val !== undefined) return directSym.val;

        if (preferredRegName !== undefined && preferredRegName !== null) {
            const pref = String(preferredRegName).trim();
            if (pref.length > 0) {
                const scoped = this.declaredRegisters[`${pref}.${s}`];
                if (scoped && scoped.val !== undefined) return scoped.val;
            }
        }

        for (const [k, entry] of Object.entries(this.declaredRegisters)) {
            if (entry && entry.isRoute) {
                const candidate = this.declaredRegisters[`${k}.${s}`];
                if (candidate && candidate.val !== undefined) return candidate.val;
            }
        }
        return undefined;
    }

    compile(input) {
        let node = input;
        if (typeof input === 'string') {
            this.parseDeclarations(input);
            const TitanHtmlParser = require('../compiler/TitanHtmlParser');
            const parser = new TitanHtmlParser(input);
            node = parser.parse();
        }

        this.currentReg = this.baseRegister;
        this.componentHeaders = [];
        this.stringPool = [];
        this.cardRegStack = [];
        this.unknownSymbols = [];
        this.traverse(node);

        // Compile top-level reactive `logic(() => { ... })` blocks into zero-size hidden carrier nodes
        if (typeof input === 'string') {
            const logicBlocks = TitanLogicCompiler.extractLogicBlocks(input);
            for (const body of logicBlocks) {
                const compiled = TitanLogicCompiler.compileBody(body, (s) => this.resolveSymbol(s, false));
                if (compiled.ops.length > 0) {
                    const reg = this.currentReg++;
                    const headerBuf = Titan24ByteEncoder.encode({
                        opcode: HtmlOpcode.DIV,
                        reg,
                        childCount: 0,
                        w: 0,
                        h: 0
                    });
                    this.componentHeaders.push({
                        reg,
                        tag: 'logic',
                        opcode: HtmlOpcode.DIV,
                        header24: headerBuf,
                        text: '',
                        action: compiled.logicAction,
                        targetReg: 0,
                        targetSlot: 0,
                        targetVal: -1,
                        props: {}
                    });
                }
            }
        }

        const totalBytes = this.componentHeaders.length * 24;
        return {
            totalComponents: this.componentHeaders.length,
            totalLayoutBytes: totalBytes,
            components: this.componentHeaders,
            stringPool: this.stringPool,
            unknownSymbols: this.unknownSymbols
        };
    }

    traverse(node) {
        if (!shouldIncludeForNative(node)) return 0;

        const rawTag = (node.tag || 'div').toLowerCase();
        const tag = (rawTag === 'nativeonly' || rawTag === 'mobileonly') ? 'div' : rawTag;
        let opcode = resolveHtmlTag(tag);
        
        // Handle input type attribute for form controls
        if (tag === 'input' && node.props && node.props.type) {
            const inputType = node.props.type.toLowerCase();
            const typeOpcodeMap = {
                'checkbox': 0x40,
                'radio': 0x41,
                'range': 0x42,
                'date': 0x46,
                'time': 0x47,
                'color': 0x48,
                'text': 0x21,
                'password': 0x44,
                'email': 0x49,
                'number': 0x43,
                'tel': 0x4A,
                'url': 0x21
            };
            if (typeOpcodeMap[inputType] !== undefined) {
                opcode = typeOpcodeMap[inputType];
            }
        }
        
        const regAddress = node.reg || this.currentReg++;
        const rawChildren = Array.isArray(node.children) ? node.children : [];
        const children = [];
        for (let i = 0; i < rawChildren.length; i++) {
            const child = rawChildren[i];
            if (shouldIncludeForNative(child)) children.push(child);
        }
        const isSvgGraphic = (tag === 'svg' || tag === 'thorvg' || tag === 'draw' || tag === 'seg7');
        const isIcon = (tag === 'icon' || tag === 'i' || opcode === 0x23);
        const childCount = (isSvgGraphic || isIcon) ? 0 : children.length;
        const props = node.props || {};
        // `class` is valid HTML and `className` is the JSX spelling. Both must reach
        // the register banks; accepting only one silently drops every style.
        // Strip `| ... |` Web-only inline CSS pipe segments (Zero-Regex char scan)
        let rawClassStr = node.className ||
            (typeof props.className === 'string' ? props.className : '') ||
            (typeof props.class === 'string' ? props.class : '');
        if (rawClassStr.indexOf('|') !== -1) {
            let cleaned = '', inWebPipe = false;
            for (let pi = 0; pi < rawClassStr.length; pi++) {
                if (rawClassStr[pi] === '|') { inWebPipe = !inWebPipe; cleaned += ' '; }
                else if (!inWebPipe) cleaned += rawClassStr[pi];
            }
            rawClassStr = cleaned;
        }
        let classForEncode = rawClassStr;
        const classTokens = classForEncode ? classForEncode.split(' ').filter(Boolean) : [];
        const extraTokens = [];
        if (classTokens.includes('badge')) {
            if (!hasClassTokenPrefix(classTokens, ['rounded', 'rounded-'])) extraTokens.push('rounded-full');
            if (!hasClassTokenPrefix(classTokens, ['px-', 'p-'])) extraTokens.push('px-2');
            if (!hasClassTokenPrefix(classTokens, ['py-', 'p-'])) extraTokens.push('py-0.5');
        }
        const styleParsed = extractInlineStyleTokens(props.style);
        if (styleParsed.bgToken && !hasClassTokenPrefix(classTokens, ['bg-'])) {
            extraTokens.push(styleParsed.bgToken);
        }
        if (styleParsed.tokens.length > 0) {
            extraTokens.push(...styleParsed.tokens);
        }
        if (shouldFlowInlineChildren(tag, classTokens, children)) {
            extraTokens.push('flex-row', 'flex-wrap', 'items-baseline');
        }
        if (extraTokens.length > 0) {
            classForEncode = (classForEncode ? classForEncode + ' ' : '') + extraTokens.join(' ');
        }
        // Propagate compact button/link DolphinCSS size (xs/sm/md/lg/xl) & text color onto bare inner <span> label
        const sizeFontToken = classTokens.includes('xs') ? 'text-[11px] font-bold'
            : classTokens.includes('sm') ? 'text-xs font-bold'
            : classTokens.includes('md') ? 'text-sm font-bold'
            : classTokens.includes('lg') ? 'text-base font-bold'
            : classTokens.includes('xl') ? 'text-lg font-bold' : '';
        const btnFontOverride = styleParsed.fontSizeToken || sizeFontToken;
        const parentTextColorTok = classTokens.find(t =>
            t.startsWith('text-') &&
            !t.startsWith('text-xs') && !t.startsWith('text-sm') && !t.startsWith('text-base') &&
            !t.startsWith('text-lg') && !t.startsWith('text-xl') && !t.startsWith('text-2xl') &&
            !t.startsWith('text-3xl') && !t.startsWith('text-[') &&
            t !== 'text-left' && t !== 'text-center' && t !== 'text-right'
        ) || '';
        if ((opcode === 0x20 || opcode === 0x27) && (btnFontOverride || parentTextColorTok)) {
            for (const ch of children) {
                if (ch && typeof ch === 'object' && (ch.tag === 'span' || ch.rawTag === 'span')) {
                    const cCls = ch.className || (ch.props && (ch.props.className || ch.props.class)) || '';
                    const cToks = cCls ? String(cCls).split(' ').filter(Boolean) : [];
                    const addToks = [];
                    if (btnFontOverride && (styleParsed.fontSizeToken || !hasClassTokenPrefix(cToks, ['text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-[']))) {
                        addToks.push(btnFontOverride);
                    }
                    if (parentTextColorTok && !cToks.some(t => t.startsWith('text-') && t !== 'text-xs' && t !== 'text-sm' && t !== 'text-base' && t !== 'text-lg' && t !== 'text-xl' && t !== 'text-2xl' && !t.startsWith('text-['))) {
                        addToks.push(parentTextColorTok);
                    }
                    if (addToks.length > 0) {
                        ch.className = (cCls ? cCls + ' ' : '') + addToks.join(' ');
                    }
                }
            }
        }

        // Resolve hardware bindings (tx, rx, reg)
        let txReg = 0;
        let rxReg = 0;
        let slot = 0;
        let txVal = props.val !== undefined ? this.resolveRouteIndex(props.val, props.tx) : undefined;

        if (props.tx !== undefined) {
            const sym = this.resolveSymbol(props.tx);
            if (sym) {
                txReg = sym.reg || 0;
                slot = sym.slot || 0;
                if (txVal === undefined && sym.val !== undefined) txVal = sym.val;
                props.targetReg = txReg;
                props.targetSlot = slot;
                if (txVal !== undefined) props.targetVal = txVal;
            }
        }

        const activeCardReg = (this.cardRegStack && this.cardRegStack.length > 0)
            ? this.cardRegStack[this.cardRegStack.length - 1]
            : 0;

        const rxTarget = props.rx !== undefined ? props.rx : props.reg;
        if (rxTarget !== undefined) {
            const isBareCardKey = activeCardReg > 0 && typeof rxTarget === 'string' && !rxTarget.includes('.');
            const sym = this.resolveSymbol(rxTarget, !isBareCardKey);
            if (sym) {
                rxReg = sym.reg || 0;
                slot = sym.slot || 0;
                props.bindReg = rxReg;
                props.bindSlot = slot;
                if (props.targetReg === undefined) props.targetReg = rxReg;
                if (props.targetSlot === undefined) props.targetSlot = slot;
                if (sym.isRoute && sym.val !== undefined && props.page === undefined && props.when === undefined && props.show === undefined) {
                    props.page = String(sym.val);
                }
            }
        }
        const isCardTag = (tag === 'card');
        const isListTag = (tag === 'list');
        const isRouteBound = (props.page !== undefined || props.when !== undefined || props.show !== undefined);
        const cardSelfReg = isCardTag ? ((rxReg > 0 && !isRouteBound) ? rxReg : regAddress) : 0;
        const listSelfReg = isListTag ? (rxReg > 0 ? rxReg : regAddress) : 0;

        if (isCardTag && !isRouteBound && !props.targetReg) props.targetReg = cardSelfReg;
        if (isListTag && !props.targetReg) props.targetReg = listSelfReg;

        const CARD_TARGETS = new Set([
            'flip', 'editable', 'save', 'update', 'delete', 'mirror', 'add',
            'search', 'filter', 'sort', 'clear', 'swap', 'morph', 'paginate', 'print', 'ack', 'batch',
            'camera', 'gallery'
        ]);
        const rawTarget = (typeof props.target === 'string') ? props.target.trim().toLowerCase() : '';
        const rawAct = (typeof props.act === 'string') ? props.act.trim().toLowerCase() : '';
        const cardDirective = CARD_TARGETS.has(rawTarget) ? rawTarget : (CARD_TARGETS.has(rawAct) ? rawAct : '');

        // Calculate action string
        let action = '';
        if (isListTag && (props.url || props.fetch)) {
            const url = props.url || props.fetch;
            action = `fetchlist:${url}:${listSelfReg}`;
        } else if (isListTag && (props.cols || extractGridCols(classForEncode) !== null)) {
            const parsedCols = extractGridCols(classForEncode);
            const cols = parseInt(props.cols || String(parsedCols || 3), 10) || 3;
            action = `list:grid:${cols}`;
        } else if ((props.act === 'FETCH' || props.fetch) && props.page === undefined && props.notPage === undefined && props.hideOn === undefined && props.when === undefined && props.show === undefined) {
            const url = props.url || props.fetch;
            const target = rxReg > 0 ? rxReg : (activeCardReg > 0 ? activeCardReg : (props.target || props.rx || 0));
            const verb = (props.mode === 'list' || isListTag) ? 'fetchlist' : 'fetch';
            action = `${verb}:${url}:${target}`;
        } else if (cardDirective) {
            const cReg = rxReg > 0 ? rxReg : (txReg > 0 ? txReg : activeCardReg);
            // Optional card rules: folder / tag / rxTag / meta ride after the directive.
            const ruleParts = [];
            if (props.folder) ruleParts.push(`folder=${String(props.folder).trim()}`);
            if (props.tag) ruleParts.push(`tag=${String(props.tag).trim()}`);
            if (props.rxTag !== undefined) {
                const rtSym = this.resolveSymbol(props.rxTag);
                const rtReg = rtSym ? rtSym.reg : (parseInt(props.rxTag, 10) || 0);
                if (rtReg > 0) ruleParts.push(`rxTag=${rtReg}`);
            }
            if (props.meta) ruleParts.push(`meta=${String(props.meta).trim()}`);
            if (props.auth) ruleParts.push(`auth=${String(props.auth).trim().toLowerCase()}`);
            action = ruleParts.length > 0
                ? `card:${cardDirective}:${cReg}|${ruleParts.join('|')}`
                : `card:${cardDirective}:${cReg}`;
        } else if (props.act === 'CREATE' || props.act === 'READ' || props.act === 'UPDATE') {
            const mapped = props.act === 'CREATE' ? 'add' : (props.act === 'UPDATE' ? 'save' : 'mirror');
            const cReg = rxReg > 0 ? rxReg : (txReg > 0 ? txReg : activeCardReg);
            action = `card:${mapped}:${cReg}`;
        } else if (props.act === 'POST' || props.post) {
            const url = props.url || props.post;
            const src = txReg > 0 ? txReg : (props.src || props.tx || 0);
            action = `post:${url}:${src}`;
        } else if (props.act === 'STREAM' || props.stream) {
            const url = props.url || props.stream;
            const target = rxReg > 0 ? rxReg : (props.target || props.rx || 0);
            action = `stream:${url}:${target}`;
        } else if (props.act === 'TOGGLE' || props.act === 'FLIP') {
            action = 'TOGGLE';
        } else if (rawAct.startsWith('vdisk:')) {
            const tail = props.tail ? String(props.tail).trim() : '';
            const scope = props.scope ? String(props.scope).trim().toLowerCase() : 'private';
            const mType = props.mediaType ? String(props.mediaType).trim().toLowerCase() : '';
            if (tail && rawAct.split(':').length === 2) {
                action = mType ? `${rawAct}:${tail}:${scope}:${mType}` : `${rawAct}:${tail}:${scope}`;
            } else {
                action = rawAct;
            }
        } else if (props.onClick || props.onclick || rawAct.startsWith('calc:')) {
            let bodySrc = props.onClick || props.onclick || String(props.act || '').slice(5);
            const arrowIdx = bodySrc.indexOf('=>');
            if (arrowIdx !== -1) {
                bodySrc = bodySrc.slice(arrowIdx + 2).trim();
                if (bodySrc.startsWith('{') && bodySrc.endsWith('}')) {
                    bodySrc = bodySrc.slice(1, -1);
                }
            }
            const compiled = TitanLogicCompiler.compileBody(bodySrc, (s) => this.resolveSymbol(s, false));
            action = compiled.calcAction;
        } else if (props.animate || props.transition || props.animProp || props.animTo || props.loop) {
            const curve = String(props.animate || (props.loop === 'spin' ? 'linear' : 'ease')).trim().toLowerCase();
            const dur = parseInt(String(props.duration || props.transition || (props.loop === 'spin' ? '900' : '500')), 10) || 300;
            const specParts = [];
            if (props.loop) {
                const lv = props.loop === true ? 'pulse' : String(props.loop).trim().toLowerCase();
                specParts.push(`loop=${lv}`);
            }
            if (props.animProp) specParts.push(`prop=${String(props.animProp).trim().toLowerCase()}`);
            if (props.animTo) specParts.push(String(props.animTo).trim());
            action = specParts.length > 0 ? `anim:${curve}:${dur}|${specParts.join(',')}` : `anim:${curve}:${dur}`;
        } else if (props.tail && !props.act && !props.action) {
            const tail = String(props.tail).trim();
            const scope = props.scope ? String(props.scope).trim().toLowerCase() : 'private';
            const picker = (props.picker === true || props.picker === 'true' || props.picker === '1') ? '1' : '0';
            const sync = props.sync ? String(props.sync).trim().toLowerCase() : 'local';
            action = `vdisk:tail:${tail}|scope=${scope}|picker=${picker}|sync=${sync}`;
        }

        // Compile-time ActionLowerer: lower legacy string actions (rail/sheet/modal/drawer/theme/qr/bulk/device/nav:back/auth:logout)
        // directly into their already-existing Official 16-Bit Registers.
        const candidateStr = rawAct || (typeof props.action === 'string' ? props.action.trim() : '') || rawTarget || (typeof props.tx === 'string' ? props.tx.trim() : '');
        if (!action && candidateStr) {
            const lowered = lowerAction(candidateStr, { rxReg, txReg, activeCardReg });
            if (lowered.lowered) {
                txReg = lowered.reg;
                slot = lowered.slot;
                txVal = lowered.val;
                props.targetReg = lowered.reg;
                props.targetSlot = lowered.slot;
                props.targetVal = lowered.val;
                action = lowered.action;
            }
        }
        if (!action) {
            const resolvedRoute = resolveRouteAction(props, rxReg, this.resolveRouteIndex.bind(this));
            if (resolvedRoute) {
                if (resolvedRoute.bindReg !== undefined) props.bindReg = resolvedRoute.bindReg;
                if (resolvedRoute.page !== undefined) props.page = resolvedRoute.page;
                if (resolvedRoute.action && (!action || resolvedRoute.action.startsWith('page:'))) {
                    action = resolvedRoute.action;
                }
            } else if (props.gesture !== undefined) {
                // register-plan/12 §5 — `gesture="swipe-left long-press"` becomes
                // meta.action `gesture:swipe-left,long-press`; tx supplies targetReg.
                const gestureAction = GestureEvents.gestureAction(props.gesture);
                if (gestureAction.length > 0) action = gestureAction;
            } else if (props.action || props.act) {
                // `act` is the official attribute; legacy `action` is an accepted
                // alias. Both must produce the identical wire string so that a
                // mistaken `action="..."` never changes (or loses) the action.
                action = String(props.action !== undefined && props.action !== null && props.action !== '' ? props.action : props.act);
            } else if (rxTarget !== undefined && rxReg === 0 && String(rxTarget).trim().length > 0) {
                action = `rx:${String(rxTarget).trim()}`;
            } else if (props.collection) {
                action = `collection:${props.collection}`;
            } else if (typeof props.tx === 'string' && (props.tx.startsWith('theme::') || props.tx.startsWith('theme:'))) {
                action = props.tx.trim();
            } else if (txReg > 0) {
                const v = txVal !== undefined ? txVal : (slot > 0 ? slot : 1);
                action = `bus:${txReg}:${v}`;
            } else if (props.required !== undefined || props.minLength !== undefined || props.maxLength !== undefined) {
                const vParts = [];
                if (props.required !== undefined && props.required !== false && props.required !== 'false') vParts.push('required');
                if (props.minLength !== undefined) vParts.push(`min=${parseInt(props.minLength, 10)}`);
                if (props.maxLength !== undefined) vParts.push(`max=${parseInt(props.maxLength, 10)}`);
                if (vParts.length > 0) action = `validate:${vParts.join(',')}`;
            }
        }

        // Explicit numeric slot="N" override for raw hex tx/rx bindings (e.g. rx="0x0493" slot="1")
        if (props.slot !== undefined && props.targetReg > 0 && activeCardReg === 0) {
            const sStr = String(props.slot).trim();
            const nSlot = parseInt(sStr, 10);
            if (!isNaN(nSlot) && String(nSlot) === sStr && nSlot >= 0 && nSlot <= 255) props.targetSlot = nSlot;
        }
        // Card slot & key-name binding (for <card> inbuilt CRUD and <list> templates)
        if (!isCardTag && activeCardReg > 0) {
            if (props.slot !== undefined) {
                const slotStr = String(props.slot).trim();
                const numSlot = parseInt(slotStr, 10);
                if (!isNaN(numSlot) && String(numSlot) === slotStr) {
                    if (!props.targetReg) props.targetReg = activeCardReg;
                    props.targetSlot = numSlot;
                } else {
                    if (!props.targetReg) props.targetReg = activeCardReg;
                    if (!action) action = `key:${slotStr}`;
                }
            } else if (rxReg === 0 && typeof props.rx === 'string' && !props.rx.includes('.')) {
                if (!props.targetReg) props.targetReg = activeCardReg;
                if (!action) action = `key:${props.rx.trim()}`;
            }
        }
        const stateKeyProp = props.stateKey !== undefined ? props.stateKey : props.statekey;
        if (stateKeyProp !== undefined && String(stateKeyProp).trim() && !action) {
            action = `key:${String(stateKeyProp).trim()}`;
        }
        const extraTx = resolveSecondaryTx(props, (s, r) => this.resolveSymbol(s, r), (v, p) => this.resolveRouteIndex(v, p));
        if (extraTx) {
            action = action ? `${action}|${extraTx}` : extraTx;
        }
        // Official MOV / slot-modulation directive:
        //   mov="ext|alias|name->call.calleeExt"  OR  mov={{ src: 'ext|name', dest: call.calleeExt }}  OR  mov={[{ src: '...', dest: ... }]}
        if (props.mov !== undefined && props.mov !== null) {
            const entries = [];
            if (Array.isArray(props.mov)) {
                for (let mi = 0; mi < props.mov.length; mi++) entries.push(props.mov[mi]);
            } else if (typeof props.mov === 'string' && !props.mov.includes('->') && props.mov.includes('src') && props.mov.includes('dest')) {
                // Static TitanHtmlParser stringified JSX array/object: extract { src: '...', dest: ... } without regex/JSON
                const ms = props.mov;
                let pos = 0;
                while (pos < ms.length) {
                    const ob = ms.indexOf('{', pos);
                    if (ob === -1) break;
                    const cb = ms.indexOf('}', ob + 1);
                    if (cb === -1) break;
                    const chunk = ms.slice(ob + 1, cb);
                    const sIdx = chunk.indexOf('src');
                    const dIdx = chunk.indexOf('dest');
                    if (sIdx !== -1 && dIdx !== -1) {
                        const sCol = chunk.indexOf(':', sIdx);
                        const dCol = chunk.indexOf(':', dIdx);
                        if (sCol !== -1 && dCol !== -1) {
                            const sEnd = sCol < dIdx ? chunk.indexOf(',', sCol) : chunk.length;
                            const dEnd = dCol < sIdx ? chunk.indexOf(',', dCol) : chunk.length;
                            const sVal = stripQuotes(chunk.slice(sCol + 1, sEnd === -1 ? chunk.length : sEnd).trim());
                            const dVal = stripQuotes(chunk.slice(dCol + 1, dEnd === -1 ? chunk.length : dEnd).trim());
                            if (sVal && dVal) entries.push({ src: sVal, dest: dVal });
                        }
                    }
                    pos = cb + 1;
                }
            } else {
                entries.push(props.mov);
            }
            for (const entry of entries) {
                let srcCsv = '';
                let destRaw = null;
                if (typeof entry === 'string' && entry.includes('->')) {
                    const arrow = entry.indexOf('->');
                    srcCsv = entry.slice(0, arrow).split('|').join(',').split(',').map(s => s.trim()).filter(Boolean).join(',');
                    destRaw = entry.slice(arrow + 2).trim();
                } else if (entry && typeof entry === 'object' && entry.src && entry.dest !== undefined) {
                    srcCsv = String(entry.src).split('|').join(',').split(',').map(s => s.trim()).filter(Boolean).join(',');
                    destRaw = entry.dest;
                }
                if (srcCsv && destRaw !== null) {
                    const destSym = this.resolveSymbol(destRaw);
                    const dReg = (destSym && destSym.reg) ? destSym.reg : 0;
                    const dSlot = (destSym && destSym.slot !== undefined) ? destSym.slot : 0;
                    if (dReg > 0) {
                        const seg = `mov:${srcCsv}->${dReg}:${dSlot}`;
                        action = action ? `${action}|${seg}` : seg;
                    }
                }
            }
        }
        node.action = action;

        // Encode 24-byte layout packet with native tx/rx register wiring
        const header24 = Titan24ByteEncoder.encode({
            tag: tag,
            opcode: opcode,
            className: classForEncode,
            childCount: childCount,
            regAddress: regAddress,
            txReg: txReg,
            rxReg: rxReg,
            slot: slot
        });

        // Push EXACT strings into stringPool aligned with Android ViewFactory &
        // ComponentBuilders. Opcodes come from HtmlOpcodes.js, the single opcode
        // authority. (The old 0x1E/0x20 "ScrollView" labels were wrong: 0x1E is
        // <aside>, 0x20 is <button>, and scroll is 0x37.)
        const actualOpcode = header24[1];
        switch (actualOpcode) {
            case 0x20: { // button
                const rawLabel = (node.text !== undefined && node.text !== null) ? String(node.text) : (props.label || '');
                const label = decodeHtmlEntities(rawLabel);
                if (node.text !== undefined && node.text !== null) node.text = label;
                const icon = props.icon || '';
                this.stringPool.push({ reg: regAddress, text: action });
                this.stringPool.push({ reg: regAddress, text: label });
                this.stringPool.push({ reg: regAddress, text: icon });
                break;
            }
            case 0x10:  // div
            case 0x19:  // section
            case 0x1A:  // main
            case 0x1B:  // header
            case 0x1C:  // footer
            case 0x1D:  // nav
            case 0x1E:  // aside
            case 0x1F:  // article
            case 0x24:  // form
            case 0x25:  // appbar
            case 0x26:  // tabbar
            case 0x3C:  // modal
            case 0x36:  // card
            case 0x37: { // scroll container (overflow-*-auto)
                this.stringPool.push({ reg: regAddress, text: action });
                break;
            }
            case 0x11:  // span
            case 0x12:  // p
            case 0x13:  // h1
            case 0x14:  // h2
            case 0x15:  // h3
            case 0x16:  // h4
            case 0x17:  // h5
            case 0x18:  // h6
            case 0x27: { // a
                const textVal = decodeHtmlEntities((node.text !== undefined && node.text !== null) ? String(node.text) : '');
                if (node.text !== undefined && node.text !== null) node.text = textVal;
                this.stringPool.push({ reg: regAddress, text: textVal });
                break;
            }
            case 0x30: { // img
                this.stringPool.push({ reg: regAddress, text: action });
                this.stringPool.push({ reg: regAddress, text: props.src || '' });
                break;
            }
            case 0x23: { // icon / label / i
                // `<icon value="#f00">` / `<icon val="...">` carry the glyph in a value prop.
                const iconVal = (props.value !== undefined && props.value !== null && props.value !== '')
                    ? props.value
                    : (props.val !== undefined && props.val !== null && props.val !== '' ? props.val : null);
                const iconName = iconVal !== null ? iconVal : (props.name || props.icon || node.text || '');
                let pathData = String(iconName);
                try {
                    const iconDef = require('../../icons').getIcon(iconName);
                    if (iconDef && iconDef.pathData) pathData = iconDef.pathData;
                } catch (_) {}
                this.stringPool.push({ reg: regAddress, text: pathData });
                break;
            }
            case 0x33:  // canvas
            case 0x34:  // svg
            case 0x61: { // svg (legacy alias)
                const svgXml = serializeSvgTree(node);
                node.text = svgXml;
                this.stringPool.push({ reg: regAddress, text: action });
                this.stringPool.push({ reg: regAddress, text: svgXml });
                break;
            }
            case 0x58: // gauge
            case 0x59: // chart
            case 0x5A: // data-table
            case 0x5B: // flow-graph
            case 0x5C: // metric-matrix
            case 0x5D: // schema-form
            case 0x5E: { // draw-vm
                const drawProps = actualOpcode === 0x5E && !props.ops && !props.draw
                    ? Object.assign({}, props, { ops: node.text || '' })
                    : props;
                const spec = TitanLogicCompiler.encodePanelMeta(actualOpcode, drawProps, (s) => this.resolveSymbol(s, false));
                node.text = spec;
                this.stringPool.push({ reg: regAddress, text: action });
                this.stringPool.push({ reg: regAddress, text: spec });
                break;
            }
            default: {
                if (node.text !== undefined && node.text !== null) {
                    this.stringPool.push({ reg: regAddress, text: String(node.text) });
                }
                break;
            }
        }

        const rawEntryText = node.text !== undefined ? node.text : (node.children && typeof node.children[0] === 'string' ? node.children[0] : undefined);
        const entry = {
            reg: regAddress,
            tag: tag,
            opcode: actualOpcode,
            action: action,
            className: classForEncode,
            text: (typeof rawEntryText === 'string' && !isSvgGraphic && !(actualOpcode >= 0x58 && actualOpcode <= 0x5E))
                ? decodeHtmlEntities(rawEntryText)
                : rawEntryText,
            header24: header24,
            childCount: childCount,
            props: props
        };

        this.componentHeaders.push(entry);

        if (!isSvgGraphic && !isIcon) {
            if (isCardTag) this.cardRegStack.push(cardSelfReg);
            else if (isListTag) this.cardRegStack.push(listSelfReg);
            for (const child of children) {
                this.traverse(child);
            }
            if (isCardTag || isListTag) this.cardRegStack.pop();
        }

        return regAddress;
    }
}

module.exports = TitanJSXCompiler;
