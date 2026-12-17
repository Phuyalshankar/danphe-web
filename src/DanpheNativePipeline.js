'use strict';

/**
 * 🦚 DANPHE NATIVE PIPELINE (DanpheNativePipeline.js)
 * ─────────────────────────────────────────────────────────────
 * The Pure Multi-Platform Compiler & Nervous Backbone.
 * Takes a Single Shared JSX View and compiles directly into:
 *   1. Web (HTML5 / Auto-Layout / SEO / TitanJSX)
 *   2. Android (24-byte Binary .dolp / Kotlin Native)
 *   3. Embedded (LVGL 9 / Samsung ThorVG / Pure C++)
 * All linked together via Titan-Bus 16-Bit Register Serial Highway!
 */

const DolphinWebEngine = require('./web/DolphinWebEngine');
const SharedJsxCompiler = require('./web/SharedJsxCompiler');
const TitanLvglCompiler = require('./compiler/TitanLvglCompiler');
const TitanBundler = require('./dolp/bundle/TitanBundler');

// Load Titan-Bus-Client Core (Standalone Internal first, Fallback to external)
let titanBusClient = null;
try {
  titanBusClient = require('./core');
} catch (e) {
  try {
    titanBusClient = require('../../titan-bus-client');
  } catch (e2) {}
}

class DanpheNativePipeline {
  constructor() {
    this.webEngine = new DolphinWebEngine();
    this.sharedJsxCompiler = new SharedJsxCompiler({ webEngine: this.webEngine });
    this.lvglCompiler = new TitanLvglCompiler();
  }

  /**
   * 🌐 1. Compile Shared JSX to Production Web HTML5
   */
  toWeb(vnode, seoOptions = {}, initialState = {}) {
    return this.webEngine.renderToWebHTML(vnode, seoOptions, initialState);
  }

  /**
   * 🌐 1b. Compile Single Shared JSX File (+ ./pages/*) directly to Web HTML5
   */
  compileSharedJsx(entryFile, options = {}) {
    return this.sharedJsxCompiler.compileFile(entryFile, options);
  }

  /**
   * 📱 2. Compile Shared JSX to Android Native Binary (.dolp)
   */
  toAndroid(vnode, screenName = 'App') {
    function expandVNode(node) {
      if (!node) return node;
      if (Array.isArray(node)) return node.map(expandVNode).filter(Boolean);
      if (node.props) {
        const target = String(node.props.target || node.props.platform || '').toLowerCase().trim();
        if (target === 'web' || target === 'browser' || node.tag === 'webonly') return null;
      }
      if (typeof node.tag === 'function') {
        return expandVNode(node.tag({ ...(node.props || {}), children: node.children || [] }));
      }
      if (node.children && Array.isArray(node.children)) {
        return {
          ...node,
          children: node.children.map(expandVNode).filter(Boolean)
        };
      }
      return node;
    }

    vnode = expandVNode(vnode);

    // Separate Drawer from Master App View
    let drawerNode = null;
    let mainAppNode = vnode;

    if (vnode && vnode.children && Array.isArray(vnode.children)) {
      const drawerIdx = vnode.children.findIndex(c => c && (
        c.tag === 'drawer' || c.tag === 'MainDrawer' ||
        (c.props && (c.props['data-screen'] === 'MainDrawer' || c.props.screen === 'MainDrawer' || c.props.isDrawer))
      ));
      if (drawerIdx !== -1) {
        drawerNode = vnode.children[drawerIdx];
        const newChildren = [...vnode.children];
        newChildren.splice(drawerIdx, 1);
        mainAppNode = { ...vnode, children: newChildren };
      }
    }

    const screens = [{
      name: screenName || 'App',
      node: mainAppNode,
      pageNum: 0
    }];
    if (drawerNode) {
      screens.push({
        name: 'MainDrawer',
        node: drawerNode,
        pageNum: 1
      });
    }

    return TitanBundler.bundleVNodes(screens, { baseRegister: 0x9000 });
  }

  /**
   * 📟 3. Compile Shared JSX to Embedded LVGL C++ Screen
   */
  toLvgl(vnode, screenName = 'MainScreen') {
    return this.lvglCompiler.compileToCpp(vnode, screenName);
  }

  /**
   * ⚡ 4. Create Titan-Bus Relay / Diode Transceiver
   */
  createRelay(options = {}) {
    return new titanBusClient.TitanRelay(options);
  }

  createDiode(engine, options = {}) {
    return new titanBusClient.TitanDiode(engine, options);
  }
}

module.exports = DanpheNativePipeline;
