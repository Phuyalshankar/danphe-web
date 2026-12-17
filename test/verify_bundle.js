'use strict';

const assert = require('node:assert/strict');
const { pipeline } = require('../src/index');
const DolpReader = require('../src/dolp/core-js/dolp/DolpReader');

const sharedAppVNode = {
  tag: 'container',
  props: { className: 'p-4 max-w-md mx-auto w-full bg-slate-950' },
  children: [
    {
      tag: 'vstack',
      props: { gap: 4, className: 'bg-slate-900 p-5 rounded-2xl border border-slate-800 w-full' },
      children: [
        {
          tag: 'hstack',
          props: { justify: 'between', className: 'w-full items-center' },
          children: [
            { tag: 'h1', props: { className: 'text-2xl font-bold text-sky-400' }, text: 'Danphe Native HMI' },
            { tag: 'spacer' },
            { tag: 'button', props: { tx: 1, className: 'bg-emerald-600 px-4 py-2 rounded-xl text-white font-bold' }, text: 'Power ON' }
          ]
        },
        { tag: 'thorvg', props: { className: 'w-full h-36 rounded-xl', action: 'tap:vector_card', svg: '<svg viewBox="0 0 400 140"><rect width="400" height="140"/></svg>' } },
        { tag: 'divider' },
        {
          tag: 'vstack',
          props: { gap: 3, className: 'w-full' },
          children: [
            { tag: 'text', props: { className: 'text-base font-medium text-slate-300' }, text: 'Master Speed / Throttle:' },
            { tag: 'text', props: { rx: 512, className: 'text-4xl font-mono font-bold text-emerald-400 py-1' }, text: '128' },
            { tag: 'slider', props: { tx: 512, min: 0, max: 255, initialValue: 128 } }
          ]
        }
      ]
    }
  ]
};

const result = pipeline.toAndroid(sharedAppVNode, 'Home');
const parsed = DolpReader.parseDolpFull(result.bundleBuffer);
const headers = parsed.headers;

assert.equal(parsed.version, 0x0301);
assert.equal(parsed.componentCount, result.componentsCount);
assert.equal(result.binaryLength, result.componentsCount * 24);
assert.ok(headers.some(header => header.opcode === 0x20), 'button opcode is in the canonical map');
assert.ok(headers.some(header => header.opcode === 0x34), 'SVG uses the canonical SVG opcode');
assert.ok(parsed.meta.some(meta => meta.text === 'Danphe Native HMI'));
assert.ok(parsed.meta.some(meta => meta.text === 'Power ON'));

const pendingChildren = [1];
for (const header of headers) {
  while (pendingChildren.length && pendingChildren[pendingChildren.length - 1] === 0) pendingChildren.pop();
  assert.ok(pendingChildren.length, 'no component appears outside the root tree');
  pendingChildren[pendingChildren.length - 1]--;
  if (header.childCount > 0) pendingChildren.push(header.childCount);
}
while (pendingChildren.length && pendingChildren[pendingChildren.length - 1] === 0) pendingChildren.pop();
assert.equal(pendingChildren.length, 0, 'component child counts consume the full tree');
console.log(`Canonical v${parsed.versionString}: ${parsed.componentCount} components, ${result.bundleBuffer.length} bytes; metadata/checksum/tree verified.`);
