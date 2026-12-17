'use strict';

const assert = require('node:assert');
const { renderPanelTag, getClientRuntimeScript } = require('../src/web/PanelWebWidgets');
const DolphinWebEngine = require('../src/web/DolphinWebEngine');

console.log('Testing Web Pure-SISO entity + target CRUD compilation & script syntax...');

// 1. Verify PanelWebWidgets script compiles in JS VM cleanly (no unescaped string/regex mistakes)
const widgetJs = getClientRuntimeScript();
new Function(widgetJs);
assert(widgetJs.includes('__danpheSisoEntityMutation') && widgetJs.includes('__danpheLoadSisoTable'), 'Widget runtime exposes SISO target mutator & loader');
assert(widgetJs.includes('__danpheApiStatus') && widgetJs.includes('danphe-api-bar') && widgetJs.includes('danphe-lotus-wrap') && widgetJs.includes('danphe-api-toast'), 'Widget runtime exposes framework-level API status bar, lotus overlay & toast');
assert(widgetJs.includes("Route not found (404)") && !widgetJs.includes("'Auth/Wire error '"), 'SISO 404 decoder reports Route not found (404) instead of misleading Auth/Wire error');

// 2. Verify <data-table entity="records" editable /> and <schema-form entity="records" target="add" />
const tbl = renderPanelTag('data-table', {
    entity: 'records',
    editable: true,
    columns: 'id:ID,title:Title,status:Status:left:1'
}, {}, '', (s) => s);
assert(tbl.includes('data-entity="records"'), 'data-table preserves data-entity');
assert(tbl.includes('data-crud="1"'), 'data-table enables inline target CRUD controls');
assert(tbl.includes('>Action</th>'), 'data-table adds Action header when crud enabled');

const frm = renderPanelTag('schema-form', {
    entity: 'records',
    target: 'add',
    fields: 'title:text:Title'
}, {}, '', (s) => s);
assert(frm.includes('data-entity="records"'), 'schema-form preserves data-entity');
assert(frm.includes('data-target="add"'), 'schema-form preserves data-target');

// 3. Verify DolphinWebEngine emitted inline script compiles & contains entity attributes + Pure-SISO target dispatch
const engine = new DolphinWebEngine();
const html = engine.renderToWebHTML({
    tag: 'div',
    props: {
        children: [
            {
                tag: 'flip-card',
                props: {
                    entity: 'records',
                    children: [
                        { tag: 'button', props: { target: 'flip', children: 'Edit' } },
                        { tag: 'button', props: { target: 'save', children: 'Save' } },
                        { tag: 'button', props: { target: 'delete', children: 'Delete' } }
                    ]
                }
            }
        ]
    }
}, {});

assert(html.includes('data-entity="records"'), 'DolphinWebEngine preserves data-entity on flip-card');
const scriptBlocks = html.split('<script>').slice(1).map((s) => s.split('</script>')[0]);
assert(scriptBlocks.length >= 1, 'Rendered HTML includes client script block(s)');
for (const sb of scriptBlocks) {
    new Function(sb);
}

console.log('ALL Web Pure-SISO entity + target CRUD checks PASSED!');
