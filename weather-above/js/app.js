// app.js: wires the job's data, the field, the stage and the console together,
// in the house's three surfaces (caption line, rollover, docs drawer).
import { LEVELS, GRID, LAT_LIMIT, gridPoints, readWinds, nearestTimeIndex, staleness } from './data.js';
import { buildField, makeField, sampleField, fromDirection, toDirection, coreMask, onCore, jetName, JET_CORE_MS, CORE_MIN_KM } from './field.js';
import { loadOpenBridge, toggleGroup, OB_VERSION } from './ui.js';
import { caption as makeCaption, rollover as makeRollover, drawer as makeDrawer, palette, PALETTES, age, utc, vu, esc } from '../../house/surfaces.js';

const KM = { 850: 1.5, 700: 3, 500: 5.5, 250: 10.5, 100: 16 };
const ALT = (L) => `${KM[L]} km`;
const ABOUT_LEVEL = {
  850: 'low-level wind, above most of the friction of the ground',
  700: 'the lower troposphere, where weather systems are steered',
  500: 'the middle of the troposphere, the classic steering level',
  250: 'near the tropopause, where the jet streams run',
  100: 'the lower stratosphere, above almost all weather',
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const READ_EVERY_MS = 15 * 60 * 1000; // the job's file changes at most once an hour
const CADENCE_S = 3480;               // the registry's line for Open-Meteo, until sources.json is read
const MINUS = '−';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
// the window's size, read once a resize rather than every frame (a read can force a layout)
const view = { w: innerWidth, h: innerHeight };
addEventListener('resize', () => { view.w = innerWidth; view.h = innerHeight; });
const isPhone = () => view.w < 600;
const wallQ = (() => { const q = new URLSearchParams(location.search).get('wall'); return q === '1' ? true : q === '0' ? false : null; })();
const isWall = () => (wallQ ?? innerWidth >= 2560);

const state = {
  mode: 'wind', level: 250, lower: 850, upper: 250, proj: 'globe',
  tIndex: 0, ds: null, job: null, loading: false, liveError: null, errorSince: null,
  ob: null, coast: { state: 'loading', msg: 'loading' }, stageError: null,
  field: null, stale: { stale: false, reasons: [], newerRun: false }, heard: null,
  point: null, hoverKey: null, palette: 'night', registry: null, view: { band: 'globe', zoom: 1, centre: [-35, 38] },
  peak: null, started: Date.now(),
};
let stage = null;
const ctl = {};

// ------------------------------------------------------------------ words
function fmtUTC(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
function fmtRel(ms) {
  const h = Math.round((ms - Date.now()) / 3600000);
  return h === 0 ? 'now' : h > 0 ? `in ${h} h` : `${-h} h ago`;
}
const fmtLat = (v) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? 'E' : 'W'}`;
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (deg) => COMPASS[Math.round(deg / 22.5) % 16];
const kmh = (ms) => Math.round(ms * 3.6 / 10) * 10;

// Where a place is, in a word or two, for the caption.
const REGIONS = [
  ['Greenland', -73, -12, 60, 84], ['Alaska', -170, -130, 52, 72], ['Canada', -140, -52, 49, 72],
  ['the United States', -125, -67, 25, 49], ['Mexico', -118, -86, 14, 32], ['Europe', -10, 40, 36, 72],
  ['North Africa', -17, 35, 15, 36], ['the Middle East', 35, 62, 12, 40], ['Siberia', 60, 180, 50, 75],
  ['Central Asia', 40, 90, 36, 50], ['Japan', 129, 146, 30, 46], ['China', 90, 125, 20, 50], ['India', 68, 90, 6, 30],
  ['Southeast Asia', 92, 125, -10, 20], ['Australia', 113, 154, -39, -11], ['South America', -82, -34, -56, 12],
  ['Africa', -17, 51, -35, 15],
];
export function regionOf(lon, lat) {
  if (lat > 66) return 'the Arctic';
  if (lat < -55) return 'the Southern Ocean';
  for (const [name, w, e, s, n] of REGIONS) if (lon >= w && lon <= e && lat >= s && lat <= n) return name;
  if (lon >= 20 && lon <= 120 && lat < 25) return 'the Indian Ocean';
  if (lat >= 0) return lon > -100 && lon < -6 ? 'the North Atlantic' : 'the North Pacific';
  return lon > -70 && lon < 20 ? 'the South Atlantic' : 'the South Pacific';
}
const bare = (r) => r.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase());

// ------------------------------------------------------------------ the field and its numbers
function emptyField() {
  const n = GRID.nCells;
  return makeField(GRID, new Float32Array(n).fill(NaN), new Float32Array(n).fill(NaN), new Uint8Array(n), state);
}
const POINTS = gridPoints();
/** The fastest grid point of a field: { speed, lon, lat }, optionally only within an angle of a centre. */
function peakOf(f, centre = null, within = Math.PI) {
  let best = null;
  const c = centre && [Math.cos(centre[1] * Math.PI / 180) * Math.cos(centre[0] * Math.PI / 180), Math.cos(centre[1] * Math.PI / 180) * Math.sin(centre[0] * Math.PI / 180), Math.sin(centre[1] * Math.PI / 180)];
  const cosW = Math.cos(within);
  for (const p of POINTS) {
    const u = f.u[p.cell], v = f.v[p.cell];
    if (!(u === u && v === v)) continue;
    if (c) {
      const cp = Math.cos(p.lat * Math.PI / 180);
      if (cp * Math.cos(p.lon * Math.PI / 180) * c[0] + cp * Math.sin(p.lon * Math.PI / 180) * c[1] + Math.sin(p.lat * Math.PI / 180) * c[2] < cosW) continue;
    }
    const s = Math.hypot(u, v);
    if (!best || s > best.speed) best = { speed: s, lon: p.lon, lat: p.lat };
  }
  return best;
}
/** Mean speed over the sphere (area-weighted), for the profile's bars. */
function meanOf(ds, t, L) {
  const n = GRID.nCells, U = ds.u[L], V = ds.v[L];
  let s = 0, w = 0;
  for (const p of POINTS) {
    const u = U[t * n + p.cell], v = V[t * n + p.cell];
    if (!(u === u && v === v)) continue;
    const row = GRID.rows[p.row], k = Math.cos(p.lat * Math.PI / 180) * row.dLon;
    s += Math.hypot(u, v) * k; w += k;
  }
  return w ? s / w : NaN;
}
const levelCache = { key: '', fields: {} };
function fieldAt(L) {
  const key = `${state.ds?.fetchedAt}|${state.tIndex}`;
  if (levelCache.key !== key) { levelCache.key = key; levelCache.fields = {}; }
  return (levelCache.fields[L] ||= buildField(state.ds, state.tIndex, { mode: 'wind', level: L }));
}

// ------------------------------------------------------------------ freshness (§4.5)
function freshness() {
  const now = Date.now();
  const job = state.job, cadence = state.registry?.sources?.find((s) => s.id === 'open-meteo')?.cadence ?? CADENCE_S;
  const heardIso = job ? (job.ok ? job.attemptedAt : job.fetchedAt) : null;
  const heard = heardIso ? Date.parse(heardIso) : null;
  const ageS = heard ? (now - heard) / 1000 : null;
  const model = staleness(state.ds, null, now);
  const stale = Boolean(state.ds) && ((ageS != null && ageS > 2 * cadence) || model.stale);
  let words;
  if (!state.ds) words = state.liveError ? 'Open-Meteo: no data' : 'Open-Meteo not heard yet';
  else if (stale) words = `Open-Meteo last heard ${age(ageS)} · stale${model.stale ? ` (${model.reasons[0]})` : ''}`;
  else words = `all fresh · ${utc(now / 1000, true)} UTC`;
  return { stale, words, ageS, heard, reasons: model.reasons };
}

// ------------------------------------------------------------------ update
function update() {
  const ds = state.ds;
  const fr = freshness();
  state.heard = fr;
  state.stale = { stale: fr.stale, reasons: fr.reasons };
  state.field = ds ? buildField(ds, state.tIndex, state) : emptyField();
  state.peak = ds ? peakOf(state.field) : null;
  if (stage) {
    stage.setField(state.field, { stale: fr.stale });
    stage.setTime(ds ? ds.times[state.tIndex] * 1000 : Date.now());
    stage.setShowMissing(Boolean(ds) || Boolean(state.liveError));
  }
  render();
}

function render() {
  syncControls();
  renderTime();
  renderProfile();
  renderSpark();
  renderPoint();
  renderCaption();
  renderBanner();
  $('fresh').textContent = (state.heard || freshness()).words;
  const p = state.peak;
  document.title = p ? `${Math.round(p.speed)} m/s over ${regionOf(p.lon, p.lat)} · the weather above the weather` : 'The weather above the weather';
}

function syncControls() {
  ctl.mode?.set(state.mode);
  for (const b of $('projSwitch').children) b.setAttribute('aria-pressed', String(b.dataset.v === state.proj));
  const sl = $('timeSlider');
  sl.setAttribute('max', String(Math.max(1, (state.ds?.times.length || 2) - 1)));
  sl.setAttribute('value', String(state.tIndex));
}

function renderTime() {
  const ds = state.ds;
  if (ds) {
    const t = ds.times[state.tIndex] * 1000;
    $('timeLabel').textContent = fmtUTC(t);
    $('timeRel').textContent = fmtRel(t);
  } else {
    $('timeLabel').textContent = state.loading || !state.liveError ? 'reading…' : 'no data';
    $('timeRel').textContent = '';
  }
  const init = ds?.runInit;
  if (init) {
    const d = new Date(init), lead = Math.round((ds.times[state.tIndex] * 1000 - init) / 3600000);
    $('runLine').textContent = `GFS ${pad(d.getUTCHours())}Z ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} · forecast +${lead} h`;
  } else $('runLine').textContent = '';
}

// The level control as a picture of the sky (§9.3.1): five stops at their true heights,
// Everest and a cruising airliner for scale, and each level's mean wind as a bar.
const TOP_KM = 17.5;
function buildProfile() {
  const host = $('profile');
  host.insertAdjacentHTML('afterbegin', '<svg class="sky" aria-hidden="true"></svg>');
  const svg = host.querySelector('svg.sky');
  ctl.stops = {};
  for (const L of [...LEVELS].reverse()) {
    const b = document.createElement('button');
    b.className = 'stop'; b.setAttribute('role', 'radio'); b.dataset.level = L;
    b.style.top = `${(1 - KM[L] / TOP_KM) * 100}%`;
    b.innerHTML = `<span class="km">${KM[L]} <span class="u">km</span></span><span class="hpa">${L} hPa</span><span class="mean"><i></i><span></span></span>`;
    b.title = ABOUT_LEVEL[L];
    b.addEventListener('click', () => chooseLevel(L));
    b.addEventListener('keydown', (e) => {
      const i = LEVELS.indexOf(L);
      const to = e.key === 'ArrowUp' ? LEVELS[i + 1] : e.key === 'ArrowDown' ? LEVELS[i - 1] : null;
      if (to) { e.preventDefault(); e.stopPropagation(); chooseLevel(to); ctl.stops[to].focus(); }
    });
    host.append(b);
    ctl.stops[L] = b;
  }
  ctl.sky = svg;
}
function chooseLevel(L) {
  if (state.mode === 'wind') state.level = L;
  else if (L !== state.lower && L !== state.upper) {
    // the nearer end of the pair moves; the lower stays below the upper
    if (Math.abs(KM[L] - KM[state.lower]) <= Math.abs(KM[L] - KM[state.upper]) && L > state.upper) state.lower = L;
    else if (L < state.lower) state.upper = L;
    else state.lower = L;
  }
  update();
  announce(state.mode === 'wind' ? `Wind at ${ALT(L)}, ${L} hPa` : `Shear from ${ALT(state.lower)} to ${ALT(state.upper)}`);
}
function renderProfile() {
  const host = $('profile'), svg = ctl.sky;
  const H = host.clientHeight || 304, y = (km) => (1 - km / TOP_KM) * H;
  const shear = state.mode === 'shear';
  const means = {};
  if (state.ds) for (const L of LEVELS) means[L] = meanOf(state.ds, state.tIndex, L);
  const maxMean = Math.max(30, ...Object.values(means).filter((x) => x === x));
  for (const L of LEVELS) {
    const b = ctl.stops[L], on = shear ? L === state.lower || L === state.upper : L === state.level;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    const m = means[L];
    b.querySelector('.mean i').style.width = m === m && m != null ? `${(m / maxMean) * 3}rem` : '0';
    b.querySelector('.mean span').innerHTML = m === m && m != null ? `${vu(Math.round(m), 'm/s')}` : '<span class="u">no data</span>';
    b.setAttribute('aria-label', `${KM[L]} km, ${L} hPa${m === m && m != null ? `, mean wind ${Math.round(m)} m/s` : ''}`);
  }
  const ticks = [0, 5, 10, 15].map((k) => `<line x1="0" x2="40" y1="${y(k)}" y2="${y(k)}" stroke="var(--h-divider)"/><text x="0" y="${y(k) - 3}" fill="var(--h-dim)" font-size="11">${k}${k === 15 ? ' km' : ''}</text>`).join('');
  const ev = y(8.85), gr = y(0);
  const mountain = `<path d="M2 ${gr} L14 ${y(4)} L19 ${y(5.2)} L28 ${ev} L33 ${y(6.8)} L40 ${y(3)} L44 ${gr} Z" fill="var(--h-faint)" opacity="0.6"/>
    <text x="52" y="${ev + 4}" fill="var(--h-dim)" font-size="11">Everest, 8.8 km</text>`;
  const pl = y(11.6);
  const plane = `<path d="M10 ${pl} h26 M24 ${pl} l-5 -6 M24 ${pl} l-5 6 M12 ${pl} l-3 -3" stroke="var(--h-dim)" fill="none"/>
    <text x="52" y="${y(12.9) + 4}" fill="var(--h-dim)" font-size="11">airliners cruise, 10–12 km</text>`;
  const pair = shear ? `<line x1="46" x2="46" y1="${y(KM[state.upper])}" y2="${y(KM[state.lower])}" stroke="var(--h-ink)" stroke-width="1.5"/>` : '';
  svg.innerHTML = ticks + mountain + plane + pair;
}

// The time strip (§9.3.2): the fastest wind anywhere, hour by hour, the hour shown marked.
function renderSpark() {
  const svg = $('spark'), ds = state.ds;
  const W = svg.clientWidth || 288, H = svg.clientHeight || 60;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!ds) { svg.innerHTML = `<text x="0" y="${H / 2}">${state.liveError ? 'no data' : ''}</text>`; return; }
  const cache = (renderSpark.cache ||= {});
  const key = `${ds.fetchedAt}|${state.mode}|${state.level}|${state.lower}|${state.upper}`;
  if (cache.key !== key) {
    cache.key = key;
    cache.peaks = ds.times.map((_, t) => peakOf(buildField(ds, t, state))?.speed ?? NaN);
  }
  const peaks = cache.peaks, n = peaks.length, ok = peaks.filter((x) => x === x);
  const hi = Math.max(...ok) + 2, lo = Math.max(0, Math.min(...ok) - 8);
  const x = (i) => 2 + (i / (n - 1)) * (W - 4), y = (v) => 16 + (1 - (v - lo) / (hi - lo || 1)) * (H - 34);
  const line = peaks.map((v, i) => (v === v ? `${i && peaks[i - 1] === peaks[i - 1] ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}` : '')).join(' ');
  const nowI = nearestTimeIndex(ds.times), sel = state.tIndex, v = peaks[sel];
  const lead = (i) => Math.round((ds.times[i] * 1000 - ds.runInit) / 3600000);
  const label = v === v ? `${Math.round(v)} m/s` : 'no data';
  const lx = Math.min(W - 48, Math.max(0, x(sel) + 6));
  svg.innerHTML = `<line x1="${x(nowI)}" x2="${x(nowI)}" y1="0" y2="${H - 16}" stroke="var(--h-faint)" stroke-dasharray="2 3"/>
    <path d="${line}" fill="none" stroke="var(--h-dim)" stroke-width="1.25"/>
    ${v === v ? `<circle cx="${x(sel)}" cy="${y(v)}" r="3" fill="var(--h-ink)"/>` : ''}
    <text x="${lx}" y="11" fill="var(--h-ink)">${label}</text>
    <text x="2" y="${H - 2}">+${lead(0)} h</text><text x="${x(nowI)}" y="${H - 2}" text-anchor="middle">now</text><text x="${W - 2}" y="${H - 2}" text-anchor="end">+${lead(n - 1)} h</text>`;
  svg.setAttribute('aria-label', `The fastest wind anywhere, hour by hour: ${label} at the hour shown`);
}

// ------------------------------------------------------------------ the caption line (§9.2)
let caption;
function renderCaption() {
  if (!caption) return;
  const phone = isPhone(), ds = state.ds, f = state.field, band = state.view.band;
  if (!ds) {
    const waited = Date.now() - state.started > 8000;
    caption.set(state.liveError ? (phone ? 'No model winds: the file did not load' : 'No model winds: the job’s file could not be read.')
      : waited ? (phone ? 'Waiting for the model winds' : 'Still waiting for the model winds from this site’s data branch.')
        : 'Reading the model winds…');
    return;
  }
  const p = state.peak;
  if (!p) { caption.set(phone ? 'No data for this layer and hour' : 'No data for this layer and hour: the grid has gaps here.'); return; }
  if (band === 'region' && state.proj === 'globe') {
    caption.set(phone ? 'Threads: parcels of air. Dots: model grid' : 'Each thread is one parcel of air; each dot, a point of the model’s grid.');
    return;
  }
  if (state.mode === 'shear') {
    const lo = KM[state.lower], up = KM[state.upper];
    const at = band === 'hemisphere' ? peakOf(f, state.view.centre, 50 * Math.PI / 180) || p : p;
    caption.set(phone ? `Shear ${lo}–${up} km: up to ${Math.round(at.speed)} m/s`
      : `Shear from ${lo} to ${up} km: largest now ${Math.round(at.speed)} m/s over ${regionOf(at.lon, at.lat)}.`);
    return;
  }
  if (band === 'hemisphere' && state.proj === 'globe') {
    const at = peakOf(f, state.view.centre, 50 * Math.PI / 180) || p, r = regionOf(state.view.centre[0], state.view.centre[1]);
    if (!state.stale.stale && at.speed >= JET_CORE_MS && onCore(coreMask(f), at.lon, at.lat)) {
      const jet = jetName(at.lat), where = regionOf(at.lon, at.lat);
      caption.set(phone ? `${bare(jet)}, ${bare(where)}: ${Math.round(at.speed)} m/s`
        : `The ${jet} over ${where}: ${Math.round(at.speed)} m/s, about ${kmh(at.speed)} km/h, at ${ALT(state.level)}.`);
      return;
    }
    caption.set(phone ? `${bare(r)}: up to ${Math.round(at.speed)} m/s (${kmh(at.speed)} km/h)`
      : `Over ${r}: up to ${Math.round(at.speed)} m/s, about ${kmh(at.speed)} km/h, at ${ALT(state.level)}.`);
    return;
  }
  const r = regionOf(p.lon, p.lat);
  caption.set(phone ? `${KM[state.level]} km up. Fastest: ${Math.round(p.speed)} m/s, ${bare(r)}`
    : `${state.level === 250 ? 'The jet streams' : 'Wind'} at ${ALT(state.level)}. Fastest now: ${Math.round(p.speed)} m/s over ${r}.`);
}

function renderBanner() {
  const el = $('banner');
  const show = Boolean(state.liveError);
  el.hidden = !show;
  if (show) el.textContent = state.ds
    ? `The job’s file could not be read since ${utc(state.errorSince / 1000, true)} UTC (${state.liveError}). Showing what was last read.`
    : `The job’s file could not be read (${state.liveError}). Nothing to draw yet; trying again every 15 min.`;
}

// ------------------------------------------------------------------ the point: rollover and inspector
// Beaufort force for a speed in m/s (upper bounds of forces 0–11; 12 is 32.7 m/s and above).
const BEAUFORT = [0.5, 1.5, 3.3, 5.5, 7.9, 10.7, 13.8, 17.1, 20.7, 24.4, 28.4, 32.6];
const beaufort = (ms) => BEAUFORT.filter((x) => ms > x).length;

/** What the field says at a point: { ok, speed, dir, beaufort, core, why, lower, upper }. */
function readAt(ll) {
  const [lon, lat] = ll, uv = [0, 0];
  if (!state.ds) return { ok: false, why: 'no data loaded' };
  if (!sampleField(state.field, lon, lat, uv)) return { ok: false, why: Math.abs(lat) >= LAT_LIMIT ? `not requested poleward of ${LAT_LIMIT}°` : 'no data here' };
  const speed = Math.hypot(uv[0], uv[1]);
  if (state.mode === 'shear') {
    const out = { ok: true, speed, dir: Math.round(toDirection(uv[0], uv[1])) % 360 };
    for (const k of ['lower', 'upper']) { const v = [0, 0]; if (sampleField(fieldAt(state[k]), lon, lat, v)) out[k] = v; }
    return out;
  }
  return { ok: true, speed, dir: speed < 1 ? null : Math.round(fromDirection(uv[0], uv[1])) % 360, beaufort: beaufort(speed),
    core: speed >= JET_CORE_MS && onCore(coreMask(state.field), lon, lat) };
}

function ramp(speed, max) {
  const x = Math.min(1, speed / max) * 160;
  return `<svg width="10rem" height="18" viewBox="0 0 160 18" aria-hidden="true" style="display:block;overflow:visible">
    <defs><linearGradient id="rg"><stop offset="0" stop-color="var(--w-trail)" stop-opacity="0.12"/><stop offset="1" stop-color="var(--w-trail)"/></linearGradient></defs>
    <rect x="0" y="2" width="160" height="6" fill="url(#rg)"/><line x1="${x}" x2="${x}" y1="0" y2="10" stroke="var(--h-ink)" stroke-width="2"/>
    <text x="0" y="18" font-size="11" fill="var(--h-dim)">0</text><text x="160" y="18" font-size="11" fill="var(--h-dim)" text-anchor="end">${max}+ m/s</text></svg>`;
}

function pointContent(ll) {
  const r = readAt(ll), shear = state.mode === 'shear';
  const title = shear ? `Shear, ${KM[state.lower]} to ${KM[state.upper]} km` : `Wind at ${ALT(state.level)}`;
  const where = `${fmtLat(ll[1])} ${fmtLon(ll[0])}${stage?.sun ? (stage.isNight(ll[0], ll[1]) ? ' · at night' : ' · in daylight') : ''}`;
  const fr = state.heard?.stale ? state.heard.words : null;
  if (!r.ok) return { title, hero: '<span class="u">no data</span>', rows: [['Where', where]], note: `No data: ${r.why}. The hatching marks where the model is not asked or did not answer.`, fresh: fr };
  const rows = [];
  if (shear) {
    rows.push(['Toward', `${r.dir}° ${compass(r.dir)}`]);
    for (const k of ['lower', 'upper']) if (r[k]) rows.push([`At ${KM[state[k]]} km`, vu(Math.round(Math.hypot(...r[k])), 'm/s')]);
  } else if (r.dir == null) rows.push(['From', 'calm']);
  else rows.push(['From', `${r.dir}° ${compass(r.dir)}`], ['Beaufort', `${r.beaufort}${r.beaufort === 12 ? ' (the scale stops at 32.7 m/s)' : ''}`]);
  rows.push(['Where', where], ['Scale', ramp(r.speed, state.field.rampMax)]);
  const note = shear
    ? 'Shear is the difference between the wind above and the wind below; the threads follow it.'
    : r.core ? 'A jet core: over 50 m/s along 2,000 km or more. Its axis is drawn in the accent.'
      : 'Each thread is one parcel of air over its last 3 s; longer and brighter is faster.';
  return { title, hero: `${vu(Math.round(r.speed), 'm/s')}${shear ? '' : ` <span class="u">≈ ${kmh(r.speed)} km/h</span>`}`, rows: rows.slice(0, 4), note, fresh: fr };
}

let rollover;
const keyOf = (ll) => `${Math.round(ll[0])}|${Math.round(ll[1])}`;
function onHover(ll, x, y, type) {
  if (!ll) { state.hoverKey = null; stage?.setMarks({ hover: null }); rollover?.hide(); return; }
  stage?.setMarks({ hover: ll });
  state.hoverKey = keyOf(ll); state.hoverLL = ll;
  rollover.show({ x, y, r: 6, touch: type === 'touch' }, pointContent(ll), `${state.hoverKey}|${state.mode}|${state.level}|${state.tIndex}`);
}
function onHold(ll, x, y, type) {
  if (!ll) { release(); return; }
  if (type === 'touch' && state.hoverKey !== keyOf(ll)) { onHover(ll, x, y, 'touch'); return; } // first tap learns, second holds
  rollover.hide(true);
  hold(ll);
}
function hold(ll) {
  state.point = ll;
  stage?.setMarks({ held: ll, hover: null });
  state.hoverKey = null;
  layout();
  renderPoint();
  const r = readAt(ll);
  announce(`Held ${fmtLat(ll[1])} ${fmtLon(ll[0])}: ${r.ok ? `${Math.round(r.speed)} metres a second${r.dir != null ? ` from ${r.dir} degrees` : ''}` : 'no data'}.`);
  if (isPhone() && sheetStop === 'peek') setSheet('half');
}
function release() {
  if (!state.point) return;
  state.point = null;
  stage?.setMarks({ held: null });
  layout();
}

function renderPoint() {
  const watch = $('watch'), fs = $('fSpeed'), fd = $('fDir');
  const ready = customElements.get('obc-watch') && customElements.get('obc-instrument-field');
  const shear = state.mode === 'shear';
  $('pointTitle').textContent = shear ? `Shear, ${KM[state.lower]} to ${KM[state.upper]} km` : `Wind at ${ALT(state.level)}`;
  if (ready && !watch._wotw) {
    watch._wotw = true;
    // the wind symbol large enough to read its feathers, inside the ring, in ink
    Object.assign(watch, { watchCircleType: 'double', northArrow: true, crosshairEnabled: true, tickmarksInside: true, vessels: [], windSymbolRadius: 72, scaleWindIcon: 1.5, windColor: 'var(--element-active-color)' });
    fs.fractionDigits = 0; fs.maxDigits = 3; fd.maxDigits = 3; fd.showZeroPadding = true;
  }
  if (ready) { fs.tag = shear ? 'SHEAR' : 'SPD'; fd.tag = shear ? 'TO' : 'FROM'; }
  const show = (speed, dir, beau) => { if (!ready) return; fs.value = speed; fd.value = dir; watch.wind = beau ?? null; watch.windFromDirectionDeg = beau == null ? null : dir; };
  const aid = $('shearAid');
  aid.setAttribute('hidden', '');
  const ll = state.point;
  if (!ll) { show(undefined, undefined); $('pointWhere').textContent = ''; $('pointNote').textContent = ''; return; }
  $('pointWhere').textContent = `${fmtLat(ll[1])} ${fmtLon(ll[0])}`;
  const r = readAt(ll);
  if (!r.ok) { show(undefined, undefined); $('pointNote').textContent = `No data: ${r.why}.`; return; }
  if (shear) {
    show(r.speed, r.dir);
    $('pointNote').textContent = 'The shear is the upper wind minus the lower: the line between the two arrows.';
    drawShearAid(aid, r);
    return;
  }
  if (r.dir == null) { show(r.speed, undefined, 0); $('pointNote').textContent = 'Calm: under 1 m/s.'; return; }
  show(r.speed, r.dir, r.beaufort);
  $('pointNote').textContent = `Beaufort ${r.beaufort}${r.beaufort === 12 ? ' (the scale stops at 32.7 m/s)' : ''}${r.speed >= JET_CORE_MS ? (r.core ? ' · jet core' : ' · fast, but an isolated patch') : ''}`;
}

// Shear is the difference between two arrows: show two arrows (§9.3.3).
function drawShearAid(svg, r) {
  if (!r.lower || !r.upper) return;
  svg.removeAttribute('hidden');
  const cx = 56, cy = 56, m = Math.max(1, Math.hypot(...r.lower), Math.hypot(...r.upper)), k = 44 / m;
  const tip = (v) => [cx + v[0] * k, cy - v[1] * k];
  const [lx, ly] = tip(r.lower), [ux, uy] = tip(r.upper);
  const arrow = (x, y, color, w) => {
    const a = Math.atan2(y - cy, x - cx), h = 7;
    return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${w}"/>
      <path d="M${x} ${y} L${x - h * Math.cos(a - 0.4)} ${y - h * Math.sin(a - 0.4)} M${x} ${y} L${x - h * Math.cos(a + 0.4)} ${y - h * Math.sin(a + 0.4)}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
  };
  svg.innerHTML = `<circle cx="${cx}" cy="${cy}" r="44" fill="none" stroke="var(--h-faint)"/>
    ${arrow(lx, ly, 'var(--h-dim)', 1.25)}${arrow(ux, uy, 'var(--h-ink)', 1.5)}
    <line x1="${lx}" y1="${ly}" x2="${ux}" y2="${uy}" stroke="var(--h-ink)" stroke-dasharray="3 3"/>
    <text x="112" y="36" fill="var(--h-ink)">${KM[state.upper]} km: ${Math.round(Math.hypot(...r.upper))} m/s</text>
    <text x="112" y="54" fill="var(--h-dim)">${KM[state.lower]} km: ${Math.round(Math.hypot(...r.lower))} m/s</text>
    <text x="112" y="72" fill="var(--h-ink)">shear ${Math.round(r.speed)} m/s</text>`;
  svg.setAttribute('viewBox', '0 0 240 112');
}

// ------------------------------------------------------------------ data flow
function adoptDataset(ds) {
  const prevT = state.ds ? state.ds.times[state.tIndex] : null;
  state.ds = ds;
  let ti = prevT != null ? ds.times.indexOf(prevT) : -1;
  if (ti < 0) ti = nearestTimeIndex(ds.times);
  state.tIndex = ti;
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;
  try {
    const { job, ds } = await readWinds();
    state.job = job;
    state.liveError = null; state.errorSince = null;
    if (ds && ds.fetchedAt !== state.ds?.fetchedAt) adoptDataset(ds);
    if (!ds && !state.ds) state.liveError = job.error || 'the job has not fetched the grid yet';
  } catch (e) {
    state.liveError = e.message;
    state.errorSince ??= Date.now();
  }
  state.loading = false;
  update();
}

function stepTime(dh) {
  if (!state.ds) return;
  state.tIndex = Math.max(0, Math.min(state.ds.times.length - 1, state.tIndex + dh));
  update();
}

// ------------------------------------------------------------------ layout: index, inspector, phone sheet (§3.3, §3.4)
let indexOpen = innerWidth >= 1440, sheetStop = innerWidth < 600 ? 'half' : 'peek', sheetPx = null, sheetDrag = null;
function layout() {
  const app = $('app'), w = innerWidth, wallMode = isWall();
  app.classList.toggle('wall', wallMode);
  document.body.className = `obc-component-size-${w >= 3840 ? 'xl' : w >= 2560 ? 'large' : w >= 1920 ? 'medium' : 'regular'}`;
  app.classList.toggle('phone', w < 600);
  app.classList.toggle('index-open', indexOpen && !wallMode && w >= 600);
  app.classList.toggle('index-docked', w >= 1440);
  app.classList.toggle('inspector-docked', w >= 1024);
  app.classList.toggle('inspector-open', Boolean(state.point) && !wallMode);
  $('topbar').toggleAttribute('menubuttonactivated', w < 600 ? sheetStop !== 'peek' : indexOpen && !wallMode);
  if (stage) { stage.rootScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1; stage.setWall(wallMode); }
  if (w < 600) { captionFoot = footOf(); placeSheet(); } else { $('sheet').style.transform = ''; $('stageWrap').style.setProperty('--inset', '0px'); stage?.setInset(0); }
  $('topbar').setAttribute('pagename', w < 600 ? 'The weather above' : ''); // the whole name wraps in a phone's bar
}
const STOPS = { peek: () => 96, half: () => view.h * 0.42, full: () => view.h * 0.92 - 48 };
function setSheet(stop) { sheetStop = stop; layout(); }
function placeSheet() {
  if (sheetPx == null) sheetPx = STOPS[sheetStop]();
  $('sheet').style.transform = `translateY(${Math.round(view.h - 48 - sheetPx)}px)`;
  // the stage's open part: the globe and the caption sit above the sheet (no more than half of it covered)
  const inset = Math.max(0, Math.min(view.h * 0.5, sheetPx) - 96);
  $('stageWrap').style.setProperty('--inset', `${Math.round(inset)}px`);
  stage?.setInset(inset + captionFoot);
}
// On a phone the caption sits over the stage's foot: the globe is sized and centred above it, so the
// caption never lies over the globe. Read on a layout, never in the sheet's loop (a read there forces one).
let captionFoot = 0;
function footOf() {
  const cap = document.querySelector('.h-caption'), wrap = $('stageWrap');
  if (!cap || !wrap) return 0;
  const lead = parseFloat(getComputedStyle(cap).lineHeight) || 24;
  const fromBottom = parseFloat(getComputedStyle(cap).bottom) - (parseFloat(wrap.style.getPropertyValue('--inset')) || 0);
  return Math.round(fromBottom + lead + 8);
}
function sheetLoop(dt) {
  if (!isPhone() || sheetDrag) return;
  const target = STOPS[sheetStop]();
  if (sheetPx == null) sheetPx = target;
  if (Math.abs(target - sheetPx) < 0.5) { if (sheetPx !== target) { sheetPx = target; placeSheet(); } return; }
  sheetPx += (target - sheetPx) * (1 - 2 ** (-dt / 90));
  placeSheet();
}
function bindSheet() {
  const grip = $('grip');
  grip.addEventListener('pointerdown', (e) => { sheetDrag = { y: e.clientY, px: sheetPx ?? STOPS[sheetStop]() }; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', (e) => {
    if (!sheetDrag) return;
    sheetPx = Math.max(96, Math.min(STOPS.full(), sheetDrag.px + (sheetDrag.y - e.clientY)));
    placeSheet();
  });
  grip.addEventListener('pointerup', (e) => {
    if (!sheetDrag) return;
    const moved = Math.abs(sheetDrag.y - e.clientY);
    sheetDrag = null;
    if (moved < 6) { setSheet(sheetStop === 'peek' ? 'half' : sheetStop === 'half' ? 'full' : 'peek'); return; }
    sheetStop = Object.keys(STOPS).sort((a, b) => Math.abs(STOPS[a]() - sheetPx) - Math.abs(STOPS[b]() - sheetPx))[0];
    layout();
  });
  grip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheet(sheetStop === 'peek' ? 'half' : sheetStop === 'half' ? 'full' : 'peek'); } });
}

// ------------------------------------------------------------------ controls and keys
function setProj(v) {
  state.proj = v;
  stage?.setProjection(v);
  render();
}
function setMode(v) { state.mode = v; update(); }

function buildControls() {
  ctl.mode = toggleGroup($('segMode'), [
    { value: 'wind', label: 'Wind', title: 'The wind at one height' },
    { value: 'shear', label: 'Shear', title: 'How the wind changes between two heights' },
  ], { value: state.mode, label: 'Show', onChange: (v) => setMode(v) });
  for (const [v, label] of [['globe', 'Globe'], ['map', 'Map']]) {
    const b = document.createElement('button');
    b.dataset.v = v; b.textContent = label;
    b.addEventListener('click', () => setProj(v));
    $('projSwitch').append(b);
  }
  buildProfile();
  $('timeSlider').addEventListener('value', (e) => {
    const k = Math.round(Number(e.detail));
    if (state.ds && k !== state.tIndex && k >= 0 && k < state.ds.times.length) { state.tIndex = k; update(); }
  });
  $('nowButton').addEventListener('click', () => { if (state.ds) { state.tIndex = nearestTimeIndex(state.ds.times); update(); } });
  $('letGo').addEventListener('click', () => release());
  $('docsButton').addEventListener('click', () => docs.toggle());
  $('topbar').addEventListener('menu-button-clicked', () => {
    if (isPhone()) setSheet(sheetStop === 'peek' ? 'half' : 'peek');
    else { indexOpen = !indexOpen; layout(); }
  });
  $('topbar').addEventListener('dimming-button-clicked', () => {
    const next = PALETTES[(PALETTES.indexOf(document.documentElement.dataset.obcTheme) + 1) % PALETTES.length];
    state.palette = palette(next);
    stage?.retheme();
    render();
  });
  bindSheet();

  const held = new Set();
  window.addEventListener('keydown', (e) => {
    if (e.target?.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, onStage = document.activeElement === $('stage');
    if (k >= '1' && k <= String(LEVELS.length)) { state.level = LEVELS[Number(k) - 1]; state.mode = 'wind'; update(); }
    else if (k === ']') stepTime(1);
    else if (k === '[') stepTime(-1);
    else if (k === 's' || k === 'S') setMode(state.mode === 'shear' ? 'wind' : 'shear');
    else if (k === 'g' || k === 'G') setProj(state.proj === 'globe' ? 'map' : 'globe');
    else if (k === '+' || k === '=') stage?.zoomBy(1 / 1.25);
    else if (k === '-' || k === '_') stage?.zoomBy(1.25);
    else if (k === 'PageUp') stage?.zoomBy(1 / 3);
    else if (k === 'PageDown') stage?.zoomBy(3);
    else if (k === 'Home' || k === '0') stage?.home();
    else if (k.startsWith('Arrow') && (onStage || document.activeElement === document.body)) held.add(k);
    else if ((k === 'Enter' || k === ' ') && onStage && stage) { const ll = stage.invert(stage.tx, stage.ty); if (ll) hold(ll); }
    else if (k === 'Escape') { release(); rollover?.hide(true); }
    else return;
    stage?.stopSpin('you used the keys');
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => held.delete(e.key));
  ctl.arrows = (dt) => { // 5° a press, held = continuous
    if (!stage || !held.size) return;
    const a = 5 * dt / 120;
    if (held.has('ArrowLeft')) stage.turn(-a, 0);
    if (held.has('ArrowRight')) stage.turn(a, 0);
    if (held.has('ArrowUp')) stage.turn(0, -a);
    if (held.has('ArrowDown')) stage.turn(0, a);
  };
  $('stage').addEventListener('focus', () => { if (stage && $('stage').matches(':focus-visible')) { stage.focusCross = true; stage.setMarks({}); } });
  $('stage').addEventListener('blur', () => { if (stage) { stage.focusCross = false; stage.setMarks({}); } });
  addEventListener('resize', () => { if (innerWidth >= 1440 && !isWall()) indexOpen = true; layout(); render(); });
}
const announce = (text) => { $('live').textContent = text; };

// ------------------------------------------------------------------ the docs drawer (§9.4)
const docs = makeDrawer(() => {
  const fr = state.heard || freshness(), ds = state.ds, f = state.field, job = state.job;
  const lines = (state.registry?.sources || []).filter((l) => l.pages.includes('weather-above'));
  const sample = (svg) => `<svg class="sample" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  const ink = 'var(--h-ink)', faint = 'var(--h-faint)', live = 'var(--h-live)', off = 'var(--h-off)', dim = 'var(--h-dim)';
  const parts = [];
  if (state.ob) {
    const bad = Object.entries(state.ob.components).filter(([, r]) => !r.ok);
    parts.push(bad.length ? `OpenBridge ${OB_VERSION}: ${bad.map(([t, r]) => `${esc(t)} not loaded (${esc(r.error)})`).join('; ')}; the keys still work.` : `OpenBridge ${OB_VERSION}: every component loaded.`);
  }
  parts.push(`Coastlines: ${esc(state.coast.msg)}.`);
  if (state.stageError) parts.push(`The globe could not be drawn: ${esc(state.stageError)}.`);
  const visit = job ? `${job.ok ? 'worked' : `failed (${esc(job.error || 'unknown')})`}, ${job.attemptedAt ? `${utc(Date.parse(job.attemptedAt) / 1000)}, ${age((Date.now() - Date.parse(job.attemptedAt)) / 1000)}` : 'never'}` : state.liveError ? `the file could not be read (${esc(state.liveError)})` : 'not read yet';
  return `<h2 id="docs-what">The weather above the weather</h2>
  <p>The wind high over the planet, where the weather is steered and airliners fly: one forecast from NOAA’s GFS model at five heights, drawn as threads of moving air. Turn the globe, choose a height, and step through the hours of the forecast.</p>
  <h3 id="docs-read">How to read it</h3>
  <ul>
  <li>${sample(`<path d="M2 16 C8 6 14 18 22 8" fill="none" stroke="${ink}" stroke-width="1.25"/>`)}A thread: one parcel of air, drawn over the last 3 seconds of its path at a fixed scale of the real wind. Longer and brighter is faster; the threads fade toward the globe’s edge, where the view is foreshortened.</li>
  <li>${sample(`<path d="M2 14 C9 8 15 16 22 10" fill="none" stroke="${live}" stroke-width="1.5"/>`)}The jet axis, in the one accent: the fastest line through wind over ${JET_CORE_MS} m/s that runs unbroken for at least ${CORE_MIN_KM.toLocaleString('en')} km.</li>
  <li>${sample(`<circle cx="7" cy="8" r="0.8" fill="${dim}"/><circle cx="16" cy="13" r="0.8" fill="${dim}"/><circle cx="10" cy="18" r="0.8" fill="${dim}"/>`)}Still dots: calm, under 1 m/s.</li>
  <li>${sample(`<path d="M-2 26 L26 -2 M-2 21 L21 -2 M-2 16 L16 -2 M3 26 L26 3 M8 26 L26 8 M13 26 L26 13 M-2 11 L11 -2 M18 26 L26 18" stroke="${off}"/>`)}Hatching: no data. Poleward of ${LAT_LIMIT}° the grid is not requested; elsewhere, a point the model did not answer. Never calm air. A dashed line marks ${LAT_LIMIT}°.</li>
  <li>${sample(`<rect x="2" y="2" width="20" height="20" fill="var(--w-shade)" opacity="0.5"/>`)}In shear, the shading: the size of the shear, stronger where the wind changes most between the two heights.</li>
  <li>${sample(`<circle cx="6" cy="6" r="1" fill="${faint}"/><circle cx="18" cy="6" r="1" fill="${faint}"/><circle cx="6" cy="18" r="1" fill="${faint}"/><circle cx="18" cy="18" r="1" fill="${faint}"/>`)}Close in, faint dots: the model’s grid points, 5° apart in the jet bands and 10° elsewhere. Between them the wind is interpolated.</li>
  <li>${sample(`<circle cx="12" cy="12" r="9" fill="none" stroke="${faint}"/><path d="M12 3 A9 9 0 0 1 12 21 Z" fill="${faint}" opacity="0.5"/>`)}The shaded side of the globe: where it is night at the hour shown, fading through dusk and dawn. The rollover says which side a point is on.</li>
  <li>${sample(`<path d="M3 15 C8 6 16 6 21 15" fill="none" stroke="${ink}" stroke-dasharray="4 3"/>`)}Closer in, a dashed line round each jet core where the wind is 50 m/s, and the jet’s name at its fastest point: the subtropical jet within 35° of the equator, the polar jet beyond.</li>
  <li>When the source has not been heard for twice its cadence the threads turn dim and the jet loses its accent; the line at the bottom left says since when.</li>
  </ul>
  <h3 id="docs-sources">Sources</h3>
  <table><tr><th>Source</th><th>Gives</th><th>Asked</th><th>Last heard</th></tr>
  ${lines.map((l) => `<tr><td>${esc(l.credit.text)}</td><td>${esc(l.name)}</td><td>by the site’s job, at most every ${Math.round(l.cadence / 60)} min; the grid only when a new model run is out</td><td>${esc(fr.ageS != null ? age(fr.ageS) : 'not heard yet')}</td></tr>`).join('') || `<tr><td>Weather data by Open-Meteo.com (CC BY 4.0)</td><td>NOAA GFS on pressure levels</td><td>by the site’s job</td><td>${esc(fr.words)}</td></tr>`}
  <tr><td>Natural Earth via world-atlas</td><td>coastlines at 1:110m, 1:50m and 1:10m</td><td>kept on this site; each read only when the view first needs it</td><td>—</td></tr></table>
  <h3 id="docs-method">Method and limits</h3>
  <p><b>This page asks Open-Meteo nothing.</b> A scheduled job asks it at most once an hour which GFS run it serves, and only when a new run is out (about every 6 hours) fetches the grid, once for every visitor, onto this site’s data branch. Open-Meteo’s free limits are 600, 5,000 and 10,000 calls a minute, hour and day. The job’s last visit: ${visit}.</p>
  <p><b>The run.</b> ${ds?.runInit ? `GFS ${utc(ds.runInit / 1000)}, fetched ${utc(ds.fetchedAt / 1000)}, hourly from ${utc(ds.times[0])} to ${utc(ds.times[ds.times.length - 1])}.` : 'Not read yet.'}</p>
  <p><b>The grid.</b> ${GRID.nCells} points in ${GRID.rows.length} rows from ${-GRID.latMin}° S to ${GRID.latMax}° N: rows 5° apart with about 550 km between points in the jet bands (20–65° N and S), 10° elsewhere. Between points the wind is interpolated, u and v, bilinearly.${ds ? ` ${(f.coverage * 100).toFixed(1)}% of the 80° S–80° N belt has data for this layer and hour.` : ''}</p>
  <p><b>Heights.</b> Each level is a pressure; its height is the standard atmosphere’s and varies by a few hundred metres with the weather. The bars beside each height are the mean wind over the whole sphere at the hour shown.</p>
  <p><b>The threads.</b> Each parcel keeps where it has been and is drawn again every frame through the camera, so the threads turn with the globe. While the globe moves, fewer and shorter threads are drawn.</p>
  <p><b>The page’s parts.</b> ${parts.join(' ')}</p>
  <h3 id="docs-keys">Keys and gestures</h3>
  <ul><li>Point to read the wind, click (or tap twice) to hold a point, drag to turn, scroll or pinch to zoom toward the pointer, double-click to zoom in a step (Shift: out).</li>
  <li><kbd>1</kbd>–<kbd>5</kbd> choose a height, <kbd>[</kbd> and <kbd>]</kbd> step the hour, <kbd>S</kbd> wind or shear, <kbd>G</kbd> globe or map.</li>
  <li>On the globe: arrows turn, <kbd>+</kbd> and <kbd>${MINUS}</kbd> zoom, <kbd>PageUp</kbd> and <kbd>PageDown</kbd> by three, <kbd>Enter</kbd> holds the centre, <kbd>Esc</kbd> lets go, <kbd>Home</kbd> or <kbd>0</kbd> goes home.</li>
  <li><kbd>c</kbd> puts the caption away; <kbd>?</kbd> opens this. Add <kbd>?wall=1</kbd> to the address for the wall, which tours the fastest jets by itself until touched.</li></ul>
  <h3 id="docs-credits">Credits</h3>
  <p class="dim">${$('credits').innerHTML} Places are named from a short list of large cities written for this page.</p>
  <h3 id="docs-pages">The other pages</h3>
  <ul><li><a href="../solar-system/">The solar system, from the planet out to Voyager 1</a></li><li><a href="../dsn/">The Deep Space Network, every dish, now</a></li><li><a href="../internet-weather/">The internet weather</a></li></ul>`;
}, { onToggle: (open) => $('docsButton').setAttribute('aria-expanded', String(open)) });

// ------------------------------------------------------------------ start
async function boot() {
  state.palette = palette();
  buildControls();
  layout();
  caption = makeCaption($('stageWrap'));
  rollover = makeRollover($('stageWrap'));
  rollover.el.addEventListener('click', () => { const ll = state.hoverLL; if (ll) { rollover.hide(true); hold(ll); } }); // tapping the rollover holds its point
  render();
  fetch('../sources.json').then((r) => r.json()).then((j) => { state.registry = j; update(); }).catch(() => {});
  loadOpenBridge().then((ob) => { state.ob = ob; render(); })
    .catch((e) => { state.ob = { components: {}, tokens: [], error: e.message }; render(); });
  try {
    const { Stage } = await import('./render.js');
    let lastView = '';
    stage = new Stage($('stage'), {
      onHover, onHold,
      onView: (v) => {
        state.view = v;
        const key = `${v.band}|${Math.round(v.centre[0] / 10)}|${Math.round(v.centre[1] / 10)}`;
        if (key !== lastView) { lastView = key; renderCaption(); }
      },
      onStatus: (part, st, msg) => { if (part === 'coastlines') state.coast = { state: st, msg }; },
      onLimit: (which) => caption?.set(which === 'near' ? 'This is as close as the model’s 5° grid can show.' : 'The whole globe: it cannot be drawn smaller.'),
    });
    stage.setProjection(state.proj);
    layout();
  } catch (e) {
    state.stageError = e.message;
  }
  update();
  refresh();
  let last = performance.now();
  const tick = (t) => { const dt = Math.min(100, t - last); last = t; ctl.arrows?.(dt); sheetLoop(dt); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const clock = () => { $('clock').textContent = `${utc(Date.now() / 1000, true)} UTC`; };
  clock();
  // keep the freshness honest while the page is open; read the job's file again for a new run
  setInterval(() => { clock(); const was = state.heard?.stale; state.heard = freshness(); if (state.heard.stale !== was) update(); else { $('fresh').textContent = state.heard.words; renderCaption(); } }, 30 * 1000);
  setTimeout(() => renderCaption(), 8500);
  setInterval(refresh, READ_EVERY_MS);
}

boot();

// for the console, and the tests
window.wotw = { state, get stage() { return stage; } };
