/**
 * bundle/TitanBundler.js
 * Danphe-Native Pro
 *
 * Thin repo adapter over the shared .dolp system in core-js/dolp/
 * (DolpWriter). All container/meta/checksum bytes are produced by
 * DolpWriter per register-plan/23_DOLP_WIRE_CONTRACT.md; this file only
 * compiles JSX (TitanJSXCompiler), derives meta text/styleState, writes
 * app.dolp + symbol_table.txt, and handles trunk dev-host sync.
 *
 * Default protocolVer is 0x0301 (contract current). Pass
 * options.protocolVer = 'auto' | 0x0300 | 0x0301 to override.
 *
 * ZERO REGEX. ZERO JSON. <= 1000 lines.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const TitanJSXCompiler = require('../core-js/jsx/TitanJSXCompiler');
const TitanProjectResolver = require('../core-js/jsx/TitanProjectResolver');
const Tailwind12BankRegistry = require('../core-js/tailwind/Tailwind12BankRegistry');
const { serializeDolp, resolveComponentText } = require('../core-js/dolp/DolpWriter');
const { PROTOCOL_VER_0301, FLAG_RIGHT_RAIL_DISABLED } = require('../core-js/dolp/DolpConstants');

function iconPathResolver(iconName) {
    try {
        const iconDef = require('../icons').getIcon(iconName);
        return (iconDef && iconDef.pathData) ? iconDef.pathData : null;
    } catch (_) {
        return null;
    }
}

function normalizeVNode(node, pageNum = null) {
    if (node === null || node === undefined || node === false || node === true) return null;
    if (Array.isArray(node)) {
        return { tag: 'div', props: {}, children: node.map(child => normalizeVNode(child, pageNum)).filter(Boolean) };
    }
    if (typeof node === 'string' || typeof node === 'number') {
        return {
            tag: 'span',
            props: pageNum === null ? {} : { page: pageNum },
            children: [],
            text: String(node),
            jsxText: true
        };
    }
    if (typeof node !== 'object') return null;

    const props = { ...(node.props || {}) };
    const rxRegNum = (props.rx && typeof props.rx === 'object')
        ? (props.rx.reg ?? props.rx._baseReg ?? null)
        : (typeof props.rx === 'number' ? props.rx : null);
    const isScopedRxPage = rxRegNum !== null && rxRegNum !== 10;
    const childPageNum = isScopedRxPage
        ? null
        : ((props.page !== undefined && props.page !== null && !isNaN(parseInt(props.page, 10)))
            ? parseInt(props.page, 10)
            : pageNum);
    const childrenSource = node.children !== undefined ? node.children : props.children;
    delete props.children;
    const children = (Array.isArray(childrenSource) ? childrenSource.flat(Infinity) :
        (childrenSource === undefined || childrenSource === null ? [] : [childrenSource]))
        .map(child => normalizeVNode(child, childPageNum))
        .filter(Boolean);

    let tag = node.tag || node.type || 'div';
    if (typeof tag === 'function') {
        return normalizeVNode(tag({ ...props, children }), pageNum);
    }
    const isRxText = props.rx !== undefined &&
        (tag === 'span' || tag === 'p' || tag === 'h1' || tag === 'h2' ||
         tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6' || tag === 'label' ||
         tag === 'img' || tag === 'image' || tag === 'video');
    if (pageNum !== null && props.page === undefined &&
        props.tx === undefined && props.act === undefined &&
        props.action === undefined && props.target === undefined &&
        !isRxText &&
        !(tag === 'list' && (props.rx !== undefined || props.collection !== undefined))) {
        props.page = pageNum;
    }
    tag = String(tag).toLowerCase();
    let className = String(node.className || props.className || props.class || '');

    if (tag === 'container') tag = 'div';
    else if (tag === 'vstack' || tag === 'column') {
        tag = 'div';
        className += ' flex flex-col';
    } else if (tag === 'hstack' || tag === 'row') {
        tag = 'div';
        className += ' flex flex-row';
    } else if (tag === 'text') tag = 'span';
    else if (tag === 'thorvg') tag = 'svg';
    else if (tag === 'spacer') {
        tag = 'div';
        className += ' flex-1';
    } else if (tag === 'divider') tag = 'hr';

    if (props.gap !== undefined && !className.includes('gap-')) {
        className += ` gap-${props.gap}`;
    }
    if (props.justify && !className.includes('justify-')) {
        className += ` justify-${props.justify}`;
    }
    if (props.align && !className.includes('items-')) {
        className += ` items-${props.align}`;
    }

    // Collapse single jsxText child into its parent text node so slot/typography/alignment
    // land directly on the TextView instead of an extra LinearLayout wrapper.
    if ((tag === 'span' || tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3' ||
         tag === 'h4' || tag === 'h5' || tag === 'h6' || tag === 'label') &&
        children.length === 1 && children[0].jsxText) {
        return {
            ...node,
            tag,
            props,
            children: [],
            text: children[0].text,
            className: className.trim()
        };
    }

    return {
        ...node,
        tag,
        props,
        className: className.trim(),
        children
    };
}

function buildDolpComponents(compiled, options = {}) {
    const unknownClasses = [];
    const components = compiled.components.map((component) => {
        const styleState = Tailwind12BankRegistry.parseClasses(component.className || '');
        if (styleState.unknownTokens) {
            for (const token of styleState.unknownTokens) {
                if (!unknownClasses.includes(token)) unknownClasses.push(token);
            }
        }
        const props = component.props || {};
        return {
            header24: component.header24,
            text: resolveComponentText(component, iconPathResolver),
            action: component.action || (props.action ? String(props.action) : ''),
            pageNum: props.page !== undefined ? parseInt(props.page, 10) : -1,
            targetReg: props.targetReg || props.bindReg || props.txReg || 0,
            targetSlot: props.targetSlot !== undefined ? props.targetSlot :
                (props.bindSlot !== undefined ? props.bindSlot :
                    (props.slot !== undefined ? (parseInt(String(props.slot), 10) || 0) : 0)),
            targetVal: props.targetVal !== undefined ? props.targetVal : -1,
            styleState
        };
    });

    if (options.warn !== false && unknownClasses.length > 0) {
        console.warn(`[Tailwind 0xE001] ${unknownClasses.length} class(es) matched no register bank and were NOT applied:`);
        for (const token of unknownClasses.slice(0, 12)) console.warn(`   - ${token}`);
        console.warn('   Contract: register-plan/23_DOLP_WIRE_CONTRACT.md §8');
    }

    return { components, unknownClasses };
}

class TitanBundler {
    /**
     * Compile VNode screens without a source file or intermediate output.
     * Screen names remain build metadata; the v3 capsule stores one flat
     * component table with page routing carried by each component's meta.
     */
    static bundleVNodes(screenNodes, options = {}) {
        if (!Array.isArray(screenNodes)) throw new TypeError('screenNodes must be an array');
        const baseRegister = options.baseRegister || 0x9000;
        const screens = [];
        const allComponents = [];
        const allNodes = [];
        const stringPool = [];
        const unknownSymbols = [];
        let nextReg = baseRegister;

        for (let screenIndex = 0; screenIndex < screenNodes.length; screenIndex++) {
            const screenNode = screenNodes[screenIndex];
            const hasExplicitPages = (n) => {
                if (!n || typeof n !== 'object') return false;
                const p = n.props || {};
                const isDrawer = p.rx && typeof p.rx === 'object' &&
                    (p.rx.reg === 0x0560 || p.rx.reg === 0x0561 || p.rx.reg === 0x0562 ||
                     p.rx._baseReg === 0x0560 || p.rx._baseReg === 0x0561 || p.rx._baseReg === 0x0562);
                if (!isDrawer && (p.page !== undefined || p.when !== undefined || p.show !== undefined)) return true;
                const ch = Array.isArray(n.children) ? n.children : (Array.isArray(p.children) ? p.children : []);
                return ch.some(hasExplicitPages);
            };
            const rootPageNum = hasExplicitPages(screenNode.node) ? null : (screenNode.pageNum ?? screenIndex);
            const sourceNode = normalizeVNode(screenNode.node, rootPageNum);
            const compiler = new TitanJSXCompiler({
                baseRegister: nextReg,
                symbolProvider: options.symbolProvider || null
            });
            const compiled = compiler.compile(sourceNode);
            const packed = buildDolpComponents(compiled, { ...options, warn: false });
            const screenComponents = packed.components.map(component => Buffer.from(component.header24));
            const stringPoolEntries = compiled.stringPool.map(item => String(item.text || ''));
            const screenData = Buffer.concat(stringPoolEntries.map(text =>
                Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0])])
            ));

            screens.push({
                name: screenNode.name || 'App',
                componentOffset: allComponents.length,
                components: screenComponents,
                data: screenData
            });
            allComponents.push(...packed.components);
            allNodes.push(...compiled.components);
            stringPool.push(...stringPoolEntries);
            unknownSymbols.push(...(compiled.unknownSymbols || []));
            nextReg += compiled.components.length;
            if (nextReg > 0xFFFF) throw new Error('VNode bundle exceeds the 16-bit register address space');
        }

        const serialized = serializeDolp({
            components: allComponents,
            flags: options.flags || 0,
            protocolVer: options.protocolVer !== undefined ? options.protocolVer : PROTOCOL_VER_0301
        });
        return {
            bundleBuffer: serialized.dolpBuffer,
            componentsTable: serialized.componentsTable,
            metaBuffer: serialized.metaBuffer,
            componentCount: allComponents.length,
            componentsCount: allComponents.length,
            binaryLength: allComponents.length * 24,
            protocolVer: serialized.protocolVer,
            screens,
            stringPool,
            nodes: allNodes,
            unknownSymbols
        };
    }

    /**
     * Compile JSX source file into standalone native binary artifacts.
     * @param {string} entryPath - Path to app.jsx or entry JSX file
     * @param {object} options - { outDir, baseRegister, symbolProvider,
     *                             protocolVer, flags, devHost, rightRail }
     */
    static bundle(entryPath, options = {}) {
        const fullPath = path.resolve(process.cwd(), entryPath);
        if (!fs.existsSync(fullPath)) {
            throw new Error(`Entry JSX file not found: ${fullPath}`);
        }

        let rightRailEnabled = options.rightRail;
        if (rightRailEnabled === undefined) {
            for (const cfgName of ['danphe.config.js', 'danphe.config.cjs']) {
                const cfgPath = path.join(path.dirname(fullPath), cfgName);
                if (fs.existsSync(cfgPath)) {
                    try {
                        const rawCfg = require(cfgPath);
                        const cfgObj = (rawCfg && rawCfg.default) || rawCfg || {};
                        const railCfg = (cfgObj.rail && typeof cfgObj.rail === 'object') ? cfgObj.rail : {};
                        if (railCfg.right === false || cfgObj.rightRail === false) {
                            rightRailEnabled = false;
                        }
                    } catch (_) {}
                    break;
                }
            }
        }
        const dolpFlags = (rightRailEnabled === false ? FLAG_RIGHT_RAIL_DISABLED : 0x0000) |
            (options.flags ? (options.flags & 0xFFFE) : 0);

        const source = TitanProjectResolver.resolve(fullPath);
        const baseRegister = options.baseRegister || 0x9000;
        const outDir = options.outDir ? path.resolve(process.cwd(), options.outDir) : path.join(path.dirname(fullPath), 'dist');

        if (!fs.existsSync(outDir)) {
            fs.mkdirSync(outDir, { recursive: true });
        }

        const startTime = process.hrtime.bigint();

        // 1. Compile JSX Tree into 24-byte component stream & string pool
        const compiler = new TitanJSXCompiler({ baseRegister, symbolProvider: options.symbolProvider || null });
        const compiled = compiler.compile(source);

        // 2. String pool size (reported in the symbol map; bytes are not
        //    embedded in the v3 capsule — text lives in the meta section).
        let stringPoolBuf = Buffer.alloc(0);
        if (compiled.stringPool && compiled.stringPool.length > 0) {
            const parts = [];
            for (const item of compiled.stringPool) {
                const text = (item && item.text !== undefined && item.text !== null) ? String(item.text) : '';
                parts.push(Buffer.from(text, 'utf8'));
                parts.push(Buffer.from([0]));
            }
            stringPoolBuf = Buffer.concat(parts);
        }

        // 3. Derive shared dolp component descriptors (text/action/target
        //    fields + Tailwind styleState). Byte packing is DolpWriter's.
        const packed = buildDolpComponents(compiled, options);
        const { components } = packed;
        const unknownClasses = packed.unknownClasses;

        const unknownSymbols = compiled.unknownSymbols || [];
        if (unknownSymbols.length > 0) {
            console.warn(`[Symbol 0xE00C] ${unknownSymbols.length} tx/rx symbol(s) resolved to no register; the tap will do nothing:`);
            for (const name of unknownSymbols.slice(0, 12)) console.warn(`   - ${name}`);
            if (unknownSymbols.length > 12) {
                console.warn(`   ... ${unknownSymbols.length - 12} more. Fix: declare with reg(...) or inject a product symbolProvider.`);
            }
            console.warn('   Contract: register-plan/23_DOLP_WIRE_CONTRACT.md §8');
        }

        // 4. Shared writer: container + layout + meta + XOR32 footer.
        const serialized = serializeDolp({
            components,
            flags: dolpFlags,
            protocolVer: options.protocolVer !== undefined ? options.protocolVer : PROTOCOL_VER_0301
        });
        const dolpBuffer = serialized.dolpBuffer;
        const componentsTable = serialized.componentsTable;
        const metaBuffer = serialized.metaBuffer;

        const dolpPath = path.join(outDir, 'app.dolp');
        fs.writeFileSync(dolpPath, dolpBuffer);

        for (const legacyBin of ['app_layout.bin', 'app_meta.bin']) {
            const p = path.join(outDir, legacyBin);
            if (fs.existsSync(p)) fs.rmSync(p, { force: true });
        }

        // 5. Dynamic Host IP Discovery for Hotpatch (9091) and Relay (9092)
        //    Skipped when options.devHost === false (deterministic builds).
        if (options.devHost !== false) try {
            const { getMainIp } = require('../core-js/dev/NetworkUtils');
            const hostIp = getMainIp();
            fs.writeFileSync(path.join(outDir, 'dev_host.txt'), hostIp.trim(), 'utf8');

            const androidAssets = path.resolve(__dirname, '../android/app/src/main/assets');
            if (fs.existsSync(androidAssets)) {
                fs.writeFileSync(path.join(androidAssets, 'dev_host.txt'), hostIp.trim(), 'utf8');
            }
        } catch (_) {}

        // 6. Generate pure text symbol & wire binding map
        const lines = [];
        lines.push('=== DANPHE-NATIVE PRO WIRE SYMBOL MAP (ZERO JSON) ===');
        lines.push(`Total Components: ${compiled.components.length}`);
        lines.push(`Layout Payload: ${componentsTable.length} Bytes`);
        lines.push(`String Pool Entries: ${compiled.stringPool.length} (${stringPoolBuf.length} Bytes)`);
        lines.push('--------------------------------------------------------------------------------');
        lines.push('| Index | Reg     | Tag        | Opcode | Target Wire Binding      | Wire Slot |');
        lines.push('--------------------------------------------------------------------------------');

        for (let i = 0; i < compiled.components.length; i++) {
            const c = compiled.components[i];
            const regHex = '0x' + c.reg.toString(16).toUpperCase();
            const tag = '<' + c.tag + '>';
            const opHex = '0x' + c.opcode.toString(16).toUpperCase();
            const target = c.props.tx ? `TX: ${c.props.tx}` : (c.props.rx ? `RX: ${c.props.rx}` : '-');
            const slot = c.props.targetSlot !== undefined ? String(c.props.targetSlot) : (c.props.bindSlot !== undefined ? String(c.props.bindSlot) : '-');
            lines.push(`| ${String(i).padStart(5)} | ${regHex.padEnd(7)} | ${tag.padEnd(10)} | ${opHex.padEnd(6)} | ${target.padEnd(24)} | ${slot.padEnd(9)} |`);
        }
        lines.push('--------------------------------------------------------------------------------');

        const mapPath = path.join(outDir, 'symbol_table.txt');
        fs.writeFileSync(mapPath, lines.join('\n'), 'utf8');

        const endTime = process.hrtime.bigint();
        const durationMs = Number(endTime - startTime) / 1000000;

        return {
            dolpPath,
            mapPath,
            dolpBuffer,
            componentsTable,
            metaBuffer,
            componentCount: compiled.components.length,
            stringPoolCount: compiled.stringPool.length,
            protocolVer: serialized.protocolVer,
            durationMs
        };
    }
}

module.exports = TitanBundler;
