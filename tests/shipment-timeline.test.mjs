import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const result = await build({ entryPoints: ['src/components/storefront/ShipmentTimeline.js'], bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', loader: { '.js': 'jsx' }, jsx: 'automatic' });
const mod = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
const render = (tracking, orderStatus = 'confirmed') => renderToStaticMarkup(React.createElement(mod.exports.default, { tracking, orderStatus }));

test('tracking shows carrier estimate only when supplied and valid', () => {
  const withEta = render({ courierProvider: 'Delhivery', courierStatus: 'In Transit', expectedDeliveryDate: '2026-12-05T10:00:00Z', events: [] });
  assert.match(withEta, /Expected delivery/);
  assert.match(withEta, /5 Dec 2026/);
  assert.doesNotMatch(render({ courierProvider: 'Delhivery', events: [] }), /Expected delivery/);
  assert.doesNotMatch(render({ expectedDeliveryDate: 'not-a-date', events: [] }), /Expected delivery/);
});
test('return-to-origin delivery is labelled as a return and not a customer delivery', () => {
  const html = render({ courierStatus: 'Delivered', statusType: 'RT', expectedDeliveryDate: '2026-12-05', events: [] }, 'shipped');
  assert.match(html, /Return shipment/);
  assert.doesNotMatch(html, /Expected delivery/);
  assert.match(html, /text-warm-400[^>]*>Delivered/);
});
