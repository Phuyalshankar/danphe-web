'use strict';

/**
 * SharedJsxCompiler — Single Shared JSX -> Production Web HTML5 Compiler
 * Compiles `danphe-native-pro`-compatible `.jsx` trees (`ui/app.jsx` + `ui/pages/*.jsx`)
 * directly through DolphinWebEngine with isolated symbolic register allocation.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const TitanJSX = require('../core/TitanJSX');
const TitanRegisters = require('../registers/TitanRegisters');
const DolphinWebEngine = require('./DolphinWebEngine');

const NESTED_TAB_BASE = 0x0542;
const NESTED_TAB_MAX = 0x055F;

function createIsolatedReg(declaredRegisters, symbolProvider) {
  let nextSubTab = NESTED_TAB_BASE;
  let nextDynamic = 0x8100;
  const domainBases = {};

  return function scopedReg(schema, explicitBase) {
    // 1. Register-backed Dynamic Array: const data = reg([...])
    if (Array.isArray(schema)) {
      const baseAddr = explicitBase !== undefined ? explicitBase : nextDynamic++;
      const list = schema.slice();
      const handle = {
        _isRegList: true,
        _name: 'list_' + baseAddr.toString(16),
        reg: baseAddr,
        slot: 0,
        items: list,
        get length() { return list.length; },
        map(fn) { return list.map(fn); },
        push(item) { list.push(item); return list.length; },
        set(idx, item) { if (idx >= 0 && idx < list.length) list[idx] = item; return this; },
        del(idx) { if (idx >= 0 && idx < list.length) list.splice(idx, 1); return this; },
        clear() { list.length = 0; return this; }
      };
      declaredRegisters[handle._name] = handle;
      return handle;
    }

    const cleaned = String(schema || '').replace(/^reg\s+/i, '').replace(/;+$/, '').trim();
    const matchName = cleaned.match(/^([A-Za-z0-9_]+)\s*(\{|\(|::)/);
    const formName = matchName ? matchName[1].trim() : '';
    const lowName = formName.toLowerCase();

    let resolvedBase = explicitBase;
    if (resolvedBase === undefined && symbolProvider && typeof symbolProvider.getSymbolReg === 'function' && formName) {
      const symAddr = symbolProvider.getSymbolReg(formName);
      if (typeof symAddr === 'number' && symAddr > 0) {
        resolvedBase = symAddr;
      }
    }
    if (resolvedBase === undefined && formName) {
      if (lowName === 'nav' || lowName === 'route') {
        resolvedBase = 10;
      } else if (domainBases[lowName] !== undefined) {
        resolvedBase = domainBases[lowName];
      } else if (lowName.endsWith('tab') || lowName.endsWith('route') || lowName.endsWith('nav')) {
        resolvedBase = nextSubTab <= NESTED_TAB_MAX ? nextSubTab++ : nextDynamic++;
      } else {
        resolvedBase = nextDynamic++;
      }
      domainBases[lowName] = resolvedBase;
    }

    const handle = TitanRegisters.reg(schema, resolvedBase);
    if (handle && handle._name) {
      declaredRegisters[handle._name] = handle;
    } else if (handle && typeof handle === 'object') {
      Object.keys(handle).forEach((k) => { declaredRegisters[k] = handle[k]; });
    }
    return handle;
  };
}

function rewriteEsmModule(transpiledCode) {
  const withImports = transpiledCode
    .replace(/import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"];?/g, (m, name, spec) => {
      if (spec.endsWith('.dolphin')) return '';
      return `const ${name} = __importDep(${JSON.stringify(spec)});`;
    })
    .replace(/import\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, (m, names, spec) => {
      if (spec.endsWith('.dolphin')) return '';
      return `const { ${names} } = __importDep(${JSON.stringify(spec)});`;
    });
  const modExp = TitanJSX.transformModuleExports(withImports);
  const exportTail = modExp.exportExpr
    ? `\nconst __danpheExp = (typeof ${modExp.exportExpr} !== 'undefined') ? ${modExp.exportExpr} : undefined;\nif (__danpheExp !== undefined) { module.exports = __danpheExp; if (__danpheExp && (typeof __danpheExp === 'object' || typeof __danpheExp === 'function')) module.exports.default = __danpheExp; }\n`
    : '';
  return modExp.code + exportTail;
}

function resolveImportPath(specifier, fromDir) {
  if (!specifier.startsWith('.')) {
    return require.resolve(specifier, { paths: [fromDir] });
  }
  const base = path.resolve(fromDir, specifier);
  const candidates = [base, base + '.jsx', base + '.js', path.join(base, 'index.jsx'), path.join(base, 'index.js')];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  throw new Error(`SharedJsxCompiler: Cannot resolve module '${specifier}' from ${fromDir}`);
}

class SharedJsxCompiler {
  constructor(options = {}) {
    this.webEngine = options.webEngine || new DolphinWebEngine();
  }

  compileFile(entryFile, options = {}) {
    const absEntry = path.resolve(entryFile);
    const declaredRegisters = {};
    const moduleCache = new Map();
    const scopedReg = createIsolatedReg(declaredRegisters, options.symbolProvider || null);

    const loadModule = (filePath) => {
      const absPath = path.resolve(filePath);
      if (moduleCache.has(absPath)) return moduleCache.get(absPath).exports;

      const mod = { exports: {} };
      moduleCache.set(absPath, mod);

      if (!absPath.endsWith('.jsx')) {
        mod.exports = require(absPath);
        return mod.exports;
      }

      const raw = fs.readFileSync(absPath, 'utf8');
      const transpiled = TitanJSX.transpileJSX(raw);
      const body = rewriteEsmModule(transpiled);
      const dir = path.dirname(absPath);

      const __importDep = (spec) => {
        const target = resolveImportPath(spec, dir);
        return loadModule(target);
      };

      const sandbox = {
        module: mod,
        exports: mod.exports,
        require: (id) => (id.startsWith('.') ? __importDep(id) : require(id)),
        __importDep,
        reg: scopedReg,
        defineRegisters: scopedReg,
        h: TitanJSX.h,
        html: TitanJSX.html,
        React: { createElement: TitanJSX.h, Fragment: ({ children }) => children },
        TitanJSX,
        TitanWidgets: TitanJSX.TitanWidgets || {},
        TitanPatro: TitanJSX.TitanPatro || {},
        TitanCSS: TitanJSX.TitanCSS || {},
        console,
        Buffer,
        Math,
        JSON,
        Date,
        Array,
        Object,
        String,
        Number,
        Boolean,
        parseInt,
        parseFloat,
        isNaN
      };

      const wrapped = `(function(module, exports, require, __importDep, reg, defineRegisters, h, html, React, TitanJSX, TitanWidgets, TitanPatro, TitanCSS) {\n${body}\n})`;
      const compiledFn = vm.runInThisContext(wrapped, { filename: absPath });
      compiledFn(
        sandbox.module,
        sandbox.exports,
        sandbox.require,
        sandbox.__importDep,
        sandbox.reg,
        sandbox.defineRegisters,
        sandbox.h,
        sandbox.html,
        sandbox.React,
        sandbox.TitanJSX,
        sandbox.TitanWidgets,
        sandbox.TitanPatro,
        sandbox.TitanCSS
      );
      return mod.exports;
    };

    const rootExport = loadModule(absEntry);
    const AppFn = typeof rootExport === 'function' ? rootExport : (rootExport && rootExport.default);
    if (typeof AppFn !== 'function') {
      throw new Error(`SharedJsxCompiler: Entry '${absEntry}' must export default a component function`);
    }

    const rootVNode = TitanJSX.h(AppFn, options.props || {});
    const navReg = declaredRegisters.nav || declaredRegisters.route;
    const autoScreens = (navReg && navReg._fields instanceof Map)
      ? Array.from(navReg._fields.keys()).map((k) => k.toLowerCase())
      : undefined;

    const seoConfig = {
      screens: autoScreens,
      ...(options.seo || {})
    };
    const initialState = { ...(options.initialState || {}) };
    if (autoScreens && autoScreens.length && initialState.nav === undefined) {
      initialState.nav = autoScreens[0];
      initialState['10'] = '0';
    }

    const html = this.webEngine.renderToWebHTML(rootVNode, seoConfig, initialState);
    return {
      html,
      vnode: rootVNode,
      declaredRegisters,
      screens: seoConfig.screens || []
    };
  }
}

module.exports = SharedJsxCompiler;
