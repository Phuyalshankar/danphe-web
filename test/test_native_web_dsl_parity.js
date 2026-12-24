'use strict';

const assert = require('assert');
const TitanRegisters = require('../src/registers/TitanRegisters');
const { reg: storeReg } = require('../src/core/store');
const TitanJSX = require('../src/core/TitanJSX');
const { DanpheParser } = require('../src/parser');
const DolphinWebEngine = require('../src/web/DolphinWebEngine');

console.log('🧪 Testing 100% Native <-> Web Syntax Parity...');

TitanRegisters.resetDynamicRegistry();

// 1. Native reg('nav { home, sensors }'), reg('ats { mainsV, dgV }', 0x8300), reg('nav(a, b)'), and reg('nav:: a, b')
const navBrace = TitanRegisters.reg('nav { home, sensors, settings }');
assert.strictEqual(navBrace.reg, 10, 'nav route register must default to 10 (SYS_ROUTE)');
assert.strictEqual(navBrace.isRoute, true);
assert.strictEqual(navBrace.home.val, 0);
assert.strictEqual(navBrace.sensors.val, 1);
assert.strictEqual(navBrace.settings.fullName, 'nav::settings');

const ats = TitanRegisters.reg('ats { mainsV, dgV }', 0x8300);
assert.strictEqual(ats._baseReg, 0x8300);
assert.strictEqual(ats.mainsV.reg, 0x8300);
assert.strictEqual(ats.dgV.slot, 2);

const navParen = TitanRegisters.reg('route(alpha, beta)');
assert.strictEqual(navParen.reg, 10);
assert.strictEqual(navParen.beta.val, 1);

const navArr = TitanRegisters.reg('nav', ['one', 'two']);
assert.strictEqual(navArr.reg, 10);
assert.strictEqual(navArr.two.val, 1);

// 2. store.js reg(...) handles Native { ... } & ( ... ) cleanly
const sNav = storeReg('nav { overview, grid }');
sNav.overview = 'active';
assert.strictEqual(sNav.overview, 'active');

// 3. TitanJSX.transpileJSX & DanpheParser accept both `reg form { a, b }` and `reg form:: a, b`
const transpiledBrace = TitanJSX.transpileJSX(`
reg route { home, sensors };
function App() { return <div rx={route} page={0}><button tx={route} val="1">Go</button></div>; }
`);
assert(transpiledBrace.includes("reg('route:: home, sensors')"), 'transpileJSX should compile brace reg declaration');

const parsedAst = DanpheParser.parse(`reg panel { pr, kw }`);
assert.strictEqual(parsedAst.body[0].type, 'RegisterDeclaration');
assert.strictEqual(parsedAst.body[0].id, 'panel');
assert.deepStrictEqual(parsedAst.body[0].fields, ['pr', 'kw']);

// 4. DolphinWebEngine.renderToWebHTML handles Native JSX props identically:
//    <div rx={navBrace} page={0}>, <button tx={navBrace} val="1">, <gauge rx={ats.mainsV} />
const vnode = TitanJSX.h(
  'div',
  { className: 'w-full' },
  TitanJSX.h('div', { rx: navBrace, page: 0 }, 'Home Screen'),
  TitanJSX.h('div', { rx: navBrace, page: 1 }, 'Sensors Screen'),
  TitanJSX.h('button', { tx: navBrace, val: '1' }, 'Open Sensors'),
  TitanJSX.h('button', { tx: navBrace.settings }, 'Settings'),
  TitanJSX.h('gauge', { rx: ats.mainsV, label: 'Mains V', min: 0, max: 300, value: 230 })
);

const html = DolphinWebEngine.renderToWebHTML(vnode, { screens: ['home', 'sensors', 'settings'] }, { '10': 0 });
assert(!html.includes('[object Object]'), 'Web HTML must never leak [object Object] for FormRegister rx/tx');
assert(html.includes('data-route-reg="10"'), 'Route wrapper must emit data-route-reg="10"');
assert(html.includes('page="0"') && html.includes('page="1"'), 'Numeric page indices must survive into HTML');
assert(!html.includes('tb-text="nav"'), 'Route wrapper must NOT emit tb-text (would wipe child elements)');
assert(html.includes('data-action="bus:write:10:1"'), 'Native tx={route} val="1" must emit bus:write:10:1');
assert(html.includes('data-tx-val="1"'), 'Native val="1" must map to data-tx-val="1"');
assert(html.includes('Mains V'), '0x58 Native <gauge> must render on Web');
assert(html.includes('reg >= 0x0560 && reg <= 0x0563'), 'Client runtime must support Native drawer registers (0x0560-0x0563)');

// 5. Platform target filtering parity on Web: keep target="web"/target="flip", drop target="native"/!web/<nativeonly>
const targetVNode = TitanJSX.h(
  'div',
  { className: 'root-shell' },
  TitanJSX.h('header', { target: 'web', className: 'web-only-header' }, 'Web Navbar'),
  TitanJSX.h('div', { target: 'native', className: 'native-only-bar' }, 'Native Compact Bar'),
  TitanJSX.h('div', { target: 'mobile,android' }, 'Mobile Android Box'),
  TitanJSX.h('div', { target: 'web,!web' }, 'Force Excluded'),
  TitanJSX.h('nativeonly', {}, 'Native Tag Box'),
  TitanJSX.h('div', { target: 'flip' }, 'Card Front')
);
const targetHtml = DolphinWebEngine.renderToWebHTML(targetVNode, {}, {});
assert(targetHtml.includes('Web Navbar'), 'target="web" must render on Web');
assert(targetHtml.includes('Card Front'), 'CARD_TARGETS target="flip" must render on Web');
assert(!targetHtml.includes('Native Compact Bar'), 'target="native" must NOT render on Web');
assert(!targetHtml.includes('Mobile Android Box'), 'target="mobile,android" must NOT render on Web');
assert(!targetHtml.includes('Force Excluded'), 'target="!web" must NOT render on Web');
assert(!targetHtml.includes('Native Tag Box'), '<nativeonly> must NOT render on Web');

console.log('✅ All 100% Native <-> Web Syntax Parity checks PASSED!');
