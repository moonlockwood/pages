// app.js — wires data, field, renderer and OpenBridge UI together.
import {
  LEVELS, GRID, VARIANTS, BUDGET, LIMITS, LAT_LIMIT, Budget, planBatches, requestWeight,
  loadCached, saveCache, loadDataset, fetchModelRun, nearestTimeIndex, staleness, fetchReason, isComplete,
} from './data.js';
import { buildField, makeField, sampleField, fromDirection, toDirection, coreMask, onCore, JET_CORE_MS, CORE_MIN_KM } from './field.js';
import { loadOpenBridge, toggleGroup, button, setTopBar, PALETTES, OB_VERSION } from './ui.js';

const ALT = { 850: '≈1.5 km', 700: '≈3 km', 500: '≈5.5 km', 250: '≈10.5 km', 100: '≈16 km' };
const ABOUT_LEVEL = {
  850: 'low-level winds, above most of the friction of the ground',
  700: 'lower troposphere, where weather systems are steered',
  500: 'mid troposphere, the classic steering level',
  250: 'near the tropopause, where the jet streams run',
  100: 'lower stratosphere, above almost all weather',
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MIN_REFETCH_MS = 30 * 60 * 1000;
const MIN_AUTO_RETRY_MS = 10 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  mode: 'wind', level: 250, lower: 850, upper: 250, proj: 'globe',
  tIndex: 0, ds: null, run: null, runTried: false,
  loading: false, liveError: null, notes: [], batches: null, lastAttempt: 0,
  ob: null, coast: { state: 'loading', msg: 'loading' }, stageError: null,
  field: null, stale: { stale: false, reasons: [], newerRun: false },
  aboutOpen: false, spinNote: '', palette: 'night', point: null,
};
let stage = null;
const budget = new Budget();
const ctl = {};

function fmtUTC(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
function fmtRel(ms) {
  const h = Math.round((ms - Date.now()) / 3600000);
  return h === 0 ? 'now' : h > 0 ? `in ${h} h` : `${-h} h ago`;
}
function fmtAgo(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  return `${(m / 60).toFixed(1)} h ago`;
}
const fmtLat = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'}`;
const fmtLatShort = (v) => `${Math.abs(v)}°${v >= 0 ? 'N' : 'S'}`;

function emptyField() {
  const n = GRID.nCells;
  return makeField(GRID, new Float32Array(n).fill(NaN), new Float32Array(n).fill(NaN), new Uint8Array(n), state);
}

function fieldTitle() {
  return state.mode === 'shear'
    ? `Vertical wind shear ${state.lower} → ${state.upper} hPa`
    : `Wind at ${state.level} hPa (${ALT[state.level]})`;
}

// --------------------------------------------------------------- update cycle
function update(soft = false) {
  const ds = state.ds;
  state.stale = staleness(ds, state.run);
  state.field = ds ? buildField(ds, state.tIndex, state) : emptyField();
  if (stage) stage.setField(state.field, { stale: state.stale.stale, soft });
  renderPanels();
}

function syncControls() {
  ctl.mode?.set(state.mode);
  ctl.proj?.set(state.proj);
  ctl.level?.set(state.level);
  ctl.lower?.set(state.lower);
  ctl.upper?.set(state.upper);
  $('secLevel').hidden = state.mode !== 'wind';
  $('secShear').hidden = state.mode !== 'shear';
  const sl = $('timeSlider');
  sl.setAttribute('max', String(Math.max(1, (state.ds?.times.length || 2) - 1)));
  sl.setAttribute('value', String(state.tIndex));
  $('levelNote').textContent = `${state.level} hPa · ${ALT[state.level]} · ${ABOUT_LEVEL[state.level]}`;
  $('shearNote').textContent = `How much the wind changes between ${state.lower} hPa (${ALT[state.lower]}) and ${state.upper} hPa (${ALT[state.upper]}): the vector difference, upper minus lower. Shading = its size.`;
  ctl.about?.setAttribute('aria-expanded', String(state.aboutOpen));
  $('about').hidden = !state.aboutOpen;
  $('point').hidden = state.aboutOpen;
  $('legendCard').hidden = state.aboutOpen; // About uses the whole right side
}

function batchSummary() {
  const batches = state.loading && state.batches ? state.batches : state.ds?.batches || state.batches || [];
  return batches;
}

function renderPanels() {
  syncControls();
  const ds = state.ds, f = state.field;
  const title = fieldTitle();
  setTopBar($('topbar'), { appTitle: 'The weather above the weather', pageName: title });
  document.title = `${title} — the weather above the weather`;

  // Valid time, model run, source: always visible
  if (ds) {
    const t = ds.times[state.tIndex] * 1000;
    $('timeLabel').textContent = `${fmtUTC(t)} · ${fmtRel(t)}`;
    $('kvValid').textContent = `${fmtUTC(t)} (${fmtRel(t)}; hour ${state.tIndex + 1} of ${ds.times.length})`;
  } else {
    $('timeLabel').textContent = state.loading ? 'fetching…' : 'no data yet';
    $('kvValid').textContent = 'no data yet';
  }
  const init = ds?.runInit ?? (ds?.model === 'gfs_global' ? state.run?.init : null);
  if (init) {
    const lead = ds ? Math.round((ds.times[state.tIndex] * 1000 - init) / 3600000) : null;
    const d = new Date(init);
    $('kvRun').textContent = `GFS ${pad(d.getUTCHours())}Z ${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${lead !== null ? ` · forecast +${lead} h` : ''}${state.stale.newerRun ? ' · newer run out' : ''}`;
  } else if (ds && ds.model !== 'gfs_global') {
    $('kvRun').textContent = 'not reported for the best_match blend';
  } else {
    $('kvRun').textContent = state.runTried ? 'not available (metadata request failed)' : '—';
  }
  $('kvSource').innerHTML = `${ds ? esc(ds.model === 'gfs_global' ? 'NOAA GFS' : 'best_match blend') : 'NOAA GFS'} via <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0)${ds ? ` · fetched ${fmtAgo(ds.fetchedAt)}${ds.source === 'cache' ? ' (cached)' : ''}` : ''}`;

  // grid status line: which stage of the paced load are we at?
  const batches = batchSummary();
  const open = batches.filter((b) => ['pending', 'scheduled', 'loading', 'waiting'].includes(b.status));
  const failed = batches.filter((b) => b.status === 'error' || b.status === 'empty');
  let gridNote;
  if (!ds) gridNote = state.loading ? 'Loading both jet bands at 10° first, to measure which jet is stronger.' : '';
  else if (open.length) {
    const next = open[0];
    const eta = next.eta ? next.eta - Date.now() : 0;
    gridNote = `Loading in stages to stay inside Open-Meteo’s limits. Next: ${next.label.replace(/ \(\d\/\d\)$/, '')}${eta > 1000 ? ` in ~${Math.ceil(eta / 1000)} s` : '…'}`;
  } else if (f?.refined) gridNote = 'Grid: 5° in the jet bands (20–65° N and S), 10° elsewhere.';
  else if (failed.length) gridNote = 'Grid: incomplete; some requests failed (see About this data).';
  else gridNote = 'Grid: 5° jet bands not fully loaded.';
  $('gridNote').textContent = gridNote;

  if (state.aboutOpen) renderAbout(batches);
  $('spinNote').textContent = state.spinNote;
  renderPoint();
  renderLegend();
  renderBanner();
}

function renderAbout(batches) {
  const ds = state.ds, f = state.field;
  $('kvFetched').textContent = ds
    ? `${fmtUTC(ds.fetchedAt)} (${fmtAgo(ds.fetchedAt)}) · ${ds.source === 'cache' ? 'from this browser’s cache' : 'live'}${state.loading ? ' · loading…' : ''}`
    : state.loading ? 'fetching…' : '—';
  $('kvGrid').textContent = `${GRID.nCells} points in ${GRID.rows.length} rows, ${GRID.latMin}°…${GRID.latMax}° lat. 5° rows with ≈550 km east–west spacing in 20–65° N/S; 10° rows elsewhere. Loaded in stages: both 25–60° jet bands at 10°, then the stronger one (measured from that first request) at 5°, the rest of the globe, and the other band. Bilinear in u/v.`;
  $('kvCoverage').textContent = ds
    ? `${(f.coverage * 100).toFixed(1)}% of the 80°S–80°N belt has data for this layer and hour. Poleward of 80° is not requested.`
    : '0% — nothing loaded';
  const u = budget.usage();
  $('kvBudget').textContent = `This browser, last minute / hour / day: ${Math.round(u.minute)} / ${Math.round(u.hour)} / ${Math.round(u.day)} calls. Page budget ${BUDGET.minute} / ${BUDGET.hour.toLocaleString('en')} / ${BUDGET.day.toLocaleString('en')}; Open-Meteo free limits ${LIMITS.minute} / ${LIMITS.hour.toLocaleString('en')} / ${LIMITS.day.toLocaleString('en')}. A full load is ≈${GRID.nCells} calls (1 per location at 10 variables).`;

  const icon = { ok: '●', loading: '◌', waiting: '◌', scheduled: '◷', pending: '○', error: '✕', empty: '◐' };
  const word = { ok: 'ok', loading: 'loading', waiting: 'waiting', scheduled: 'scheduled', pending: 'queued', error: 'failed', empty: 'empty' };
  const plan = planBatches();
  const rows = batches.length ? batches : plan.map((b, k) => ({ index: k, key: b.key, label: b.label, n: b.points.length, status: 'pending', message: '' }));
  let html = rows.map((b) => {
    const eta = b.eta && b.eta > Date.now() ? ` in ~${Math.ceil((b.eta - Date.now()) / 1000)} s` : '';
    return `<li class="st-${b.status}"><span class="ic">${icon[b.status] || '?'}</span>${esc(b.label)}: ${b.n} points — ${word[b.status] || b.status}${eta}${b.message ? ` <em>(${esc(b.message)})</em>` : ''}</li>`;
  }).join('');
  const notes = [...new Set([...(ds?.notes || []), ...state.notes])];
  html += notes.map((n) => `<li class="st-note"><span class="ic">i</span>${esc(n)}</li>`).join('');
  $('batchList').innerHTML = html;

  const sys = [];
  if (state.ob) {
    const comps = Object.entries(state.ob.components), bad = comps.filter(([, r]) => !r.ok);
    sys.push(bad.length
      ? ['error', `OpenBridge ${OB_VERSION}: ${bad.map(([tag, r]) => `&lt;${tag}&gt; not loaded <em>(${esc(r.error)})</em>`).join('; ')}. Keyboard shortcuts still work.`]
      : ['ok', `OpenBridge ${OB_VERSION}: ${comps.length} components loaded`]);
    sys.push(state.ob.tokens.length
      ? ['ok', `OpenBridge “${esc(state.palette)}” palette in use`]
      : ['error', `OpenBridge palette not loaded (stylesheet ${esc(state.ob.css || 'unknown')}): the globe uses built-in night colours`]);
  } else sys.push(['loading', 'OpenBridge components loading…']);
  sys.push([state.coast.state, `Coastlines: ${esc(state.coast.msg)}`]);
  if (state.stageError) sys.push(['error', `Renderer failed to load: ${esc(state.stageError)}`]);
  $('sysList').innerHTML = sys.map(([s, t]) => `<li class="st-${s}"><span class="ic">${icon[s] || '●'}</span>${t}</li>`).join('');
  renderRefetch();
}

function renderLegend() {
  // (legend text and swatches follow the palette through CSS tokens)
  const f = state.field;
  const max = f?.rampMax ?? 60;
  const stale = state.stale.stale;
  const shear = state.mode === 'shear';
  let html = `<div class="lg-row"><span class="lg-label">${shear ? 'Shear vector' : 'Wind'}, m/s — longer, brighter trail = faster</span>
    <div class="lg-ramp ${stale ? 'lg-ramp-stale' : 'lg-ramp-trail'}"></div>
    <div class="lg-ticks"><span>0</span><span>${max / 2}</span><span>${max}+</span></div></div>`;
  if (!shear && !stale) html += `<div class="lg-jet"><i class="sw sw-jet"></i>jet axis: the fastest line through wind over ${JET_CORE_MS} m/s along ≥${CORE_MIN_KM.toLocaleString('en')} km</div>`;
  html += `<div class="lg-keys" style="margin-bottom:8px">threads dim toward the globe's edge, where the view is foreshortened</div>`;
  if (shear) {
    html += `<div class="lg-row"><span class="lg-label">Shading: shear magnitude, m/s</span>
      <div class="lg-ramp lg-ramp-shade"></div>
      <div class="lg-ticks"><span>0</span><span>${max / 2}</span><span>${max}+</span></div></div>`;
  }
  html += `<div class="lg-keys">
    <span><i class="sw sw-missing"></i>no data: not requested (poleward of ${LAT_LIMIT}°), failed or null</span>
    <span><i class="sw sw-calm"></i>calm, under 1 m/s: still dots</span>
    <span><i class="sw sw-stale"></i>dim threads, no axis: stale data</span></div>`;
  $('legend').innerHTML = html;
}

function renderBanner() {
  const lines = [];
  let level = 'warn';
  const ds = state.ds;
  if (!ds && state.loading) lines.push('Fetching model winds from Open-Meteo… The textured globe means <b>no data yet</b>, not calm air.');
  if (!ds && !state.loading && state.liveError) { lines.push(`<b>NO DATA.</b> ${esc(state.liveError)}. The texture means no data; nothing here is calm air.`); level = 'alarm'; }
  if (state.stale.stale) { lines.push(`<b>STALE DATA</b> — ${esc(state.stale.reasons.join('; '))}. Trails are drawn grey.`); level = 'alarm'; }
  if (ds && state.liveError) lines.push(`Request problem: ${esc(state.liveError)}.`);
  if (ds && state.field && state.field.coverage < 0.999) {
    lines.push(state.loading
      ? `<b>PARTIAL DATA</b> — loading in stages: ${((1 - state.field.coverage) * 100).toFixed(0)}% of the 80°S–80°N belt is not here yet (textured).`
      : `<b>PARTIAL DATA</b> — ${((1 - state.field.coverage) * 100).toFixed(0)}% of the 80°S–80°N belt has no data for this layer (textured).`);
  }
  const el = $('banner');
  el.hidden = lines.length === 0;
  el.className = `banner ${level}`;
  el.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
}

function refetchState() {
  const ds = state.ds;
  if (state.loading) return { ok: false, why: 'loading…' };
  if (!budget.canAfford(requestWeight(GRID.nCells))) return { ok: false, why: 'this browser’s hourly/daily budget would be exceeded' };
  if (ds && ds.source === 'live' && isComplete(ds) && Date.now() - ds.fetchedAt < MIN_REFETCH_MS) return { ok: false, why: `complete and fresh; allowed ${Math.ceil((MIN_REFETCH_MS - (Date.now() - ds.fetchedAt)) / 60000)} min from now` };
  return { ok: true, why: `costs ≈${GRID.nCells} of the ${LIMITS.day.toLocaleString('en')}/day free calls, paced over ~3 min` };
}

function renderRefetch() {
  if (!ctl.refetch) return;
  const r = refetchState();
  ctl.refetch.toggleAttribute('disabled', !r.ok);
  ctl.refetch.classList.toggle('is-disabled', !r.ok);
  ctl.refetchNote.textContent = r.why;
}

// --------------------------------------------------------------- data flow
function adoptDataset(ds, soft = false) {
  const prevT = state.ds ? state.ds.times[state.tIndex] : null;
  const same = state.ds === ds || (state.ds && prevT === ds.times[state.tIndex]);
  state.ds = ds;
  let ti = prevT != null ? ds.times.indexOf(prevT) : -1;
  if (ti < 0) ti = nearestTimeIndex(ds.times);
  state.tIndex = ti;
  update(soft && same);
}

async function refresh({ resume = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  state.lastAttempt = Date.now();
  state.liveError = null;
  state.notes = [];
  renderPanels();
  const prev = state.ds;
  const prevGood = prev && isComplete(prev) && !staleness(prev, null).stale;
  const base = resume && prev && !isComplete(prev) && new Date(prev.fetchedAt).getUTCHours() === new Date().getUTCHours() && Date.now() - prev.fetchedAt < 3600000 ? prev : null;
  let result;
  try {
    result = await loadDataset({
      base, run: state.run, budget,
      onBatch: (b) => { state.batches = b; renderPanels(); },
      onProgress: (ds) => {
        // Show progress live unless we'd be replacing a complete, recent copy.
        if (!prevGood || isComplete(ds)) { adoptDataset(ds, true); saveCache(ds); }
      },
    });
  } catch (e) {
    result = { ds: null, batches: state.batches || [], notes: [], error: e };
  }
  state.loading = false;
  state.notes = result.notes || [];
  const bs = result.batches || [];
  const okCount = bs.filter((b) => b.status === 'ok').length;
  if (result.ds && okCount > 0) {
    const complete = isComplete(result.ds);
    if (!complete && prevGood) {
      state.liveError = `${bs.length - okCount} of ${bs.length} requests failed; kept the previous complete copy`;
    } else {
      if (state.ds !== result.ds) adoptDataset(result.ds);
      saveCache(result.ds);
      if (!complete) {
        const why = bs.find((b) => b.status !== 'ok')?.message;
        state.liveError = `${bs.length - okCount} of ${bs.length} requests failed${why ? ` (${why})` : ''}`;
      }
      if (!result.ds.runInit && result.ds.model === 'gfs_global') loadRun(true);
    }
  } else {
    state.liveError = bs.map((b) => b.message).find(Boolean) || result.error?.message || 'no request succeeded';
  }
  update();
}

async function loadRun(stamp = false) {
  const run = await fetchModelRun('gfs_global');
  state.runTried = true;
  if (run) state.run = run;
  if (stamp && run && state.ds && !state.ds.runInit && state.ds.model === 'gfs_global') {
    state.ds.runInit = run.init;
    saveCache(state.ds);
  }
  const st = staleness(state.ds, state.run);
  if (st.stale !== state.stale.stale || st.newerRun !== state.stale.newerRun) update(); else renderPanels();
  return run;
}

function maybeRefresh() {
  if (state.loading) return;
  const why = fetchReason(state.ds, state.run);
  if (!why) return;
  if (state.lastAttempt && Date.now() - state.lastAttempt < MIN_AUTO_RETRY_MS) return;
  if (!budget.canAfford(requestWeight(60))) return; // the page says so in About this data
  refresh({ resume: true });
}

function stepTime(dh) {
  if (!state.ds) return;
  state.tIndex = Math.max(0, Math.min(state.ds.times.length - 1, state.tIndex + dh));
  update();
}

// --------------------------------------------------------------- the instrument
// Beaufort force for a speed in m/s (upper bounds of forces 0–11; 12 is
// 32.7 m/s and above). OpenBridge's wind symbol is drawn by Beaufort force.
const BEAUFORT = [0.5, 1.5, 3.3, 5.5, 7.9, 10.7, 13.8, 17.1, 20.7, 24.4, 28.4, 32.6];
const beaufort = (ms) => BEAUFORT.filter((x) => ms > x).length;

function onHover(ll) {
  if (ll) { state.point = ll; stage?.setMark(ll); } // the last point read stays, marked, until another is read
  renderPoint();
}

/** The real wind (or shear) at the chosen point, level and hour, from the loaded grid. */
function renderPoint() {
  const watch = $('watch'), fs = $('fSpeed'), fd = $('fDir');
  const ready = customElements.get('obc-watch') && customElements.get('obc-instrument-field');
  const show = (speed, dir, beau) => {
    if (!ready) return;
    fs.value = speed; fd.value = dir;
    watch.wind = beau ?? null; watch.windFromDirectionDeg = beau == null ? null : dir;
  };
  if (ready && !watch._wotw) {
    watch._wotw = true;
    Object.assign(watch, { watchCircleType: 'double', northArrow: true, crosshairEnabled: true, tickmarksInside: true, vessels: [], windSymbolRadius: 118 / 0.8, scaleWindIcon: 0.8 });
    fs.fractionDigits = 0; fs.maxDigits = 3; fd.maxDigits = 3; fd.showZeroPadding = true;
  }
  const shear = state.mode === 'shear';
  $('pointTitle').textContent = shear ? `Shear ${state.lower} → ${state.upper} hPa at a point` : `Wind at ${state.level} hPa at a point`;
  if (ready) { fs.tag = shear ? 'SHEAR' : 'SPD'; fd.tag = shear ? 'TO' : 'FROM'; }
  const ll = state.point;
  if (!ll) { show(undefined, undefined); $('pointNote').textContent = 'Point at or touch the globe.'; return; }
  const [lon, lat] = ll;
  let txt = `${fmtLat(lat)} ${fmtLon(lon)}`;
  const uv = [0, 0];
  if (!state.ds || !sampleField(state.field, lon, lat, uv)) {
    show(undefined, undefined);
    txt += !state.ds ? ' · no data loaded' : Math.abs(lat) >= LAT_LIMIT ? ` · no data (not requested poleward of ${LAT_LIMIT}°)` : ' · no data here';
  } else if (!shear) {
    const s = Math.hypot(uv[0], uv[1]);
    if (s < 1) { show(s, undefined, 0); txt += ' · calm'; } else {
      const from = Math.round(fromDirection(uv[0], uv[1])) % 360, b = beaufort(s);
      show(s, from, b);
      txt += ` · Beaufort ${b}${b === 12 ? ' (the scale stops at 32.7 m/s)' : ''}`;
      if (s >= JET_CORE_MS) txt += onCore(coreMask(state.field), lon, lat) ? ' · jet core' : ' · fast, but an isolated patch';
    }
  } else {
    const s = Math.hypot(uv[0], uv[1]);
    show(s, Math.round(toDirection(uv[0], uv[1])) % 360);
    for (const L of [state.lower, state.upper]) {
      const fl = buildFieldCached(L);
      if (sampleField(fl, lon, lat, uv)) txt += ` · ${L} hPa: ${Math.hypot(uv[0], uv[1]).toFixed(0)} m/s`;
    }
  }
  $('pointNote').textContent = txt;
}
const levelCache = { key: '', fields: {} };
function buildFieldCached(L) {
  const key = `${state.ds?.fetchedAt}|${state.tIndex}`;
  if (levelCache.key !== key) { levelCache.key = key; levelCache.fields = {}; }
  return (levelCache.fields[L] ||= buildField(state.ds, state.tIndex, { mode: 'wind', level: L }));
}

// --------------------------------------------------------------- controls
function setShear(lower, upper, changed) {
  // keep upper above lower (smaller pressure); move the other end if needed
  if (upper >= lower) {
    const i = LEVELS.indexOf(changed === 'lower' ? lower : upper);
    if (changed === 'lower') upper = LEVELS[Math.min(LEVELS.length - 1, i + 1)];
    else lower = LEVELS[Math.max(0, i - 1)];
  }
  state.lower = lower; state.upper = upper;
  update();
}

function toggleAbout(open = !state.aboutOpen) {
  state.aboutOpen = open;
  renderPanels();
}

/** Switch the OpenBridge palette: the components follow by themselves, the globe is redrawn. */
function setPalette(p) {
  if (!PALETTES.includes(p)) return;
  state.palette = p;
  document.documentElement.dataset.obcTheme = p;
  $('brilliance').setAttribute('palette', p);
  stage?.retheme();
  renderPanels();
}

function buildControls() {
  const opts = (levels) => levels.map((L) => ({ value: L, label: `${L}`, title: `${L} hPa, ${ALT[L]}` }));
  ctl.mode = toggleGroup($('segMode'), [
    { value: 'wind', label: 'Wind', title: 'Wind at one pressure level' },
    { value: 'shear', label: 'Shear', title: 'Vertical wind shear between two levels' },
  ], { value: state.mode, label: 'Show', onChange: (v) => { state.mode = v; update(); } });
  ctl.level = toggleGroup($('segLevel'), opts(LEVELS), { value: state.level, label: 'Pressure level (hPa)', onChange: (v) => { state.level = Number(v); update(); } });
  ctl.lower = toggleGroup($('segLower'), opts(LEVELS.slice(0, -1)), { value: state.lower, label: 'Lower level (hPa)', onChange: (v) => setShear(Number(v), state.upper, 'lower') });
  ctl.upper = toggleGroup($('segUpper'), opts(LEVELS.slice(1)), { value: state.upper, label: 'Upper level (hPa)', onChange: (v) => setShear(state.lower, Number(v), 'upper') });

  $('timeSlider').addEventListener('value', (e) => {
    const k = Math.round(Number(e.detail));
    if (state.ds && k !== state.tIndex && k >= 0 && k < state.ds.times.length) { state.tIndex = k; update(); }
  });
  $('timeBtns').append(button('Now', { title: 'The hour nearest to now', onClick: () => { if (state.ds) { state.tIndex = nearestTimeIndex(state.ds.times); update(); } } }));

  ctl.about = button('About this data', { title: 'Requests, grid, budget and page parts', onClick: () => toggleAbout() });
  ctl.about.setAttribute('aria-controls', 'about');
  $('aboutRow').append(ctl.about);

  ctl.proj = toggleGroup($('segProj'), [
    { value: 'globe', label: 'Globe' }, { value: 'map', label: 'Map' },
  ], { value: state.proj, label: 'Projection', onChange: (v) => setProj(v) });

  ctl.refetch = button('Refetch', { title: 'Fetch a fresh copy of the grid from Open-Meteo', onClick: () => { if (refetchState().ok) refresh(); } });
  ctl.refetchNote = document.createElement('span');
  ctl.refetchNote.className = 'hint';
  $('refetchRow').append(ctl.refetch, ctl.refetchNote);

  // the top bar's menu button shows or hides the docked controls panel
  $('topbar').addEventListener('menu-button-clicked', () => {
    const open = $('app').classList.toggle('no-left') === false;
    $('topbar').toggleAttribute('menubuttonactivated', open);
  });

  // the palette: the top bar's dimming button opens OpenBridge's brilliance menu
  const bri = $('brilliance');
  bri.setAttribute('palette', state.palette);
  $('topbar').addEventListener('dimming-button-clicked', () => {
    bri.hidden = !bri.hidden;
    $('topbar').toggleAttribute('dimmingbuttonactivated', !bri.hidden);
  });
  bri.addEventListener('palette-changed', (e) => setPalette(e.detail.value));
  // the menu's brightness slider would control nothing here: palette only
  customElements.whenDefined?.('obc-brilliance-menu').then(() => { bri.showBrightness = false; });

  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.closest && e.target.closest('input,textarea,select')) return;
    const k = e.key;
    if (k >= '1' && k <= String(LEVELS.length)) { state.level = LEVELS[Number(k) - 1]; state.mode = 'wind'; update(); }
    else if (k === 'ArrowRight') stepTime(1);
    else if (k === 'ArrowLeft') stepTime(-1);
    else if (k === 's' || k === 'S') { state.mode = state.mode === 'shear' ? 'wind' : 'shear'; update(); }
    else if (k === 'g' || k === 'G') setProj(state.proj === 'globe' ? 'map' : 'globe');
    else if (k === 'a' || k === 'A') toggleAbout();
    else if (k === 'Escape' && state.aboutOpen) toggleAbout(false);
  });
}

function setProj(v) {
  state.proj = v;
  stage?.setProjection(v);
  renderPanels();
}

// --------------------------------------------------------------- boot
async function boot() {
  buildControls();
  renderPanels();

  loadOpenBridge().then((ob) => { state.ob = ob; renderPanels(); })
    .catch((e) => { state.ob = { components: {}, tokens: [], error: e.message }; renderPanels(); });

  try {
    const { Stage } = await import('./render.js');
    stage = new Stage($('stage'), {
      onHover,
      onStatus: (part, st, msg) => { if (part === 'coastlines') { state.coast = { state: st, msg }; renderPanels(); } },
      onInteract: (by) => { state.spinNote = `Turning stopped: ${by}.`; renderPanels(); },
    });
    if (!stage.spin) state.spinNote = `Not turning: ${stage.spinStoppedBy}.`;
    else state.spinNote = 'Rests, then turns a little, until you drag it.';
    stage.setProjection(state.proj);
  } catch (e) {
    state.stageError = e.message;
    state.coast = { state: 'error', msg: 'not drawn (renderer failed)' };
  }

  const cached = loadCached();
  if (cached) adoptDataset(cached); else update();

  if (!cached) {
    // Nothing to show yet: start fetching at once, learn the model run alongside.
    const runP = loadRun();
    refresh();
    runP.then((run) => {
      if (run && state.ds && !state.ds.runInit && state.ds.model === 'gfs_global') { state.ds.runInit = run.init; saveCache(state.ds); renderPanels(); }
    });
  } else {
    await Promise.race([loadRun(), new Promise((r) => setTimeout(r, 6000))]);
    maybeRefresh();
  }

  // Keep staleness honest while the page is open; check for new model runs.
  let ticks = 0;
  setInterval(() => {
    ticks++;
    const st = staleness(state.ds, state.run);
    if (st.stale !== state.stale.stale) update(); else renderPanels();
    if (ticks % 15 === 0) loadRun().then(() => maybeRefresh());
    else maybeRefresh();
  }, 60 * 1000);
  // a lighter tick for countdowns while requests are scheduled
  setInterval(() => { if (state.loading) renderPanels(); }, 5000);
}

boot();

// for debugging in the console
window.wotw = { state, VARIANTS, budget, setPalette };
