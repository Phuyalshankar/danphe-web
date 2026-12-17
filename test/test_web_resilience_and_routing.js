'use strict';

const assert = require('assert');
const vm = require('vm');
const DolphinWebEngine = require('../src/web/DolphinWebEngine');
const TitanPatro = require('../src/core/TitanPatro');
const WebResilienceRuntime = require('../src/web/WebResilienceRuntime');
const PanelWebWidgets = require('../src/web/PanelWebWidgets');
const h = (tag, props, ...children) => ({ tag, props: props || {}, children });

console.log('🧪 Running Step 9B Web Resilience, Patro, LRU, Error Boundary & Routing Tests...');

// 1. SSR <schema-form> dynamic BS tokens ($BS_TODAY, $BS_MONTH, $BS_MONTH_NAME, $BS_YEAR)
const formHtml = PanelWebWidgets.renderPanelTag('schema-form', {
  entity: 'invoices',
  target: 'add',
  fields: 'bs_date:text:Date:$BS_TODAY,bs_mon:text:Month:$BS_MONTH,bs_mname:text:MName:$BS_MONTH_NAME,bs_yr:text:Yr:$BS_YEAR'
}, {}, '', s => String(s));

const aja = TitanPatro.aja();
assert.ok(formHtml.includes(`value="${aja.isoBs}"`), 'Expected live $BS_TODAY value');
assert.ok(formHtml.includes(`data-bs-default="today"`));
assert.ok(formHtml.includes(`value="${aja.bsMonthStr}"`), 'Expected live $BS_MONTH value');
assert.ok(formHtml.includes(`data-bs-default="month"`));
assert.ok(formHtml.includes(`value="${aja.bsMonthNameEn}"`), 'Expected live $BS_MONTH_NAME value');
assert.ok(formHtml.includes(`value="${aja.year}"`), 'Expected live $BS_YEAR value');
assert.strictEqual(TitanPatro.monthDays(2083, 1), 30);
assert.strictEqual(TitanPatro.monthDays(2083, 2), 32);

// 2. Runtime sandbox verification for __danpheCache LRU, __danpheRunSlot, __danpheOffline, __danphePatro, __danpheI18n
const storage = {};
const events = [];
const sandbox = {
  console, Date, Map, Array, Object, String, Number, JSON,
  localStorage: {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); }
  },
  document: {
    documentElement: { attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, lang: '' },
    querySelectorAll: () => [],
    createElement: (tag) => ({ tag, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, style: {} }),
    dispatchEvent: (ev) => events.push(ev.type)
  },
  CustomEvent: function(type, init) { this.type = type; this.detail = init && init.detail; },
  state: {},
  addEventListener: () => {}
};
sandbox.window = sandbox;
vm.runInNewContext(WebResilienceRuntime.getClientScript(), sandbox);

// 2a. Bounded LRU eviction (MAX = 128)
for (let i = 0; i < 140; i++) sandbox.__danpheCache.set('k:' + i, { n: i });
assert.strictEqual(sandbox.__danpheCache.size(), 128, 'LRU cache MUST stay bounded at 128 entries');
assert.strictEqual(sandbox.__danpheCache.evictionCount(), 12, 'Expected 12 evicted entries');
assert.strictEqual(sandbox.__danpheCache.get('k:0', 60000), undefined, 'Oldest key k:0 must be evicted');
assert.deepStrictEqual(sandbox.__danpheCache.get('k:139', 60000), { n: 139 });
sandbox.__danpheCache.invalidate('k:13');
assert.strictEqual(sandbox.__danpheCache.get('k:139', 60000), undefined, 'Prefix invalidate must drop k:139');

// 2b. Slot Error Boundary isolates thrown errors without throwing outward
const mockSlot = {
  id: 'slot-test',
  attrs: {},
  children: [],
  setAttribute(k, v) { this.attrs[k] = v; },
  removeAttribute(k) { delete this.attrs[k]; },
  querySelector() { return null; },
  appendChild(ch) { this.children.push(ch); }
};
const crashed = sandbox.__danpheRunSlot(mockSlot, () => { throw new Error('Simulated slot crash'); });
assert.strictEqual(crashed, null);
assert.strictEqual(mockSlot.attrs['data-slot-error'], '1');
assert.ok(mockSlot.children[0].textContent.includes('Simulated slot crash'));
assert.ok(events.includes('danphe:slot-error'));

// 2c. Live Patro in browser runtime
const bToday = sandbox.__danphePatro.today();
assert.strictEqual(bToday.isoBs, aja.isoBs);

// 2d. i18n locale switching (0x00B0)
sandbox.__danpheI18n.register({ en: { save: 'Save' }, ne: { save: 'सुरक्षित गर्नुहोस्' } });
assert.strictEqual(sandbox.__danpheI18n.t('save'), 'Save');
sandbox.__danpheI18n.setLocale('ne');
assert.strictEqual(sandbox.__danpheI18n.t('save'), 'सुरक्षित गर्नुहोस्');
assert.strictEqual(sandbox.state['0x00b0'], 'ne');
assert.strictEqual(sandbox.document.documentElement.lang, 'ne');

// 3. Full HTML render compiles cleanly with zero errors + includes notPage (!0) & data-tx-meta check
const engine = new DolphinWebEngine();
const pageHtml = engine.renderToWebHTML(
  h('div', { id: 'root-shell' },
    h('aside', { id: 'side', rx: 'nav', notPage: 'login' }, 'Sidebar'),
    h('button', { tx: '10', val: '1', 'data-tx-meta': 'sub=a' }, 'A'),
    h('button', { tx: '10', val: '1', 'data-tx-meta': 'sub=b' }, 'B')
  ),
  { title: 'Resilience Spec' }
);
assert.ok(pageHtml.includes('__danpheCache'), 'Compiled HTML must include __danpheCache');
assert.ok(pageHtml.includes('__danpheRunSlot'), 'Compiled HTML must include __danpheRunSlot');
assert.ok(pageHtml.includes('__danpheI18n'), 'Compiled HTML must include __danpheI18n');
assert.ok(pageHtml.includes('__danphePatro'), 'Compiled HTML must include __danphePatro');
assert.ok(pageHtml.includes('page="!0"') || pageHtml.includes('page="!login"'), 'notPage compiled');

console.log('✅ All Step 9B Web Resilience, Patro, LRU, Error Boundary & Routing Tests PASSED!');
