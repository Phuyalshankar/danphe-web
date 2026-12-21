'use strict';

/**
 * Verifies the DolphinCSS / Tailwind class coverage plan (plan.md §९,
 * register-plan/02 §6 + §11):
 *  - Dimension bank encodes w-1/2..w-3/4, h-full, h-screen (and h-* fractions).
 *  - DolphinCSS layout shorthands center / col-center / row-center decode with
 *    direction + justify + items + gravity parity.
 *  - WebCSS emits matching base rules (including escaped fraction selectors).
 *  - DolphinWebEngine inline mapping never parses fractions with parseFloat.
 */

const assert = require('assert');
const Tailwind12BankRegistry = require('../src/dolp/core-js/tailwind/Tailwind12BankRegistry');
const DolphinWebEngine = require('../src/web/DolphinWebEngine');
const WebCSS = require('../src/web/WebCSS');

console.log('========================================================');
console.log('  DOLPHINCSS / TAILWIND CLASS COVERAGE PLAN TEST');
console.log('========================================================');

// 1. Dimension encoding (register-plan/02 §11, register 0x200A)
const fractions = {
    'w-1/2': ['width', 0xFFF0], 'w-1/3': ['width', 0xFFF1],
    'w-2/3': ['width', 0xFFF2], 'w-1/4': ['width', 0xFFF3],
    'w-3/4': ['width', 0xFFF4], 'h-1/2': ['height', 0xFFF0],
    'h-1/3': ['height', 0xFFF1], 'h-2/3': ['height', 0xFFF2],
    'h-1/4': ['height', 0xFFF3], 'h-3/4': ['height', 0xFFF4],
    'w-full': ['width', 0xFFFF], 'h-full': ['height', 0xFFFF],
    'w-screen': ['width', 0xFFFD], 'h-screen': ['height', 0xFFFD],
    'w-auto': ['width', 0xFFFE], 'h-auto': ['height', 0xFFFE],
    'w-fit': ['width', 0xFFFE], 'h-fit': ['height', 0xFFFE]
};
for (const [token, [axis, code]] of Object.entries(fractions)) {
    const st = Tailwind12BankRegistry.parseClasses(token);
    assert.strictEqual(st[axis], code, `${token} must decode to ${axis}=${code}`);
    assert.strictEqual(st.unknownTokens.length, 0, `${token} must be known`);
}
console.log('[OK] 1. Fraction/full/screen/auto/fit dimension tokens decode to 0xFFF0..0xFFFF');

// 2. DolphinCSS layout shorthands (0x2005 dir + 0x2006/gravity)
const combos = {
    'center':          { dir: 1, justify: 2, items: 2, gravity: 3 },
    'flex-center':     { dir: 1, justify: 2, items: 2, gravity: 3 },
    'row-center':      { dir: 1, justify: 2, items: 2, gravity: 3 },
    'flex-row-center': { dir: 1, justify: 2, items: 2, gravity: 3 },
    'col-center':      { dir: 0, justify: 2, items: 2, gravity: 3 },
    'flex-col-center': { dir: 0, justify: 2, items: 2, gravity: 3 },
    'flexcol-center':  { dir: 0, justify: 2, items: 2, gravity: 3 }
};
for (const [token, expected] of Object.entries(combos)) {
    const st = Tailwind12BankRegistry.parseClasses(token);
    for (const key of Object.keys(expected)) {
        assert.strictEqual(st[key], expected[key], `${token}.${key} mismatch`);
    }
    assert.strictEqual(st.unknownTokens.length, 0, `${token} must be known`);
}
console.log('[OK] 2. center / col-center / row-center family resolves with full parity');

// 3. WebCSS base rules
const css = WebCSS.getBaseStyles();
const selectors = [
    '.center, .flex-center',
    '.col-center, .flex-col-center, .flexcol-center',
    '.row-center, .flex-row-center',
    '.w-full {', '.h-full {', '.w-screen {', '.h-screen {',
    '.min-h-screen {', '.max-h-screen {', '.w-auto {', '.h-auto {',
    '.w-fit {', '.h-fit {',
    '.w-1\\/2 {', '.w-1\\/3 {', '.w-2\\/3 {', '.w-1\\/4 {', '.w-3\\/4 {',
    '.h-1\\/2 {', '.h-1\\/3 {', '.h-2\\/3 {', '.h-1\\/4 {', '.h-3\\/4 {',
    '#root { width: 100%; height: 100%; }'
];
for (const sel of selectors) {
    assert.ok(css.includes(sel), `WebCSS missing selector: ${sel}`);
}
console.log('[OK] 3. WebCSS emits layout shorthands + sizing utilities');

// 4. DolphinWebEngine inline mapping: no parseFloat fraction bug
const inline = DolphinWebEngine.prototype._classNameToStyle.call(
    {}, 'w-1/2 w-1/4 w-3/4 h-full h-screen h-1/2 col-center row-center center w-4'
);
assert.ok(!inline.includes('width:4px'), 'w-1/2 must never turn into width:4px');
assert.ok(inline.includes('width:50%'), 'w-1/2 must map to width:50%');
assert.ok(inline.includes('width:25%'), 'w-1/4 must map to width:25%');
assert.ok(inline.includes('width:75%'), 'w-3/4 must map to width:75%');
assert.ok(inline.includes('height:100%'), 'h-full must map to height:100%');
assert.ok(inline.includes('height:100vh'), 'h-screen must map to height:100vh');
assert.ok(inline.includes('height:50%'), 'h-1/2 must map to height:50%');
assert.ok(inline.includes('flex-direction:column;align-items:center;justify-content:center'), 'col-center inline style');
assert.ok(inline.includes('flex-direction:row;align-items:center;justify-content:center'), 'row-center/center inline style');
assert.ok(inline.includes('width:16px'), 'plain numeric w-4 still maps to 4px scale');
console.log('[OK] 4. Inline engine mapping fixes fraction bug and supports layout shorthands');

// 5. SSR/client default theme consistency (no forced Everest photo wallpaper)
const html = DolphinWebEngine.renderToWebHTML(
    { tag: 'div', props: { className: 'w-full h-full bg-blue-500' }, children: [] },
    { title: 't' },
    {}
);
assert.ok(html.includes('<body class="bg-danphe">'), 'SSR body must default to bg-danphe');
assert.ok(html.includes('width:100%;height:100%;background-color:#3b82f6'), 'bg-blue-500 + sizing inline style emitted');
assert.ok(!html.includes("localStorage.getItem('danphe_theme') || 'everest'"), 'client must not force Everest photo by default');
assert.ok(html.includes("localStorage.getItem('danphe_theme') || 'danphe'"), 'client fallback matches SSR default');
console.log('[OK] 5. SSR/client theme fallback consistent (no forced wallpaper)');

// 6. Uncoloured card / input / filled default surfaces (never black / invisible)
assert.ok(css.includes('--danphe-card-bg: #1e293b;'), 'dark card default surface token missing');
assert.ok(css.includes('--danphe-field-bg: #0f172a;'), 'dark field default surface token missing');
assert.ok(css.includes('--danphe-filled-bg: #334155;'), 'dark filled default surface token missing');
assert.ok(css.includes('html[data-theme][data-theme-mode="dark"]'), 'dark theme token override missing');
const darkTokenBlock = css.slice(css.indexOf('html[data-theme][data-theme-mode="dark"]'));
assert.ok(darkTokenBlock.includes('--color-surface: #1e293b;'), 'dark --color-surface must not stay near-black');
assert.ok(darkTokenBlock.includes('--color-input-bg: #0f172a;'), 'dark --color-input-bg must not stay near-black');
const cardBlock = css.slice(css.indexOf('        .card {'), css.indexOf('        /* 🧊 DolphinCSS Authentic Translucent Glass Engine'));
assert.ok(cardBlock.includes('background-color: var(--danphe-card-bg);'), 'uncoloured .card needs default surface');
assert.ok(cardBlock.includes('border: 1px solid var(--danphe-card-border);'), 'uncoloured .card needs default border');
assert.ok(!cardBlock.includes('background-color: transparent'), 'uncoloured .card must not be transparent');
const fieldBlock = css.slice(css.indexOf('        input:where('), css.indexOf('        input::placeholder'));
assert.ok(fieldBlock.includes('appearance: none;'), 'plain inputs must not keep native appearance');
assert.ok(fieldBlock.includes('background-color: var(--danphe-field-bg);'), 'plain inputs need default field surface');
assert.ok(fieldBlock.includes('border: 1px solid var(--danphe-field-border);'), 'plain inputs need default border');
const filledBlock = css.slice(css.indexOf('        .filled {'), css.indexOf('        .filled:active {'));
assert.ok(filledBlock.includes('background-color: var(--danphe-filled-bg);'), 'uncoloured .filled needs default surface');
const lightBlock = css.slice(css.indexOf('body.bg-light, .theme-light, [data-theme-mode="light"] {'));
assert.ok(lightBlock.includes('--danphe-card-bg: rgba(255, 255, 255, 0.92);'), 'light card default surface token missing');
assert.ok(lightBlock.includes('--danphe-field-bg: #ffffff;'), 'light field default surface token missing');
console.log('[OK] 6. WebCSS uncoloured card / input / filled defaults emit neutral slate + light tokens');

// 7. Light background utilities must emit readable default text (no white-on-white headings)
const whiteCardStyle = DolphinWebEngine.prototype._classNameToStyle.call({}, 'card bg-white w-1/2 p-8');
assert.ok(whiteCardStyle.includes('background-color:#ffffff'), 'bg-white inline style missing');
assert.ok(whiteCardStyle.includes('color:#0f172a'), 'bg-white must default to dark text for readability');
const darkCardStyle = DolphinWebEngine.prototype._classNameToStyle.call({}, 'card');
assert.ok(!darkCardStyle.includes('color:#0f172a'), 'uncoloured card keeps theme text colour');
const explicitWhite = DolphinWebEngine.prototype._classNameToStyle.call({}, 'bg-white text-white');
assert.ok(explicitWhite.includes('color:#ffffff'), 'explicit text-white must still win');
assert.ok(!explicitWhite.includes('color:#0f172a'), 'explicit text colour must not be overridden by auto contrast');
const translucentWhite = DolphinWebEngine.prototype._classNameToStyle.call({}, 'bg-white/10');
assert.ok(!translucentWhite.includes('color:#0f172a'), 'translucent dark-tinted background must not force dark text');
console.log('[OK] 7. Light bg utilities default to readable dark text; explicit text-* still wins');

console.log('\nALL DOLPHINCSS CLASS COVERAGE TESTS PASSED!');
