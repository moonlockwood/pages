// data.js — the model wind the page draws, read from the scheduled job's file.
//
// The page asks Open-Meteo nothing. The job (job/run.py) asks it once an hour
// which GFS run it serves, and only when a new run is out fetches this grid's
// wind at the five levels, once for every viewer, onto the data branch. Its
// file holds u and v as int16 tenths of m/s, base64; -32768 is no data, which
// stays NaN here and is never drawn as calm. The job reads the grid and levels
// below from this file, so the two never differ.
//  * Direction is meteorological ("from"), so u = -s*sin(d), v = -s*cos(d).

export const LEVELS = [850, 700, 500, 250, 100];

// ---------------------------------------------------------------- the grid
// A "reduced" lat/lon grid: rows of constant latitude, each with its own
// longitude spacing. In the jet bands (20–65° N and S) rows are 5° of
// latitude apart and the longitude spacing is chosen so that points are
// roughly as far apart east–west as north–south (≈550 km), like the reduced
// grids used by weather centres. Elsewhere rows are 10° apart.
//
// skel: which points make up the coarse 10° cover of a row
//   1 = every point, 2 = every other point, 0 = none (a 5°-only row).
// A row only partly there is drawn from that cover.
export const ROW_SPEC = [
  // lat, dLon, skel
  [-80, 60, 1], [-70, 30, 1], [-65, 12, 0], [-60, 10, 2], [-55, 9, 0], [-50, 7.5, 2],
  [-45, 7.2, 0], [-40, 6, 2], [-35, 6, 0], [-30, 6, 2], [-25, 6, 0], [-20, 5, 2],
  [-10, 10, 1], [0, 10, 1], [10, 10, 1],
  [20, 5, 2], [25, 6, 0], [30, 6, 2], [35, 6, 0], [40, 6, 2], [45, 7.2, 0],
  [50, 7.5, 2], [55, 9, 0], [60, 10, 2], [65, 12, 0], [70, 30, 1], [80, 60, 1],
];
export const MAX_ROW_GAP = 10.001; // degrees; wider gaps between usable rows = no data
export const LAT_LIMIT = 80;       // the grid stops here: poleward is "not requested"

function makeGrid(spec) {
  const rows = [];
  let off = 0;
  for (const [lat, dLon, skel] of spec) {
    const n = Math.round(360 / dLon);
    if (Math.abs(n * dLon - 360) > 1e-9) throw new Error(`row ${lat}: 360 not divisible by ${dLon}`);
    if (skel === 2 && n % 2) throw new Error(`row ${lat}: skeleton stride 2 needs an even count`);
    rows.push({ lat, dLon, n, skel, off });
    off += n;
  }
  return { rows, nCells: off, latMin: spec[0][0], latMax: spec[spec.length - 1][0], sig: `${spec.map((r) => r.join(':')).join('|')}#${LEVELS.join(',')}` };
}
export const GRID = makeGrid(ROW_SPEC);

const r2 = (x) => Math.round(x * 100) / 100;

export function gridPoints(g = GRID) {
  const pts = [];
  g.rows.forEach((row, ri) => {
    for (let j = 0; j < row.n; j++) {
      pts.push({
        lat: row.lat, lon: r2(-180 + j * row.dLon), cell: row.off + j, row: ri, j,
        skeleton: row.skel === 1 || (row.skel === 2 && j % 2 === 0),
      });
    }
  });
  return pts;
}

// ---------------------------------------------------------------- the job's file
// Where the job's file is read from: the data branch, which
// raw.githubusercontent.com serves to any origin.
export const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/weather-above/';

function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const NAN16 = -32768;
function unpackF32(b64) {
  const by = b64ToBytes(b64);
  const q = new Int16Array(by.buffer, by.byteOffset, by.byteLength / 2);
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = q[i] === NAN16 ? NaN : q[i] / 10;
  return out;
}

/** The job's grid as a dataset, or null if it is not of this page's grid and levels. */
export function fromFile(o) {
  if (!o || o.ver !== 3 || o.sig !== GRID.sig) return null;
  if (o.levels.join() !== LEVELS.join()) return null;
  const u = {}, v = {};
  for (const L of o.levels) { u[L] = unpackF32(o.u[L]); v[L] = unpackF32(o.v[L]); }
  const fetched = b64ToBytes(o.fetched);
  if (fetched.length !== GRID.nCells || u[o.levels[0]].length !== o.times.length * GRID.nCells) return null;
  return { ...o, grid: GRID, fetched, u, v, source: 'live' };
}

/** The job's file: { job: its last visit (ok, error, attemptedAt, fetchedAt), ds: the grid or null }. */
export async function readWinds() {
  const response = await fetch(new URL('winds.json', DATA_URL), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`the job's file: HTTP ${response.status}`);
  const file = await response.json();
  const ds = fromFile(file.winds);
  if (file.winds && !ds) throw new Error('the job\'s file is not of this page\'s grid');
  return { job: { ok: file.ok, error: file.error, attemptedAt: file.attemptedAt, fetchedAt: file.fetchedAt }, ds };
}

export function nearestTimeIndex(times, nowMs = Date.now()) {
  let best = 0, bd = Infinity;
  times.forEach((t, k) => { const d = Math.abs(t * 1000 - nowMs); if (d < bd) { bd = d; best = k; } });
  return best;
}

// GFS runs every 6 h and reaches Open-Meteo a few hours later, so a copy can
// honestly be several hours old. The job fetches each run once, within the
// hour it is out, so a copy fetched over 13 h ago means a run was missed.
// These are the points where it stops being "current".
export const STALE_FETCH_MS = 13 * 3600 * 1000;
export const STALE_RUN_MS = 18 * 3600 * 1000;

/** Staleness: why this data should not be trusted as "current". */
export function staleness(ds, run, nowMs = Date.now()) {
  const reasons = [];
  if (!ds) return { stale: false, reasons, newerRun: false };
  const age = nowMs - ds.fetchedAt;
  if (age > STALE_FETCH_MS) reasons.push(`fetched ${Math.round(age / 3600000)} h ago`);
  const tFirst = ds.times[0] * 1000, tLast = ds.times[ds.times.length - 1] * 1000;
  if (nowMs > tLast + 3600000) reasons.push('all forecast hours are in the past');
  else if (nowMs < tFirst - 3600000) reasons.push('clock is before the data window');
  const init = ds.runInit ?? run?.init ?? null;
  if (init && nowMs - init > STALE_RUN_MS) reasons.push(`model run is ${Math.round((nowMs - init) / 3600000)} h old`);
  const newerRun = !!(run && ds.runInit && run.init > ds.runInit);
  return { stale: reasons.length > 0, reasons, newerRun };
}

