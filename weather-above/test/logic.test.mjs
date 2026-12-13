// Offline logic tests (no network): node test/logic.test.mjs
// The grid, the job's file read back (NaN stays NaN), sampling on the reduced
// grid (incl. the coarse skeleton fallback where a row is only partly there),
// shear and staleness.
import assert from 'node:assert/strict';
import { LEVELS, GRID, gridPoints, fromFile, staleness, nearestTimeIndex } from '../js/data.js';
import { buildField, sampleField, fromDirection, toDirection, usableRows } from '../js/field.js';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

const T0 = Math.floor(Date.UTC(2026, 11, 12, 19) / 1000);
const times = Array.from({ length: 27 }, (_, k) => T0 + k * 3600);

// A westerly wind (from 270°) of speed = f(level, lat); no data where `missing`,
// and one null value at 500 hPa, hour 3, in NULL_CELL.
const speedAt = (L, lat) => Math.round((L === 250 ? 60 : L === 850 ? 10 : 30) * Math.cos((lat * Math.PI) / 180) * 10) / 10;
const NULL_CELL = gridPoints().find((p) => p.lat === 40).cell;
function dataset(missing = () => false) {
  const n = GRID.nCells, ds = { grid: GRID, levels: LEVELS.slice(), times, u: {}, v: {}, fetched: new Uint8Array(n), fetchedAt: T0 * 1000 };
  for (const L of LEVELS) { ds.u[L] = new Float32Array(times.length * n).fill(NaN); ds.v[L] = new Float32Array(times.length * n).fill(NaN); }
  for (const p of gridPoints()) {
    if (missing(p)) continue;
    ds.fetched[p.cell] = 1;
    for (const L of LEVELS) for (let t = 0; t < times.length; t++) {
      if (L === 500 && t === 3 && p.cell === NULL_CELL) continue;
      ds.u[L][t * n + p.cell] = speedAt(L, p.lat);
      ds.v[L][t * n + p.cell] = 0;
    }
  }
  return ds;
}

await test('grid: 5° jet rows, 10° elsewhere, ≈550 km east–west in the jet bands', () => {
  assert.equal(LEVELS.length, 5);
  assert.equal(GRID.nCells, gridPoints().length);
  const lats = GRID.rows.map((r) => r.lat);
  for (let lat = 20; lat <= 65; lat += 5) { assert.ok(lats.includes(lat)); assert.ok(lats.includes(-lat)); }
  for (const r of GRID.rows) if (Math.abs(r.lat) >= 20 && Math.abs(r.lat) <= 65) {
    const km = r.dLon * 111.2 * Math.cos((r.lat * Math.PI) / 180);
    assert.ok(km > 450 && km < 640, `row ${r.lat}: ${km.toFixed(0)} km`);
  }
  assert.ok(GRID.nCells < 1300, `${GRID.nCells} points`);
});

await test('direction convention: from 270° (westerly) gives u>0', () => {
  assert.equal(Math.round(fromDirection(10, 0)), 270);
  assert.equal(Math.round(toDirection(10, 0)), 90);
});

await test('the job\'s file: int16 tenths read back, NaN stays NaN, another grid is refused', () => {
  const ds = dataset((p) => p.lat === 0);
  const b64 = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  const pack = (a) => b64(Int16Array.from(a, (x) => (x === x ? Math.round(x * 10) : -32768)));
  const file = { ver: 3, sig: GRID.sig, levels: LEVELS, times, fetchedAt: ds.fetchedAt, runInit: null, fetched: b64(ds.fetched), u: {}, v: {} };
  for (const L of LEVELS) { file.u[L] = pack(ds.u[L]); file.v[L] = pack(ds.v[L]); }
  const back = fromFile(JSON.parse(JSON.stringify(file)));
  const eq = gridPoints().find((p) => p.lat === 0).cell, n40 = gridPoints().find((p) => p.lat === 40).cell;
  assert.ok(Number.isNaN(back.u[250][eq]));
  assert.ok(Math.abs(back.u[250][n40] - ds.u[250][n40]) < 0.06);
  assert.deepEqual([...back.fetched], [...ds.fetched]);
  assert.equal(fromFile({ ...file, sig: 'another grid' }), null);
});

await test('missing points stay NaN (no data), not zero', () => {
  const ds = dataset((p) => p.lat <= -70);
  const f = buildField(ds, 0, { mode: 'wind', level: 250 });
  const out = [0, 0];
  assert.equal(sampleField(f, 0, -75, out), false, 'polar south: no data');
  assert.equal(sampleField(f, 0, 45, out), true);
  assert.ok(f.coverage > 0.4 && f.coverage < 0.99, `coverage ${f.coverage}`);
  // single null value -> NaN at that hour only
  assert.ok(Number.isNaN(buildField(ds, 3, { mode: 'wind', level: 500 }).u[NULL_CELL]));
  assert.ok(!Number.isNaN(buildField(ds, 2, { mode: 'wind', level: 500 }).u[NULL_CELL]));
});

await test('a jet band only at its 10° cover: still a complete globe, coarse there', () => {
  const ds = dataset((p) => p.lat <= -25 && p.lat >= -60 && !p.skeleton);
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

await test('shear = upper - lower, NaN propagates; poles are no data', () => {
  const ds = dataset();
  const s = buildField(ds, 0, { mode: 'shear', lower: 850, upper: 250 });
  const out = [0, 0];
  assert.ok(sampleField(s, 10, 0, out));
  assert.ok(Math.abs(out[0] - 50) < 0.5, `shear u at equator ${out[0]}`);
  assert.equal(s.rampMax, 60);
  assert.ok(Number.isNaN(buildField(ds, 3, { mode: 'shear', lower: 850, upper: 500 }).u[NULL_CELL]));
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

await test('staleness and time selection', () => {
  const now = (T0 + 3 * 3600) * 1000;
  const ds = { fetchedAt: now, times, runInit: now - 5 * 3600000 };
  assert.equal(nearestTimeIndex(times, now + 20 * 60000), 3);
  assert.equal(staleness(ds, null, now).stale, false);
  assert.equal(staleness({ ...ds, fetchedAt: now - 8 * 3600000 }, null, now).stale, false, 'one GFS run later is still current');
  assert.equal(staleness({ ...ds, fetchedAt: now - 14 * 3600000 }, null, now).stale, true);
  assert.equal(staleness(ds, null, (T0 + 30 * 3600) * 1000).stale, true);
  assert.equal(staleness({ ...ds, runInit: now - 20 * 3600000 }, null, now).stale, true);
});

console.log(`\n${passed} tests passed`);
