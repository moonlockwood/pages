// The caption line's sentences: silent while calm, one true sentence with one number when something departs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as say from '../caption.js';
import { daySpark, ENOUGH } from '../layers/outages.js';

const MIN = 60_000;

test('calm says nothing; a fresh dark country is said with its share and its age', () => {
  assert.equal(say.outages({ dark: [], agoMs: 25 * MIN, fresh: true }), null);
  assert.equal(say.heaviest([{ caption: null }, { caption: null }]), '');
  const iran = { name: 'Iran', signal: 'bgp', fall: 0.66 };
  assert.equal(say.outages({ dark: [iran], agoMs: 25 * MIN, fresh: true }).text, "Iran's networks were at a third of usual 25 min ago.");
  assert.equal(say.outages({ dark: [iran, iran, iran], agoMs: 25 * MIN, fresh: true }).text,
    "Iran's networks were at a third of usual 25 min ago; 2 more countries dark.");
  assert.equal(say.outages({ dark: [{ name: 'Chad', signal: 'merit-nt', fall: 0.41 }], agoMs: 40 * MIN, fresh: true }).text,
    "Chad's darknet traffic was at 59% of usual 40 min ago.");
});

test('stale outages are said as IODA last reported them, never as news', () => {
  assert.equal(say.outages({ dark: [], agoMs: 14 * 60 * MIN, fresh: false }).text, 'Outages as IODA last reported them, 14 h ago: no country dark.');
  assert.equal(say.outages({ dark: [{ name: 'Iran', signal: 'bgp', fall: 0.5 }], agoMs: 61 * MIN, fresh: false }).text,
    "IODA, last heard 1 h 1 min ago, had Iran's networks at half of usual.");
});

test('fresh news outweighs stale, and the hurt outweighs the busy', () => {
  const s = (c) => ({ caption: c });
  const stale = say.outages({ dark: [], agoMs: 14 * 60 * MIN, fresh: false });
  const tide = say.tide({ name: 'LONAP', rate: '2.4 Tb/s', direction: 'more' });
  const dark = say.outages({ dark: [{ name: 'Iran', signal: 'bgp', fall: 0.66 }], agoMs: MIN, fresh: true });
  assert.equal(say.heaviest([s(stale), s(tide)]), tide.text);
  assert.equal(say.heaviest([s(tide), s(dark)]), dark.text);
});

test("a signal's day is drawn only once six hours of it are heard", () => {
  const day = (heard) => Array.from({ length: 48 }, (_, i) => (i >= 48 - heard ? 100 : null));
  assert.equal(daySpark({ value: 100, baseline: 100, spread: 2, day: day(ENOUGH - 1) }), null);
  assert.equal(daySpark({ value: 100, baseline: 100, spread: 2 }), null); // the job's older file has no day
  assert.match(daySpark({ value: 30, baseline: 100, spread: 2, day: day(ENOUGH) }, true), /^<svg class="spark day".*accent-warm/);
});
