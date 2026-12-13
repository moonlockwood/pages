// data.js — fetches real pressure-level wind from Open-Meteo in the browser.
//
// Limits we design against (Open-Meteo free, non-commercial tier):
//  * 600 calls/minute, 5,000/hour, 10,000/day.
//  * A request for several locations counts once per location, and requests
//    with more than 10 variables (or more than 14 days) count as fractional
//    extra calls. We assume the worst reading of that rule:
//        weight = locations x max(1, variables/10) x max(1, days/14)
//    and keep the request at exactly 10 hourly variables (5 levels x speed +
//    direction), so one location costs 1 call.
//  * Locations go in the URL as comma-separated latitude/longitude lists; we
//    keep every URL under ~4,000 characters by splitting the grid into
//    requests of at most MAX_POINTS points.
//  * Requests are sent one at a time and paced by a client-side budget
//    (450 per rolling minute, 3,000 per hour, 7,000 per day, counted for this
//    browser only), so one full page load stays well inside the limits.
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
// The summer hemisphere is first loaded as that 10° cover, then sharpened.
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

export const API_URL = 'https://api.open-meteo.com/v1/forecast';
export const MAX_POINTS = 230;     // keeps each URL under ~4,000 characters
export const MAX_URL = 4000;

export function chunk(arr, n) {
  const out = [];
  for (let k = 0; k < arr.length; k += n) out.push(arr.slice(k, k + n));
  return out;
}

export const JET_BAND = [25, 60]; // |lat| of the jet bands
const inBand = (p) => Math.abs(p.lat) >= JET_BAND[0] && Math.abs(p.lat) <= JET_BAND[1];

/**
 * Which jet is stronger, measured from the first request (both jet bands at
 * 10°): the mean 250 hPa wind speed over each band's points at the hour
 * nearest `nowMs`. Returns null if either band has no values.
 */
export function measureJets(ds, nowMs = Date.now()) {
  const ti = nearestTimeIndex(ds.times, nowMs), off = ti * ds.grid.nCells;
  const sum = { 1: 0, '-1': 0 }, n = { 1: 0, '-1': 0 };
  for (const p of gridPoints(ds.grid)) {
    if (!p.skeleton || !inBand(p)) continue;
    const u = ds.u[250][off + p.cell], v = ds.v[250][off + p.cell];
    if (u !== u || v !== v) continue;
    const h = p.lat > 0 ? 1 : -1;
    sum[h] += Math.hypot(u, v); n[h]++;
  }
  if (!n[1] || !n[-1]) return null;
  const north = sum[1] / n[1], south = sum[-1] / n[-1];
  return { sign: north >= south ? 1 : -1, north, south };
}

/**
 * The request plan, in the order it is sent. First: both jet bands (25–60°)
 * at 10°, which is enough to measure which jet is stronger right now. Then
 * that jet's band sharpened to 5°, the rest of the globe at 10°, and the
 * other jet's band at 5°. `jet` is the result of measureJets (null before the
 * first request has answered, or if it failed: then north goes first, and
 * the label says it was not measured).
 */
export function planBatches(g = GRID, jet = null) {
  const s = jet ? jet.sign : 1;
  const pts = gridPoints(g);
  const hA = s > 0 ? 'N' : 'S', hB = s > 0 ? 'S' : 'N';
  const why = !jet ? 'the stronger jet, once the first request has measured it'
    : jet.failed ? 'not measured: the first request failed, so north goes first'
      : `stronger jet, measured: mean 250 hPa wind ${(s > 0 ? jet.north : jet.south).toFixed(0)} vs ${(s > 0 ? jet.south : jet.north).toFixed(0)} m/s`;
  const fine = (p, h) => inBand(p) && !p.skeleton && Math.sign(p.lat) === h;
  const groups = [
    { key: 'probe', label: `Both jet bands ${JET_BAND[0]}–${JET_BAND[1]}° N and S at 10° (measures which jet is stronger)`, pts: pts.filter((p) => inBand(p) && p.skeleton) },
    { key: 'jetA', label: `5° jet band ${JET_BAND[0]}–${JET_BAND[1]}°${hA} (${why})`, pts: pts.filter((p) => fine(p, s)) },
    { key: 'rest', label: 'Rest of the globe at 10°', pts: pts.filter((p) => !inBand(p)) },
    { key: 'jetB', label: `5° jet band ${JET_BAND[0]}–${JET_BAND[1]}°${hB}`, pts: pts.filter((p) => fine(p, -s)) },
  ];
  const plan = [];
  for (const gr of groups) {
    // equal-sized parts of at most MAX_POINTS
    const parts = Math.ceil(gr.pts.length / MAX_POINTS);
    const size = Math.ceil(gr.pts.length / parts);
    chunk(gr.pts, size).forEach((p, k) => {
      const lats = p.map((q) => q.lat);
      plan.push({
        key: `${gr.key}${parts > 1 ? String.fromCharCode(97 + k) : ''}`,
        label: parts > 1 ? `${gr.label} (${k + 1}/${parts})` : gr.label,
        group: gr.key, points: p,
        latRange: [Math.min(...lats), Math.max(...lats)],
      });
    });
  }
  return plan;
}

// Request variants: the first is preferred (explicit global GFS, nearest grid
// cell, a rolling window around "now"). If the API rejects it (HTTP 400) we
// fall back to a minimal request that uses Open-Meteo's default model mix.
export const VARIANTS = [
  { id: 'gfs', label: 'NOAA GFS (models=gfs_global)', model: 'gfs_global',
    params: { models: 'gfs_global', cell_selection: 'nearest', past_hours: '3', forecast_hours: '24' } },
  { id: 'best', label: 'Open-Meteo best_match (default model blend)', model: 'best_match',
    params: { forecast_days: '2' } },
];

export function hourlyVars(levels = LEVELS) {
  return levels.flatMap((L) => [`wind_speed_${L}hPa`, `wind_direction_${L}hPa`]);
}

/** Worst-case call weight of one request, per Open-Meteo's fractional-call rule. */
export function requestWeight(nLocations, nVariables = hourlyVars().length, nDays = 2) {
  return nLocations * Math.max(1, nVariables / 10) * Math.max(1, nDays / 14);
}

// Literal commas (allowed in a query string) keep the URL much shorter than %2C.
export function buildUrl(points, variant) {
  const q = [
    `latitude=${points.map((p) => p.lat).join(',')}`,
    `longitude=${points.map((p) => p.lon).join(',')}`,
    `hourly=${hourlyVars().join(',')}`,
    'wind_speed_unit=ms', 'timeformat=unixtime', 'timezone=GMT',
    ...Object.entries(variant.params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`),
  ];
  return `${API_URL}?${q.join('&')}`;
}

// ---------------------------------------------------------------- budget
// A client-side log of what this browser has asked Open-Meteo for, kept in
// localStorage so that reloads share it. It cannot see other apps on the same
// IP address, so it stays well below the published limits.
export const LIMITS = { minute: 600, hour: 5000, day: 10000 };
export const BUDGET = { minute: 450, hour: 3000, day: 7000 };
const LOG_KEY = 'wotw-sendlog-v1';

export class Budget {
  constructor(storage = globalThis.localStorage, now = () => Date.now()) {
    this.storage = storage; this.now = now;
    this.log = [];
    try { this.log = JSON.parse(storage?.getItem(LOG_KEY) || '[]').filter((e) => Array.isArray(e)); } catch { this.log = []; }
    this._prune();
  }
  _prune() { const t = this.now(); this.log = this.log.filter(([ts]) => t - ts < 86400000); }
  _save() { try { this.storage?.setItem(LOG_KEY, JSON.stringify(this.log)); } catch { /* full or blocked */ } }
  used(windowMs) { const t = this.now(); return this.log.reduce((s, [ts, w]) => (t - ts < windowMs ? s + w : s), 0); }
  usage() { this._prune(); return { minute: this.used(60000), hour: this.used(3600000), day: this.used(86400000) }; }
  /** ms to wait before a request of weight w fits the minute budget; Infinity if the hour/day budget is spent. */
  delayFor(w) {
    this._prune();
    const t = this.now();
    if (this.used(3600000) + w > BUDGET.hour || this.used(86400000) + w > BUDGET.day) return Infinity;
    const recent = this.log.filter(([ts]) => t - ts < 60000).sort((a, b) => a[0] - b[0]);
    let sum = recent.reduce((s, e) => s + e[1], 0);
    if (sum + w <= BUDGET.minute) return 0;
    for (const [ts, ew] of recent) {
      sum -= ew;
      if (sum + w <= BUDGET.minute) return ts + 60000 - t + 250;
    }
    return 60250;
  }
  record(w) { this._prune(); this.log.push([this.now(), w]); this._save(); }
  canAfford(w) { return this.delayFor(w) !== Infinity; }
}

// ---------------------------------------------------------------- fetching
export class FetchError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}

async function fetchJson(url, timeoutMs = 30000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { signal: ctl.signal });
  } catch (e) {
    throw new FetchError('network', e.name === 'AbortError' ? 'timed out' : `network/CORS error (${e.message})`);
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  if (res.status === 429) {
    const reason = body?.reason || 'rate limited (HTTP 429)';
    throw new FetchError(/hour|daily|day/i.test(reason) ? 'quota' : 'rate-limit', reason, 429);
  }
  if (res.status === 400) throw new FetchError('bad-request', body?.reason || 'rejected (HTTP 400)', 400);
  if (!res.ok) throw new FetchError('server', body?.reason || `HTTP ${res.status}`, res.status);
  if (body && body.error) throw new FetchError('bad-request', body.reason || 'API error', res.status);
  if (!body) throw new FetchError('server', 'empty or non-JSON response', res.status);
  return body;
}

export function emptyDataset(times, variant) {
  const nT = times.length;
  const u = {}, v = {};
  for (const L of LEVELS) {
    u[L] = new Float32Array(nT * GRID.nCells).fill(NaN);
    v[L] = new Float32Array(nT * GRID.nCells).fill(NaN);
  }
  return {
    grid: GRID, levels: LEVELS.slice(), times: times.slice(),
    u, v, fetched: new Uint8Array(GRID.nCells),
    model: variant.model, modelLabel: variant.label, variant: variant.id,
    fetchedAt: Date.now(), startedAt: Date.now(), runInit: null, source: 'live', batches: [], notes: [],
  };
}

// Merge one response into the dataset. Values that are null in the response
// stay NaN ("no data", never zero wind). A location counts as fetched once
// the API has answered for it, even if every value was null.
export function mergeBatch(ds, points, body) {
  const list = Array.isArray(body) ? body : [body];
  const tIndex = new Map(ds.times.map((t, k) => [t, k]));
  const nC = ds.grid.nCells;
  let filled = 0;
  const rad = Math.PI / 180;
  for (let k = 0; k < points.length && k < list.length; k++) {
    const loc = list[k];
    const hourly = loc && loc.hourly;
    if (!hourly || !Array.isArray(hourly.time)) continue;
    const cell = points[k].cell;
    ds.fetched[cell] = 1;
    const tMap = hourly.time.map((t) => tIndex.get(t));
    for (const L of ds.levels) {
      const S = hourly[`wind_speed_${L}hPa`];
      const D = hourly[`wind_direction_${L}hPa`];
      if (!Array.isArray(S) || !Array.isArray(D)) continue;
      const unit = loc.hourly_units && loc.hourly_units[`wind_speed_${L}hPa`];
      const f = unit === 'km/h' ? 1 / 3.6 : unit === 'kn' ? 0.514444 : unit === 'mp/h' ? 0.44704 : 1;
      for (let t = 0; t < tMap.length; t++) {
        const ti = tMap[t];
        if (ti === undefined) continue;
        const s = S[t], d = D[t];
        if (s === null || d === null || s === undefined || d === undefined || !Number.isFinite(s) || !Number.isFinite(d)) continue;
        const sp = s * f;
        ds.u[L][ti * nC + cell] = -sp * Math.sin(d * rad);
        ds.v[L][ti * nC + cell] = -sp * Math.cos(d * rad);
        filled++;
      }
    }
  }
  return filled;
}

export const batchFetched = (ds, b) => b.points.every((p) => ds.fetched[p.cell] === 1);
export const isComplete = (ds) => !!ds && ds.fetched.every((x) => x === 1);

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetch the grid batch by batch, paced by the budget. onProgress(ds) runs
 * after every batch so the page can draw what it has. Batches that fail stay
 * NaN (drawn as "no data") and are reported. With `base`, a partly loaded
 * dataset from this same hour is completed instead of starting again.
 */
export async function loadDataset({
  onProgress = () => {}, onBatch = () => {}, base = null, run = null,
  budget = new Budget(), now = () => Date.now(), sleep = realSleep,
} = {}) {
  let variantIdx = 0;
  let ds = null;
  const notes = [];
  if (base && base.grid?.sig === GRID.sig && base.variant === VARIANTS[0].id) {
    ds = base;
    variantIdx = 0;
    ds.source = 'live';
  }
  let jet = ds?.jetOrder || null;
  let plan = planBatches(GRID, jet);
  const batches = plan.map((b, k) => ({ index: k, key: b.key, label: b.label, n: b.points.length, status: 'pending', message: '', latRange: b.latRange, eta: null }));
  // After the first request (both jet bands at 10°): measure which jet is
  // stronger and send that one's 5° band next. The probe is the same in
  // every plan, so only the requests not yet sent change.
  const measure = () => {
    if (jet) return;
    jet = (ds && measureJets(ds, now())) || { sign: 1, failed: true };
    plan = planBatches(GRID, jet);
    plan.forEach((b, k) => { batches[k].label = b.label; batches[k].latRange = b.latRange; });
  };
  let stopAll = null;
  const queue = plan.map((_, k) => k);

  while (queue.length) {
    const k = queue.shift();
    if (plan[k].key !== 'probe') measure(); // also when the probe was reused or skipped
    const batch = batches[k], pts = plan[k].points;
    if (stopAll) { batch.status = 'error'; batch.message = stopAll; continue; }
    if (ds && batchFetched(ds, plan[k])) { batch.status = 'ok'; batch.message = 'kept from earlier this hour'; batch.reused = true; continue; }
    const retryDelays = [20000, 60000];
    let attempt = 0;
    for (;;) {
      const w = requestWeight(pts.length);
      const wait = budget.delayFor(w);
      if (wait === Infinity) {
        stopAll = 'skipped: this browser’s hourly/daily Open-Meteo budget is used up';
        batch.status = 'error'; batch.message = stopAll;
        break;
      }
      if (wait > 0) {
        batch.status = 'scheduled';
        batch.eta = now() + wait;
        batch.message = 'paced to stay inside the per-minute limit';
        onBatch(batches);
        await sleep(wait);
        continue; // re-check the budget
      }
      batch.status = 'loading'; batch.eta = null;
      batch.message = attempt ? `retry ${attempt}` : '';
      onBatch(batches);
      budget.record(w);
      try {
        const body = await fetchJson(buildUrl(pts, VARIANTS[variantIdx]));
        const first = Array.isArray(body) ? body[0] : body;
        const times = first?.hourly?.time;
        if (!Array.isArray(times) || !times.length) throw new FetchError('server', 'response has no hourly times');
        if (ds && (ds.times.length !== times.length || ds.times[0] !== times[0])) {
          // The hour moved on since the earlier part was fetched: start over.
          notes.push('The hourly window moved since the earlier part was fetched; fetched the whole grid again.');
          ds = null;
          batches.forEach((b, j) => { if (b.reused) { b.status = 'pending'; b.message = ''; b.reused = false; queue.push(j); } });
        }
        if (!ds) {
          ds = emptyDataset(times, VARIANTS[variantIdx]);
          ds.startedAt = now();
          if (run) ds.runInit = run.init;
        }
        const filled = mergeBatch(ds, pts, body);
        batch.status = filled > 0 ? 'ok' : 'empty';
        batch.message = filled > 0 ? '' : 'response contained only nulls';
        break;
      } catch (e) {
        if (e.kind === 'bad-request' && !ds && variantIdx < VARIANTS.length - 1) {
          notes.push(`Preferred request rejected (“${e.message}”); fell back to ${VARIANTS[variantIdx + 1].label}.`);
          variantIdx++;
          continue; // same batch, simpler request
        }
        if (e.kind === 'quota') {
          stopAll = `skipped: ${e.message}`;
          batch.status = 'error'; batch.message = e.message;
          break;
        }
        if ((e.kind === 'rate-limit' || e.kind === 'network' || e.kind === 'server') && attempt < retryDelays.length) {
          const d = e.kind === 'rate-limit' ? 65000 : retryDelays[attempt];
          batch.status = 'waiting';
          batch.eta = now() + d;
          batch.message = `${e.message}; retrying in ${Math.round(d / 1000)} s`;
          onBatch(batches);
          await sleep(d);
          attempt++;
          continue;
        }
        batch.status = 'error';
        batch.message = e.message;
        break;
      }
    }
    if (plan[k].key === 'probe') measure();
    onBatch(batches);
    if (ds) { ds.fetchedAt = now(); ds.batches = batches; ds.notes = notes; ds.jetOrder = jet; onProgress(ds, batches); }
  }
  if (ds) { ds.batches = batches; ds.notes = notes; ds.jetOrder = jet; }
  return { ds, batches, notes };
}

/** Model run time from Open-Meteo's model-update metadata (best effort). */
export async function fetchModelRun(model) {
  const map = { gfs_global: 'ncep_gfs025' };
  const id = map[model];
  if (!id) return null;
  try {
    const meta = await fetchJson(`https://api.open-meteo.com/data/${id}/static/meta.json`, 10000);
    if (!Number.isFinite(meta.last_run_initialisation_time)) return null;
    return {
      init: meta.last_run_initialisation_time * 1000,
      available: Number.isFinite(meta.last_run_availability_time) ? meta.last_run_availability_time * 1000 : null,
      id,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- local cache
// Winds are stored as int16 tenths of m/s (NaN = -32768), base64-encoded:
// ~0.9 MB for the whole grid, well inside localStorage's few megabytes.
const CACHE_KEY = 'wotw-cache-v3';
const NAN16 = -32768;

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function packF32(a) {
  const q = new Int16Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    q[i] = x === x ? Math.max(-32767, Math.min(32767, Math.round(x * 10))) : NAN16;
  }
  return bytesToB64(new Uint8Array(q.buffer));
}
function unpackF32(b64) {
  const by = b64ToBytes(b64);
  const q = new Int16Array(by.buffer, by.byteOffset, by.byteLength / 2);
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = q[i] === NAN16 ? NaN : q[i] / 10;
  return out;
}

export function serialize(ds) {
  const u = {}, v = {};
  for (const L of ds.levels) { u[L] = packF32(ds.u[L]); v[L] = packF32(ds.v[L]); }
  return JSON.stringify({
    ver: 3, sig: ds.grid.sig, levels: ds.levels, times: ds.times, model: ds.model, modelLabel: ds.modelLabel,
    variant: ds.variant, fetchedAt: ds.fetchedAt, startedAt: ds.startedAt, runInit: ds.runInit,
    batches: ds.batches, notes: ds.notes || [], jetOrder: ds.jetOrder || null, fetched: bytesToB64(ds.fetched), u, v,
  });
}

export function deserialize(text) {
  const o = JSON.parse(text);
  if (o.ver !== 3 || o.sig !== GRID.sig) return null;
  if (o.levels.join() !== LEVELS.join()) return null;
  const u = {}, v = {};
  for (const L of o.levels) { u[L] = unpackF32(o.u[L]); v[L] = unpackF32(o.v[L]); }
  const fetched = b64ToBytes(o.fetched);
  if (fetched.length !== GRID.nCells || u[o.levels[0]].length !== o.times.length * GRID.nCells) return null;
  return { ...o, grid: GRID, fetched, u, v, source: 'cache' };
}

export function loadCached(storage = globalThis.localStorage) {
  try {
    const text = storage && storage.getItem(CACHE_KEY);
    return text ? deserialize(text) : null;
  } catch { return null; }
}

export function saveCache(ds, storage = globalThis.localStorage) {
  try { storage.setItem(CACHE_KEY, serialize(ds)); return true; } catch { return false; }
}

export function nearestTimeIndex(times, nowMs = Date.now()) {
  let best = 0, bd = Infinity;
  times.forEach((t, k) => { const d = Math.abs(t * 1000 - nowMs); if (d < bd) { bd = d; best = k; } });
  return best;
}

// GFS runs every 6 h and reaches Open-Meteo a few hours later, so a copy can
// honestly be several hours old. These are the points where it stops being
// "current".
export const STALE_FETCH_MS = 7 * 3600 * 1000;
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

/** Should the page fetch (or finish fetching) now? Returns a reason or null. */
export function fetchReason(ds, run, nowMs = Date.now()) {
  if (!ds) return 'nothing cached';
  if (ds.variant !== VARIANTS[0].id && nowMs - ds.fetchedAt > 3600000) return 'retrying the preferred GFS request';
  if (!isComplete(ds)) return 'cached copy is incomplete';
  const tLast = ds.times[ds.times.length - 1] * 1000;
  if (nowMs > tLast - 3 * 3600000) return 'cached hours are running out';
  if (nowMs - ds.fetchedAt > 6 * 3600000) return 'cached copy is over 6 h old';
  if (run && ds.runInit && run.init > ds.runInit && nowMs - ds.fetchedAt > 30 * 60000) return 'a newer model run is available';
  if (!run && !ds.runInit && nowMs - ds.fetchedAt > 3 * 3600000) return 'model run unknown and copy is over 3 h old';
  return null;
}
