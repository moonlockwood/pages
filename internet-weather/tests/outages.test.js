// How dark a country is, from IODA's signals: the weights are what the page's "about this data" says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { darkness, DARK } from '../layers/outages.js';

const at = '2026-12-13T10:00:00Z';
const refer = { bgp: at, 'ping-slash24': at, 'merit-nt': at };
const signal = (value, baseline, spread = 0) => ({ value, baseline, spread, at });

test('BGP and active probing count in full; the darknet counts at 0.4, and only past a quarter', () => {
  assert.equal(darkness({ bgp: signal(70, 100) }, refer).amount.toFixed(2), '0.30');
  assert.equal(darkness({ 'ping-slash24': signal(70, 100) }, refer).amount.toFixed(2), '0.30');
  assert.equal(darkness({ 'merit-nt': signal(70, 100) }, refer).amount.toFixed(2), '0.12');
  assert.equal(darkness({ 'merit-nt': signal(80, 100) }, refer).amount, 0);
  // A darknet that falls by a third alone is just dark; BGP falling as much is far darker.
  assert.ok(darkness({ 'merit-nt': signal(66, 100) }, refer).amount >= DARK);
  const both = darkness({ bgp: signal(90, 100), 'merit-nt': signal(10, 100) }, refer);
  assert.equal(both.signal, 'merit-nt');
  assert.equal(both.amount.toFixed(2), '0.36');
});

test('small, noisy or gone-quiet signals are not read', () => {
  assert.equal(darkness({ bgp: signal(5, 15) }, refer).amount, 0); // usual under 20
  assert.equal(darkness({ bgp: signal(80, 100, 10) }, refer).amount, 0); // within three spreads
  const quiet = { ...signal(10, 100), at: '2026-12-13T08:00:00Z' };
  assert.equal(darkness({ bgp: quiet }, refer).amount, 0);
});
