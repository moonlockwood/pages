// Offline tests for the shared layer model. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SECOND,
  MINUTE,
  HOUR,
  DAY,
  Freshness,
  Direction,
  defineLayer,
  createRateCounter,
  createBaseline,
  compareToBaseline,
  formatAgo,
  freshnessAt,
  createLayer,
  createRegistry,
  liveSummary,
} from '../layers.js';

// A test clock: nothing here reads the real time.
function clock(start = Date.UTC(2026, 11, 13, 0, 0, 0)) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  now.set = (ms) => (t = ms);
  return now;
}

const config = (extra = {}) => ({
  id: 'test-layer',
  name: 'Test layer',
  source: { name: 'Test source', url: 'https://example.invalid/' },
  freshness: { staleAfterMs: 30 * SECOND, deadAfterMs: 2 * MINUTE },
  ...extra,
});

test('defineLayer validates and fills defaults', () => {
  const d = defineLayer(config());
  assert.equal(d.measure, 'count');
  assert.equal(d.rate.bucketMs, SECOND);
  assert.equal(d.rate.windowMs, MINUTE);
  assert.equal(d.baseline, null);
  assert.ok(Object.isFrozen(d) && Object.isFrozen(d.source));
  assert.equal(defineLayer(d), d, 'a definition passes through unchanged');
  assert.throws(() => defineLayer(config({ id: 'Bad Id' })), /lowercase/);
  assert.throws(() => defineLayer(config({ source: { name: 'x' } })), /source/);
  assert.throws(() => defineLayer(config({ freshness: { staleAfterMs: 10, deadAfterMs: 5 } })), /freshness/);
  assert.throws(() => defineLayer(config({ measure: 'vibes' })), /measure/);
  const b = defineLayer(config({ baseline: {} }));
  assert.equal(b.baseline.slots, 24);
  assert.equal(b.baseline.periodMs, DAY);
});

test('rate counter: window, warm-up and refusing old amounts', () => {
  const r = createRateCounter({ bucketMs: SECOND, windowMs: 10 * SECOND });
  const t0 = 1_000_000_000_000;
  for (let i = 0; i < 10; i++) r.add(2, t0 + i * SECOND);
  assert.equal(r.total(t0 + 9 * SECOND), 20);
  assert.equal(r.perSecond(t0 + 9 * SECOND), 2);
  // While the window fills, the rate is over the time actually covered.
  assert.equal(r.perSecond(t0 + 9 * SECOND, t0 + 8 * SECOND), 20 / 1);
  // Later, the old buckets fall out.
  assert.equal(r.total(t0 + 14 * SECOND), 10);
  assert.equal(r.add(5, t0 - 60 * SECOND), false, 'older than the window is refused');
  assert.equal(r.total(t0 + 9 * SECOND), 20, 'and does not overwrite a newer bucket');
});

test('baseline learns per hour of day and is not ready until it has samples', () => {
  const b = createBaseline({ minSamples: 3, alpha: 0.5 });
  const nine = Date.UTC(2026, 11, 13, 9, 15);
  assert.equal(b.expect(nine).ready, false);
  assert.equal(b.expect(nine).expected, null);
  b.learn(10, nine);
  b.learn(10, nine + DAY);
  assert.equal(b.expect(nine).ready, false);
  b.learn(10, nine + 2 * DAY);
  const e = b.expect(nine + 3 * DAY);
  assert.equal(e.ready, true);
  assert.equal(e.expected, 10);
  assert.equal(e.spread, 0);
  assert.equal(b.expect(nine + HOUR).samples, 0, 'another hour learns separately');
  const copy = createBaseline({ minSamples: 3, alpha: 0.5 });
  assert.ok(copy.restore(b.toJSON()));
  assert.equal(copy.expect(nine).expected, 10);
});

test('a supplied baseline is ready at once and says where it came from', () => {
  const b = createBaseline();
  b.supply(Array.from({ length: 24 }, (_, h) => ({ expected: 100 + h, spread: 5 })), 'scheduled job');
  const e = b.expect(Date.UTC(2026, 11, 13, 7, 30));
  assert.deepEqual([e.expected, e.spread, e.ready, e.from], [107, 5, true, 'scheduled job']);
  assert.throws(() => b.supply([1, 2, 3]));
});

test('deviation: more, less, usual, and unknown without a ready baseline', () => {
  const ready = { expected: 100, spread: 10, ready: true };
  assert.equal(compareToBaseline(140, ready).direction, Direction.MORE);
  assert.equal(compareToBaseline(60, ready).direction, Direction.LESS);
  assert.equal(compareToBaseline(105, ready).direction, Direction.USUAL);
  assert.equal(compareToBaseline(140, { ...ready, ready: false }).direction, Direction.UNKNOWN);
  assert.equal(compareToBaseline(null, ready).direction, Direction.UNKNOWN);
  // A large z on a tiny relative change is still usual.
  assert.equal(compareToBaseline(1005, { expected: 1000, spread: 1, ready: true }).direction, Direction.USUAL);
});

test('formatAgo reads plainly', () => {
  assert.equal(formatAgo(0), 'just now');
  assert.equal(formatAgo(1 * SECOND), 'just now');
  assert.equal(formatAgo(12 * SECOND), '12 s ago');
  assert.equal(formatAgo(MINUTE), '1 min ago');
  assert.equal(formatAgo(14 * MINUTE + 59 * SECOND), '14 min ago');
  assert.equal(formatAgo(3 * HOUR), '3 h ago');
  assert.equal(formatAgo(5 * DAY), '5 days ago');
  assert.equal(formatAgo(HOUR + 50 * MINUTE), '1 h 50 min ago');
  assert.equal(formatAgo(-50), 'just now');
});

test('freshness: waiting, fresh, stale, dead, and failure is dead at once', () => {
  const f = { staleAfterMs: 30 * SECOND, deadAfterMs: 2 * MINUTE };
  const t0 = 1_000_000;
  assert.equal(freshnessAt({ createdAt: t0 }, f, t0 + SECOND).state, Freshness.WAITING);
  assert.equal(freshnessAt({ createdAt: t0 }, f, t0 + SECOND).text, 'not heard yet');
  const never = freshnessAt({ createdAt: t0 }, f, t0 + 3 * MINUTE);
  assert.equal(never.state, Freshness.DEAD, 'never heard is dead, never calm');
  const heard = { createdAt: t0, lastHeard: t0 };
  assert.equal(freshnessAt(heard, f, t0 + 10 * SECOND).state, Freshness.FRESH);
  assert.equal(freshnessAt(heard, f, t0 + 45 * SECOND).state, Freshness.STALE);
  const dead = freshnessAt(heard, f, t0 + 14 * MINUTE);
  assert.equal(dead.state, Freshness.DEAD);
  assert.equal(dead.text, 'last heard 14 min ago');
  const failed = freshnessAt({ ...heard, failedAt: t0 + SECOND, failReason: 'socket closed' }, f, t0 + 2 * SECOND);
  assert.equal(failed.state, Freshness.DEAD);
  assert.equal(failed.text, 'last heard just now, socket closed');
  const recovered = freshnessAt({ ...heard, lastHeard: t0 + 3 * SECOND, failedAt: t0 + SECOND }, f, t0 + 4 * SECOND);
  assert.equal(recovered.state, Freshness.FRESH, 'hearing again after a failure revives it');
});

test('a quiet but fresh layer is calm, not dead: hearing counts even with no events', () => {
  const now = clock();
  const layer = createLayer(config({ baseline: { minSamples: 1 } }), { now });
  layer.heard(); // an empty poll, a keepalive
  const s = layer.snapshot();
  assert.equal(s.freshness.state, Freshness.FRESH);
  assert.equal(s.value.current, 0);
  now.advance(3 * MINUTE);
  assert.equal(layer.snapshot().freshness.state, Freshness.DEAD);
  assert.equal(layer.snapshot().deviation.direction, Direction.UNKNOWN, 'a dead layer never reads as usual');
});

test('events reach subscribers with their real time and are counted', () => {
  const now = clock();
  const layer = createLayer(config(), { now });
  const seen = [];
  const off = layer.onEvent((e) => seen.push(e));
  const t = now() - 2 * SECOND;
  const e = layer.event({ t, key: 'NL', lon: 4.9, lat: 52.4, approximate: true });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], e);
  assert.equal(e.t, t, 'the event keeps its own time');
  assert.equal(e.layer, 'test-layer');
  assert.ok(Object.isFrozen(e));
  // A timestamp from the future is placed at the time it was received.
  const future = layer.event({ t: now() + HOUR });
  assert.equal(future.t, now());
  off();
  layer.event({ t: now() });
  assert.equal(seen.length, 2, 'unsubscribed');
  assert.throws(() => layer.event({}), /real time/);
  assert.equal(layer.snapshot().value.current, 3 / 1, 'three events over the first second of hearing');
});

test('heard again after a failure, the rate starts afresh, and is judged once its window is full', () => {
  const now = clock();
  const layer = createLayer(config({ baseline: { slots: 1 } }), { now });
  layer.baseline.supply([{ expected: 100, spread: 5 }]);
  for (let i = 0; i < 60; i++) {
    layer.count(100);
    now.advance(SECOND);
  }
  assert.equal(layer.snapshot().deviation.direction, Direction.USUAL);
  layer.fail('connection lost');
  now.advance(40 * SECOND);
  layer.count(100);
  assert.equal(layer.snapshot().value.current, 100, 'not the 100 a second before the gap, nor a rate diluted by it');
  assert.equal(layer.snapshot().deviation.direction, Direction.UNKNOWN, 'one second is not yet a rate');
  for (let i = 0; i < 60; i++) {
    now.advance(SECOND);
    layer.count(100);
  }
  assert.equal(layer.snapshot().deviation.direction, Direction.USUAL);
});

test('an event drawn after its source was heard does not keep a silent source fresh', () => {
  const now = clock();
  const layer = createLayer(config(), { now });
  layer.count(60);
  now.advance(2 * MINUTE);
  layer.event({ t: now() }, { counted: true, heard: false });
  assert.notEqual(layer.snapshot().freshness.state, Freshness.FRESH);
});

test('thinning is stated when fewer events are drawn than counted', () => {
  const now = clock();
  const layer = createLayer(config(), { now });
  layer.count(50);
  layer.event({ t: now() }, { counted: true });
  const s = layer.snapshot();
  assert.equal(s.thinning.text, '1 in 50 shown');
  assert.equal(s.thinning.counted, 50);
});

test('level layers take samples; count layers refuse them, and the reverse', () => {
  const now = clock();
  const tide = createLayer(config({ id: 'tide', measure: 'level', unit: 'bit/s' }), { now });
  assert.equal(tide.snapshot().value.current, null);
  tide.sample(4.2e12);
  assert.equal(tide.snapshot().value.current, 4.2e12);
  assert.equal(tide.snapshot().value.unit, 'bit/s');
  assert.throws(() => tide.count(1), /level/);
  const rain = createLayer(config(), { now });
  assert.throws(() => rain.sample(1), /count/);
});

test('a level is heard at the time it measures, so an old reading is not fresh', () => {
  const now = clock();
  const tide = createLayer(config({ id: 'tide', measure: 'level', freshness: { staleAfterMs: MINUTE, deadAfterMs: 5 * MINUTE } }), { now });
  tide.sample(7, now() - 2 * MINUTE);
  assert.equal(tide.snapshot().freshness.state, Freshness.STALE);
  assert.equal(tide.snapshot().value.current, 7);
});

test('the baseline learns on its own cadence, only from fresh, warmed-up data', () => {
  const now = clock(Date.UTC(2026, 11, 13, 9, 0, 0));
  const layer = createLayer(
    config({ baseline: { learnEveryMs: MINUTE, minSamples: 2 }, freshness: { staleAfterMs: 10 * SECOND, deadAfterMs: 30 * SECOND } }),
    { now },
  );
  // Ten events a second, steadily, for three minutes, ticking once a second.
  for (let s = 0; s < 180; s++) {
    for (let k = 0; k < 10; k++) layer.event({ t: now() });
    layer.tick();
    now.advance(SECOND);
  }
  let b = layer.snapshot().baseline;
  assert.equal(b.ready, true);
  assert.ok(Math.abs(b.expected - 10) < 0.5, `expected about 10/s, got ${b.expected}`);
  // The feed stops. Let it go stale first (one more learn at the minute
  // boundary is legitimate: the data was still fresh then).
  for (let s = 0; s < 11; s++) {
    layer.tick();
    now.advance(SECOND);
  }
  assert.notEqual(layer.snapshot().freshness.state, Freshness.FRESH);
  const before = layer.snapshot().baseline.samples;
  // Nothing more is learned while it is stale or dead.
  for (let s = 0; s < 300; s++) {
    layer.tick();
    now.advance(SECOND);
  }
  b = layer.snapshot().baseline;
  assert.equal(b.samples, before, 'silence from a dead feed is not learned as quiet');
});

test('registry keeps order, refuses duplicates, and says plainly when nothing is live', () => {
  const now = clock();
  const reg = createRegistry({ now });
  assert.deepEqual(reg.snapshot(), []);
  assert.equal(liveSummary(reg.snapshot()), 'No layers are live yet.');
  const a = reg.add(config({ id: 'a' }));
  reg.add(config({ id: 'b' }));
  assert.throws(() => reg.add(config({ id: 'a' })), /already/);
  assert.deepEqual(reg.snapshot().map((s) => s.id), ['a', 'b']);
  assert.equal(liveSummary(reg.snapshot()), 'No layer is live right now.');
  a.heard();
  assert.equal(liveSummary(reg.snapshot()), null);
  assert.equal(reg.get('b').definition.id, 'b');
  assert.equal(reg.get('zzz'), null);
});
