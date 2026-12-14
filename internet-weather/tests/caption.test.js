// The caption line's sentences: silent while calm, one true sentence with one number when something departs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as say from '../caption.js';
import { daySpark, ENOUGH } from '../layers/outages.js';

const MIN = 60_000;

const said = (s) => say.words(s);
const phone = (s) => say.words(s, true);

test('calm says nothing; a fresh dark country is said with its share and its age', () => {
  assert.equal(say.outages({ dark: [], agoMs: 25 * MIN, fresh: true }), null);
  assert.equal(say.heaviest([{ caption: null }, { caption: null }]), null);
  const iran = { name: 'Iran', code: 'IR', signal: 'bgp', fall: 0.66 };
  const one = say.outages({ dark: [iran], agoMs: 25 * MIN, fresh: true });
  assert.equal(said(one), "Iran's networks were at a third of usual 25 min ago.");
  assert.equal(phone(one), 'Iran at 34% of usual.');
  const three = say.outages({ dark: [iran, iran, iran], agoMs: 25 * MIN, fresh: true });
  assert.equal(said(three), "Iran's networks were at a third of usual 25 min ago; 2 more countries dark.");
  assert.equal(phone(three), 'Iran at 34% of usual; 2 more dark.');
  assert.equal(said(say.outages({ dark: [{ name: 'Chad', code: 'TD', signal: 'merit-nt', fall: 0.41 }], agoMs: 40 * MIN, fresh: true })),
    "Chad's darknet traffic was at 59% of usual 40 min ago.");
});

test('stale outages are said as IODA last reported them, never as news', () => {
  const none = say.outages({ dark: [], agoMs: 14 * 60 * MIN, fresh: false });
  assert.equal(said(none), 'Outages as IODA last reported them, 14 h ago: no country dark.');
  assert.equal(phone(none), 'IODA last heard 14 h ago: none dark.');
  const iran = say.outages({ dark: [{ name: 'Iran', code: 'IR', signal: 'bgp', fall: 0.5 }], agoMs: 61 * MIN, fresh: false });
  assert.equal(said(iran), "IODA, last heard 1 h 1 min ago, had Iran's networks at half of usual.");
  assert.equal(phone(iran), 'Last heard, Iran was at 50% of usual.');
});

test('the age is carried beside the words, so only a change of the words is a new sentence', () => {
  const at = (m) => say.outages({ dark: [], agoMs: m * MIN, fresh: false });
  assert.equal(at(14 * 60 + 5).text, at(14 * 60 + 6).text);
  assert.equal(at(14 * 60 + 5).ago, '14 h 5 min ago');
});

test("every phone form fits the phone's line, at the widest age and the longest name", () => {
  const ago = '00 h 00 min ago';
  const long = { name: 'Heard I. and McDonald Is.', code: 'HM', signal: 'merit-nt', fall: 0.25 };
  const forms = [
    say.outages({ dark: [], agoMs: 0, fresh: false }),
    say.outages({ dark: [long], agoMs: 0, fresh: false }),
    say.outages({ dark: [long, long, long], agoMs: 0, fresh: true }),
    say.squall({ who: 'United States of America', code: 'US', times: 120 }),
    say.squall({ who: 'AS401234', times: 120 }), // the highest public AS numbers have six digits,
    say.tide({ name: 'DE-CIX', rate: '12.4 Tb/s', direction: 'less' }),
    say.tidesStale({ agoMs: 0 }),
    say.routingRate({ ratio: 12.25 }),
    say.routingSilent({ since: 0 }),
  ];
  for (const s of forms) assert.ok(say.words({ ...s, ago }, true).length <= say.PHONE, say.words({ ...s, ago }, true));
});

test('fresh news outweighs stale, and the hurt outweighs the busy', () => {
  const s = (c) => ({ caption: c });
  const stale = say.outages({ dark: [], agoMs: 14 * 60 * MIN, fresh: false });
  const tide = say.tide({ name: 'LONAP', rate: '2.4 Tb/s', direction: 'more' });
  const dark = say.outages({ dark: [{ name: 'Iran', code: 'IR', signal: 'bgp', fall: 0.66 }], agoMs: MIN, fresh: true });
  assert.equal(say.heaviest([s(stale), s(tide)]), tide);
  assert.equal(say.heaviest([s(tide), s(dark)]), dark);
});

test("a signal's day is drawn only once six hours of it are heard", () => {
  const day = (heard) => Array.from({ length: 48 }, (_, i) => (i >= 48 - heard ? 100 : null));
  assert.equal(daySpark({ value: 100, baseline: 100, spread: 2, day: day(ENOUGH - 1) }), null);
  assert.equal(daySpark({ value: 100, baseline: 100, spread: 2 }), null); // the job's older file has no day
  assert.match(daySpark({ value: 30, baseline: 100, spread: 2, day: day(ENOUGH) }, true), /^<svg class="spark day".*accent-warm/);
});
