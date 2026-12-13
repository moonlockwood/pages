// Offline logic tests (no network): node test/logic.test.mjs
// Grid and request plan, URL building and length, the request budget and
// pacing (with a fake clock), merging with nulls and a failed batch, the
// fallback request variant, resuming, the cache, sampling on the reduced grid
// (incl. the coarse skeleton fallback), shear and staleness.
import assert from 'node:assert/strict';
import {
  LEVELS, GRID, VARIANTS, BUDGET, LIMITS, MAX_URL, Budget, gridPoints, planBatches, buildUrl, mergeBatch,
  loadDataset, measureJets, requestWeight, serialize, deserialize, staleness, fetchReason, nearestTimeIndex, hourlyVars, isComplete,
} from '../js/data.js';
import { buildField, sampleField, fromDirection, toDirection, usableRows } from '../js/field.js';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

const T0 = Math.floor(Date.UTC(2026, 11, 12, 19) / 1000);
const times = Array.from({ length: 27 }, (_, k) => T0 + k * 3600);

// Fake Open-Meteo: westerly wind (from 270°) of speed = f(level, lat).
const speedAt = (L, lat) => Math.round((L === 250 ? 60 : L === 850 ? 10 : 30) * Math.cos((lat * Math.PI) / 180) * 10) / 10;
function fakeLocation(lat, lon, { nullAt = null } = {}) {
  const hourly = { time: times };
  const units = {};
  for (const L of LEVELS) {
    hourly[`wind_speed_${L}hPa`] = times.map((_, t) => (nullAt === L && t === 3 ? null : speedAt(L, lat)));
    hourly[`wind_direction_${L}hPa`] = times.map(() => 270);
    units[`wind_speed_${L}hPa`] = 'm/s';
  }
  return { latitude: lat, longitude: lon, hourly, hourly_units: units };
}
function parseUrl(url) {
  const u = new URL(url);
  return {
    lats: u.searchParams.get('latitude').split(',').map(Number),
    lons: u.searchParams.get('longitude').split(',').map(Number),
    params: u.searchParams,
  };
}
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
// A fake clock: sleep() advances it instantly.
const START = T0 * 1000 + 3 * 3600000;
function fakeClock(start = START) {
  let t = start;
  return { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } };
}

await test('grid: 5° jet rows, 10° elsewhere, ≈550 km east–west in the jet bands', () => {
  assert.equal(LEVELS.length, 5);
  assert.equal(hourlyVars().length, 10, '10 variables => 1 call per location');
  assert.equal(GRID.nCells, gridPoints().length);
  const lats = GRID.rows.map((r) => r.lat);
  for (let lat = 20; lat <= 65; lat += 5) { assert.ok(lats.includes(lat)); assert.ok(lats.includes(-lat)); }
  for (const r of GRID.rows) if (Math.abs(r.lat) >= 20 && Math.abs(r.lat) <= 65) {
    const km = r.dLon * 111.2 * Math.cos((r.lat * Math.PI) / 180);
    assert.ok(km > 450 && km < 640, `row ${r.lat}: ${km.toFixed(0)} km`);
  }
  assert.ok(GRID.nCells < 1300, `${GRID.nCells} points`);
});

await test('request plan: both jet bands at 10° first, the measured stronger one sharpened next', () => {
  const jets = (n, s) => { const d = { grid: GRID, times, u: { 250: new Float32Array(times.length * GRID.nCells) }, v: { 250: new Float32Array(times.length * GRID.nCells) } };
    for (let t = 0; t < times.length; t++) for (const p of gridPoints()) d.u[250][t * GRID.nCells + p.cell] = p.lat > 0 ? n : s; return d; };
  const north = measureJets(jets(40, 25), START), south = measureJets(jets(25, 40), START);
  assert.equal(north.sign, 1); assert.equal(south.sign, -1);
  const probe = planBatches(GRID, null)[0].points;
  assert.ok(probe.every((p) => p.skeleton && Math.abs(p.lat) >= 25 && Math.abs(p.lat) <= 60));
  assert.ok(probe.some((p) => p.lat > 0) && probe.some((p) => p.lat < 0), 'probe covers both bands');
  const sAfter = planBatches(GRID, south);
  assert.deepEqual(sAfter[0].points, probe, 'the probe is the same whatever the order');
  assert.ok(sAfter[1].key.startsWith('jetA') && sAfter[1].points.every((p) => p.lat <= -25 && p.lat >= -60), 'southern band next');
  assert.match(sAfter[1].label, /measured: mean 250 hPa wind 40 vs 25 m\/s/);
  assert.match(planBatches(GRID, { sign: 1, failed: true })[1].label, /not measured/);
  const plan = planBatches(GRID, north);
  const seen = new Set();
  for (const b of plan) for (const p of b.points) { assert.ok(!seen.has(p.cell)); seen.add(p.cell); }
  assert.equal(seen.size, GRID.nCells);
  assert.equal(plan.length, 7, 'same number of requests as before');
  for (const b of plan) {
    const url = buildUrl(b.points, VARIANTS[0]);
    assert.ok(url.length < MAX_URL, `${b.key}: URL ${url.length}`);
    const { lats, lons, params } = parseUrl(url);
    assert.equal(lats.length, b.points.length);
    assert.equal(lons.length, b.points.length);
    assert.equal(params.get('hourly').split(',').length, 10);
    assert.equal(params.get('wind_speed_unit'), 'ms');
    assert.equal(params.get('timeformat'), 'unixtime');
    assert.equal(params.get('models'), 'gfs_global');
  }
  assert.ok(BUDGET.minute < LIMITS.minute && BUDGET.hour < LIMITS.hour && BUDGET.day < LIMITS.day);
  assert.equal(requestWeight(100, 10, 2), 100);
  assert.equal(requestWeight(100, 14, 2), 140);
});

await test('direction convention: from 270° (westerly) gives u>0', () => {
  const pts = gridPoints().filter((p) => p.lat === 0).slice(0, 2);
  const ds = { grid: GRID, times, levels: LEVELS, u: {}, v: {}, fetched: new Uint8Array(GRID.nCells) };
  for (const L of LEVELS) { ds.u[L] = new Float32Array(times.length * GRID.nCells).fill(NaN); ds.v[L] = ds.u[L].slice(); }
  mergeBatch(ds, pts, [fakeLocation(0, pts[0].lon), fakeLocation(0, pts[1].lon)]);
  assert.ok(Math.abs(ds.u[250][pts[0].cell] - 60) < 1e-4);
  assert.ok(Math.abs(ds.v[250][pts[0].cell]) < 1e-4);
  assert.equal(ds.fetched[pts[0].cell], 1);
  assert.equal(Math.round(fromDirection(10, 0)), 270);
  assert.equal(Math.round(toDirection(10, 0)), 90);
});

// Mock fetch. failKeys: batch keys (by first point) that fail with 500.
function installFetch({ rejectFirstVariant = false, fail = () => false, status = 500, reason = 'oops' } = {}) {
  const log = [];
  globalThis.fetch = async (url) => {
    const { lats, lons, params } = parseUrl(url);
    log.push({ n: lats.length, models: params.get('models'), lat0: lats[0] });
    if (rejectFirstVariant && params.get('models')) {
      return new Response(JSON.stringify({ error: true, reason: 'Invalid model' }), { status: 400 });
    }
    if (fail(lats, lons)) return new Response(JSON.stringify({ error: true, reason }), { status });
    const body = lats.map((lat, k) => fakeLocation(lat, lons[k], { nullAt: k === 5 ? 500 : null }));
    return new Response(JSON.stringify(body.length === 1 ? body[0] : body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return log;
}
const plan = planBatches(GRID, { sign: 1, north: 0, south: 0 }); // the fake wind is symmetric, so north measures first
const isBatch = (key) => (lats, lons) => {
  const b = plan.find((p) => p.key === key);
  return lats.length === b.points.length && lats[0] === b.points[0].lat && lons[0] === b.points[0].lon;
};

await test('pacing: a full load never exceeds the minute budget; the stronger jet is sharp by ~1 min', async () => {
  const log = installFetch();
  const clock = fakeClock();
  const budget = new Budget(memStore(), clock.now);
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { sent.push([clock.now(), parseUrl(url).lats.length]); return realFetch(url); };
  const t0 = clock.now();
  let jetSharp = null;
  const { ds, batches } = await loadDataset({
    budget, now: clock.now, sleep: clock.sleep,
    onProgress: (d) => { if (!jetSharp && d.batches.filter((b) => b.status === 'ok').length === 3) jetSharp = [clock.now() - t0, buildField(d, 0, { mode: 'wind', level: 250 })]; },
  });
  assert.ok(jetSharp && jetSharp[0] < 65000, `stronger jet sharp after ${jetSharp?.[0]} ms`);
  const rows = usableRows(GRID, (() => { const m = new Uint8Array(GRID.nCells); for (const b of plan.slice(0, 3)) for (const p of b.points) m[p.cell] = 1; return m; })());
  assert.ok(rows.filter((r) => r.lat > 0).every((r) => r.stride === 1 && r.lat >= 25 && r.lat <= 60) && rows.filter((r) => r.lat > 0).length === 8, '25–60N at 5°');
  assert.ok(rows.filter((r) => r.lat < 0).every((r) => r.stride === 2), '25–60S at 10°');
  const o = [0, 0];
  assert.ok(sampleField(jetSharp[1], -30, 42.5, o) && sampleField(jetSharp[1], -30, -42.5, o) && !sampleField(jetSharp[1], -30, 5, o));
  assert.equal(ds.jetOrder.sign, 1);
  assert.ok(batches.every((b) => b.status === 'ok'));
  assert.ok(isComplete(ds));
  for (const [t] of sent) {
    const inWindow = sent.filter(([s]) => s <= t && t - s < 60000).reduce((a, [, n]) => a + n, 0);
    assert.ok(inWindow <= BUDGET.minute, `window ending ${t - t0} ms: ${inWindow}`);
  }
  const total = (sent.at(-1)[0] - t0) / 1000;
  assert.ok(total > 60 && total < 200, `full load took ${total} s (fake clock)`);
  assert.equal(log.length, plan.length);
  console.log(`   sends at ${sent.map(([t, n]) => `${Math.round((t - t0) / 1000)}s:${n}`).join(' ')}`);
});

await test('budget: hourly/daily budget stops further requests honestly', async () => {
  installFetch();
  const clock = fakeClock();
  const budget = new Budget(memStore(), clock.now);
  for (let k = 0; k < 7; k++) { budget.record(420); clock.advance(61000); } // 2,940 this hour
  const { batches } = await loadDataset({ budget, now: clock.now, sleep: clock.sleep });
  assert.ok(batches.some((b) => b.status === 'error' && /budget/.test(b.message)));
});

await test('loadDataset: a failed batch stays NaN (no data), not zero', async () => {
  installFetch({ fail: isBatch('resta') });
  const clock = fakeClock();
  const { ds, batches } = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  assert.equal(batches.find((b) => b.key === 'resta').status, 'error');
  assert.equal(batches.find((b) => b.key === 'jetAa').status, 'ok');
  const f = buildField(ds, 0, { mode: 'wind', level: 250 });
  const out = [0, 0];
  assert.equal(sampleField(f, 0, -75, out), false, 'polar south: no data');
  assert.equal(sampleField(f, 0, 45, out), true);
  assert.ok(f.coverage > 0.4 && f.coverage < 0.99, `coverage ${f.coverage}`);
  const cell = plan.find((b) => b.key === 'resta').points[0].cell;
  assert.ok(Number.isNaN(ds.u[250][cell]));
  // single null value -> NaN at that hour only
  const nullCell = plan[0].points[5].cell;
  assert.ok(Number.isNaN(buildField(ds, 3, { mode: 'wind', level: 500 }).u[nullCell]));
  assert.ok(!Number.isNaN(buildField(ds, 2, { mode: 'wind', level: 500 }).u[nullCell]));
});

await test('weaker jet band failing: still a complete globe, coarse 10° there', async () => {
  installFetch({ fail: (lats, lons) => plan.filter((b) => b.key.startsWith('jetB')).some((b) => isBatch(b.key)(lats, lons)), status: 500 });
  const clock = fakeClock();
  const { ds } = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  const f = buildField(ds, 0, { mode: 'wind', level: 250 });
  assert.ok(f.coverage > 0.999, `coverage ${f.coverage}`);
  assert.equal(f.refined, false);
  const rows = usableRows(GRID, ds.fetched);
  assert.ok(rows.filter((r) => r.lat < 0).every((r) => r.lat % 10 === 0 || r.lat === -65));
  assert.ok(rows.filter((r) => r.lat > 0).every((r) => r.stride === 1));
  assert.ok(rows.some((r) => r.stride === 2));
  const out = [0, 0];
  assert.ok(sampleField(f, 12.3, -47.5, out));
  assert.ok(out[0] > 35 && out[0] < 45, `u at 47.5S = ${out[0]}`);
});

await test('resume: a partly loaded dataset from this hour only fetches what is missing', async () => {
  installFetch({ fail: isBatch('jetBb') });
  const clock = fakeClock();
  const budget = new Budget(memStore(), clock.now);
  const first = await loadDataset({ budget, now: clock.now, sleep: clock.sleep });
  assert.ok(!isComplete(first.ds));
  const log = installFetch();
  const second = await loadDataset({ base: first.ds, budget, now: clock.now, sleep: clock.sleep });
  assert.equal(log.length, 1, `requests on resume: ${log.length}`);
  assert.ok(isComplete(second.ds));
  assert.ok(buildField(second.ds, 0, { mode: 'wind', level: 250 }).refined);
});

await test('loadDataset: falls back to best_match when models= is rejected', async () => {
  const log = installFetch({ rejectFirstVariant: true });
  const clock = fakeClock();
  const { ds, batches, notes } = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  assert.equal(ds.model, 'best_match');
  assert.ok(batches.every((b) => b.status === 'ok'));
  assert.equal(notes.length, 1);
  assert.equal(log[0].models, 'gfs_global');
  assert.equal(log[1].models, null);
});

await test('rate limit (per minute) is retried; hourly quota stops', async () => {
  let n = 0;
  installFetch({ fail: () => n++ === 0, status: 429, reason: 'Minutely API request limit exceeded. Please try again in one minute.' });
  let clock = fakeClock();
  let r = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  assert.ok(r.batches.every((b) => b.status === 'ok'));
  installFetch({ fail: () => true, status: 429, reason: 'Hourly API request limit exceeded. Please try again in the next hour.' });
  clock = fakeClock();
  r = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  assert.ok(r.batches.every((b) => b.status === 'error'));
  assert.equal(r.ds, null);
});

await test('shear = upper - lower, NaN propagates; poles are no data', async () => {
  installFetch();
  const clock = fakeClock();
  const { ds } = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  const s = buildField(ds, 0, { mode: 'shear', lower: 850, upper: 250 });
  const out = [0, 0];
  assert.ok(sampleField(s, 10, 0, out));
  assert.ok(Math.abs(out[0] - 50) < 0.5, `shear u at equator ${out[0]}`);
  assert.equal(s.rampMax, 60);
  const nullCell = plan[0].points[5].cell;
  assert.ok(Number.isNaN(buildField(ds, 3, { mode: 'shear', lower: 850, upper: 500 }).u[nullCell]));
  assert.equal(sampleField(s, 0, 85, out), false);
  assert.equal(sampleField(s, 0, -85, out), false);
  assert.ok(sampleField(s, 0, 79.9, out));
  // longitude wrap on rows with different spacings
  for (const lat of [10, 22, 47, 63, -33, -58]) {
    assert.ok(sampleField(s, 179.99, lat, out) && sampleField(s, -179.99, lat, out), `wrap at ${lat}`);
  }
  // smooth across row boundaries: sampling the jet (60*cos(lat)) at 37.5N
  const w = buildField(ds, 0, { mode: 'wind', level: 250 });
  assert.ok(sampleField(w, 33.3, 37.5, out));
  assert.ok(Math.abs(out[0] - 60 * Math.cos(37.5 * Math.PI / 180)) < 1, `u ${out[0]}`);
  assert.ok(w.refined && w.coverage > 0.999);
});

await test('cache round-trip keeps NaN as NaN and the fetched mask', async () => {
  installFetch({ fail: isBatch('resta') });
  const clock = fakeClock();
  const { ds } = await loadDataset({ budget: new Budget(memStore(), clock.now), now: clock.now, sleep: clock.sleep });
  const text = serialize(ds);
  assert.ok(text.length < 1.5e6, `cache ${text.length} chars`);
  const back = deserialize(text);
  assert.equal(back.source, 'cache');
  const cell = plan.find((b) => b.key === 'resta').points[0].cell;
  assert.ok(Number.isNaN(back.u[250][cell]));
  const c0 = plan[0].points[0].cell;
  assert.ok(Math.abs(back.u[250][c0] - ds.u[250][c0]) < 0.06);
  assert.equal(back.times.length, ds.times.length);
  assert.deepEqual([...back.fetched], [...ds.fetched]);
});

await test('staleness, refetch reasons and time selection', () => {
  const now = (T0 + 3 * 3600) * 1000;
  const full = new Uint8Array(GRID.nCells).fill(1);
  const ds = { fetchedAt: now, times, fetched: full, variant: 'gfs', runInit: now - 5 * 3600000 };
  assert.equal(nearestTimeIndex(times, now + 20 * 60000), 3);
  assert.equal(staleness(ds, null, now).stale, false);
  assert.equal(staleness({ ...ds, fetchedAt: now - 8 * 3600000 }, null, now).stale, true);
  assert.equal(staleness(ds, null, (T0 + 30 * 3600) * 1000).stale, true);
  assert.equal(staleness({ ...ds, runInit: now - 20 * 3600000 }, null, now).stale, true);
  assert.equal(staleness(ds, { init: now - 3600000 }, now).newerRun, true);
  assert.equal(fetchReason(ds, { init: ds.runInit }, now), null);
  assert.match(fetchReason(ds, { init: now - 3600000 }, now + 40 * 60000), /newer model run/);
  assert.match(fetchReason({ ...ds, fetched: new Uint8Array(GRID.nCells) }, null, now), /incomplete/);
  assert.match(fetchReason(null, null, now), /nothing cached/);
});

console.log(`\n${passed} tests passed`);
