// main.js: the Deep Space Network now. The three complexes, every dish turned
// to the pointing DSN Now reports, and the spacecraft each one is talking to.
//
// The page asks no source itself. It reads the solar system's job files: DSN
// Now's live state (asked every 8 minutes), its sites and names (daily), and
// JPL Horizons' positions (hourly).

import * as sky from '../solar-system/sky.js';
import { SITES, CRAFT, NO_PHOTO } from './pictures.js';

// The solar system job's files. On the bench, the samples beside the job; once
// published, the data branch: https://raw.githubusercontent.com/moonlockwood/pages/data/solar-system/
const DATA_URL = new URL('../solar-system/job/samples/', import.meta.url).href;
const OB = 'https://cdn.jsdelivr.net/npm/@oicl/openbridge-webcomponents@1.0.1/dist/';
const FRESH = { dsn: 30 * 60, positions: 2 * 3600, sites: 2 * 86400 };
const ORDER = ['gdscc', 'mdscc', 'cdscc'];
const ZONE = { gdscc: 'America/Los_Angeles', mdscc: 'Europe/Madrid', cdscc: 'Australia/Sydney' };
const DEG = Math.PI / 180;
const PULSE_SPEED = 60; // px/s along a line, the same for every link

const $ = (id) => document.getElementById(id);
const state = { data: {}, failed: {}, sel: null, craft: null };

// ------------------------------------------------------------------ data
async function load(name) {
  try {
    const response = await fetch(new URL(`${name}.json`, DATA_URL), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data[name] = await response.json();
    delete state.failed[name];
  } catch (error) {
    state.failed[name] = error.message;
  }
}
const loadAll = () => Promise.all(['sites', 'dsn', 'positions'].map(load));

/** The three complexes, each with every dish the sites table or the live state names. */
function complexes() {
  const sites = state.data.sites?.sites || [];
  const live = state.data.dsn;
  return ORDER.map((name) => {
    const site = sites.find((s) => s.name === name);
    const station = live?.stations?.find((s) => s.name === name);
    const config = site?.dishes || {};
    const listed = (live?.dishes || []).filter((d) => d.station === name);
    const names = [...new Set([...Object.keys(config), ...listed.map((d) => d.name)])];
    const dishes = names.map((n) => dishModel(n, config[n], listed.find((d) => d.name === n), !!live, name))
      .sort((a, b) => (b.size || 0) - (a.size || 0) || a.number - b.number);
    return { name, friendlyName: site?.friendlyName || station?.friendlyName || name, lat: site?.lat, lon: site?.lon, dishes };
  });
}

function dishModel(name, type, live, haveLive, station) {
  const size = type ? (type.startsWith('70') ? 70 : 34) : null;
  const dish = { name, station, number: Number(name.replace(/\D/g, '')), type, size, live, targets: [] };
  if (!haveLive) dish.status = 'absent';
  else if (!live) dish.status = 'unlisted';
  else {
    dish.targets = live.targets.map((t) => ({
      ...t,
      signals: live.signals.filter((s) => s.id === t.id),
      active: live.signals.filter((s) => s.id === t.id && s.active),
    }));
    dish.status = dish.targets.some((t) => t.active.length) ? 'talking' : dish.targets.length ? 'assigned' : 'idle';
  }
  return dish;
}

const STATUS = {
  talking: 'talking',
  assigned: 'assigned, no signal flowing',
  idle: 'idle',
  unlisted: 'idle: not in DSN Now’s live state, pointing not reported',
  absent: 'state absent',
};

function craftName(code, id) {
  const fromDsn = state.data.sites?.spacecraft?.[String(code).toLowerCase()];
  return fromDsn || cleanHorizons(id) || code;
}
const shortName = (t) => {
  const fromDsn = state.data.sites?.spacecraft?.[String(t.name).toLowerCase()];
  const fromHorizons = cleanHorizons(t.id);
  return [fromDsn, fromHorizons].find((n) => n && n.length <= 16) || t.name;
};
const cleanHorizons = (id) => state.data.positions?.bodies?.[String(id)]?.name?.replace(/\s*\([^)]*\)/g, '').replace(/^MPO-/, '').trim();

/** How far the dish's reported pointing is from where Horizons puts the craft, at the DSN file's own time. */
function pointingCheck(dish, target, site) {
  const positions = state.data.positions?.bodies;
  if (!positions) return { why: 'Horizons’ positions are absent' };
  const body = positions[String(target.id)];
  if (!body) return { why: 'Horizons has no table for this craft' };
  if (!site?.lat && site?.lat !== 0) return { why: 'the complex’s place is absent' };
  if (dish.live.el >= 90) return { why: 'the dish is pointing straight up' };
  const then = state.data.dsn.time / 1000;
  const earth = sky.positionAt(positions['399']?.states, then);
  const craft = sky.positionAt(body.states, then);
  if (!earth || !craft) return { why: 'Horizons’ table does not reach the DSN file’s time' };
  const M = sky.earthMatrix(then);
  const here = sky.add(earth, sky.apply(M, sky.geodetic(site.lat, site.lon)));
  const want = sky.sub(craft, here);
  const dir = sky.apply(M, sky.pointing(site.lat, site.lon, dish.live.az, dish.live.el));
  const cos = (dir[0] * want[0] + dir[1] * want[1] + dir[2] * want[2]) / sky.length(want);
  return { deg: Math.acos(Math.min(1, cos)) / DEG };
}

// ------------------------------------------------------------------ the Sun at a complex
/** The Sun's elevation in degrees at (lat, lon) at unix time t (the Astronomical Almanac's low-precision formula, about 0.01°). */
function sunElevation(lat, lon, t) {
  const n = t / 86400 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) * DEG;
  const g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const h = sky.gmst(t) + lon * DEG - ra;
  return Math.asin(Math.sin(lat * DEG) * Math.sin(dec) + Math.cos(lat * DEG) * Math.cos(dec) * Math.cos(h)) / DEG;
}
function daylight(lat, lon, t) {
  if (lat == null) return 'the complex’s place is absent, so day or night is not known';
  const e = sunElevation(lat, lon, t);
  const word = e > -0.833 ? 'Day' : e > -6 ? 'Twilight' : 'Night';
  return `<b>${word}</b> · the Sun ${Math.abs(e).toFixed(0)}° ${e >= 0 ? 'up' : 'down'}`;
}
function localTime(zone, t) {
  const d = new Date(t * 1000);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const offset = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || '';
  return { time, date, offset: offset.replace('GMT', 'UTC').replace('-', '−') };
}

// ------------------------------------------------------------------ a dish, in three dimensions, seen from the south
// x is east, y is up, z is north, in metres. The camera looks north and 12° down, orthographically.
const CAM = 12 * DEG;
const TO_CAMERA = [0, Math.sin(CAM), -Math.cos(CAM)];
const LIGHT = norm([-0.45, 0.75, -0.5]);
function norm(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const axpy = (p, a, s) => [p[0] + a[0] * s, p[1] + a[1] * s, p[2] + a[2] * s];
const project = (p) => [p[0], p[1] * Math.cos(CAM) + p[2] * Math.sin(CAM), -p[1] * Math.sin(CAM) + p[2] * Math.cos(CAM)];

/** The dish's surfaces and lines, in metres on screen (x right, y up), with the feed's place. */
function dishShape(D, az, el) {
  const R = D / 2, f = 0.33 * D, H = 0.56 * D;
  const a = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const e1 = [Math.cos(az), 0, -Math.sin(az)];
  const e2 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]];
  const vertex = axpy([0, H, 0], a, -0.08 * D);
  const at = (r, t) => {
    const radial = [Math.cos(t) * e1[0] + Math.sin(t) * e2[0], Math.cos(t) * e1[1] + Math.sin(t) * e2[1], Math.cos(t) * e1[2] + Math.sin(t) * e2[2]];
    return { p: axpy(axpy(vertex, a, (r * r) / (4 * f)), radial, r), n: norm(axpy(a, radial, -r / (2 * f))) };
  };
  const RINGS = 5, SEGS = 28, faces = [];
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const r0 = (R * i) / RINGS, r1 = (R * (i + 1)) / RINGS, t0 = (2 * Math.PI * j) / SEGS, t1 = (2 * Math.PI * (j + 1)) / SEGS;
      const corners = [at(r0, t0), at(r1, t0), at(r1, t1), at(r0, t1)];
      const mid = at((r0 + r1) / 2, (t0 + t1) / 2);
      const inside = dot(mid.n, TO_CAMERA) > 0; // the bowl's inner face is towards us
      const normal = inside ? mid.n : mid.n.map((x) => -x);
      const shade = 0.3 + 0.7 * Math.max(0, dot(normal, LIGHT));
      faces.push({ pts: corners.map((c) => project(c.p)), depth: project(mid.p)[2], kind: inside ? 'inside' : 'back', shade });
    }
  }
  faces.push({ pts: mount(D), depth: 0, kind: 'mount', shade: 1 });
  faces.sort((p, q) => q.depth - p.depth);
  const focus = axpy(vertex, a, f);
  const legs = [0.25, 0.75, 1.25, 1.75].map((k) => [project(at(R * 0.92, k * Math.PI).p), project(focus)]);
  const facing = dot(a, TO_CAMERA) > 0;
  return { faces, legs, feed: project(focus), facing };
}
/** The mount: an alidade from the ground to the elevation axis, in the plane through the axis. */
const mount = (D) => [[-0.21 * D, 0, 0], [-0.11 * D, 0.56 * D, 0], [0.11 * D, 0.56 * D, 0], [0.21 * D, 0, 0]].map(project);

// opaque colours mixed from the palette, so nothing behind shows through
const probe = document.createElement('span');
function rgb(name) {
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [128, 128, 128];
  probe.remove();
  return m.slice(0, 3).map(Number);
}
function mix(over, under, k) {
  return `rgb(${over.map((c, i) => Math.round(under[i] + (c - under[i]) * k)).join(',')})`;
}

// ------------------------------------------------------------------ drawing a complex
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (x) => x.toFixed(1);

function drawComplex(cx, W, H) {
  const n = Math.max(1, cx.dishes.length);
  const slot = W / n;
  const top = 64, ground = H - 52;
  const s = Math.max(0.6, Math.min((ground - top - 26) / 76, slot / 80)); // px per metre, the same for every dish here
  const parts = [`<line x1="0" x2="${W}" y1="${ground}" y2="${ground}" style="stroke:var(--s-rule)"/>`];
  const hits = [], lines = [], labels = [];
  const bg = rgb('--s-space'), light = rgb('--s-text'), dark = rgb('--s-dim'), metal = rgb('--s-metal');
  cx.dishes.forEach((dish, i) => {
    const x0 = slot * (i + 0.5);
    const D = dish.size || 34;
    const on = dish.name === state.sel ? ' on' : '';
    hits.push(`<rect class="hit${on}" data-dish="${esc(dish.name)}" x="${num(x0 - slot / 2 + 3)}" y="${top - 4}" width="${num(slot - 6)}" height="${H - top}"/>`);
    const g = [`<g class="dish" data-dish="${esc(dish.name)}" tabindex="0" role="button" aria-label="${esc(dish.name)}">`];
    const X = (p) => num(x0 + p[0] * s), Y = (p) => num(ground - p[1] * s);
    const path = (pts) => `M${pts.map((p) => `${X(p)} ${Y(p)}`).join(' L')} Z`;
    const k = dish.status === 'talking' ? 1 : 0.5; // a quiet dish is drawn dimmer
    const pose = dish.live && dish.live.az != null && dish.live.el != null;
    if (!pose) g.push(`<path d="${path(mount(D))}" style="fill:${mix(metal, bg, k)}"/>`);
    else {
      const shape = dishShape(D, dish.live.az * DEG, dish.live.el * DEG);
      const legs = shape.legs.map(([p, q]) => `<line x1="${X(p)}" y1="${Y(p)}" x2="${X(q)}" y2="${Y(q)}" style="stroke:${mix(dark, bg, k)};stroke-width:1"/>`).join('');
      if (!shape.facing) g.push(legs);
      for (const f of shape.faces) {
        const fill = f.kind === 'mount' ? mix(metal, bg, k) : f.kind === 'inside' ? mix(light, bg, k * (0.25 + 0.75 * f.shade)) : mix(dark, bg, k * (0.2 + 0.6 * f.shade));
        g.push(`<path d="${path(f.pts)}" style="fill:${fill};stroke:${fill};stroke-width:0.5"/>`);
      }
      if (shape.facing) g.push(legs);
      g.push(`<circle cx="${X(shape.feed)}" cy="${Y(shape.feed)}" r="${num(Math.max(1.5, D * s * 0.03))}" style="fill:${mix(dark, bg, k)}"/>`);
      dish.feed = [x0 + shape.feed[0] * s, ground - shape.feed[1] * s];
    }
    // its words
    const size = dish.size ? `${dish.size} m${dish.type === '34MHEF' ? ' HEF' : ''}` : 'size unknown';
    g.push(`<text x="${num(x0)}" y="${ground + 16}" text-anchor="middle" font-size="12" font-weight="600">${esc(dish.name.replace('DSS', 'DSS '))} <tspan class="dim" font-weight="400">· ${size}</tspan></text>`);
    g.push(`<text x="${num(x0)}" y="${ground + 30}" text-anchor="middle" font-size="11" class="dim">${pose ? `az ${dish.live.az.toFixed(0)}° · el ${dish.live.el.toFixed(0)}°` : 'pointing not reported'}</text>`);
    const word = dish.status === 'talking' ? 'talking' : dish.status === 'assigned' ? 'assigned, quiet' : dish.status === 'idle' ? (dish.live.activity || 'idle') : dish.status === 'unlisted' ? 'idle' : 'state absent';
    g.push(`<text x="${num(x0)}" y="${ground + 44}" text-anchor="middle" font-size="11" class="${dish.status === 'talking' ? '' : 'off'}">${esc(trim(word, Math.floor(slot / 6)))}</text>`);
    g.push('</g>');
    parts.push(g.join(''));
    // its spacecraft, along the top
    if (dish.feed) {
      const ts = dish.targets;
      ts.forEach((t, k) => {
        const lx = x0 + (k - (ts.length - 1) / 2) * Math.min(slot / ts.length, 110);
        const active = t.active.length > 0;
        const dirs = [...new Set(t.active.map((sg) => sg.dir))].sort();
        const bands = t.active.map((sg) => `${sg.dir === 'down' ? '↓' : '↑'}${sg.band}${sg.dir === 'down' && sg.rate ? ` ${sky.rate(sg.rate)}` : ''}`).join(' ');
        labels.push(`<text x="${num(lx)}" y="22" text-anchor="middle" font-size="12" font-weight="600" class="${active ? '' : 'off'}" data-dish="${esc(dish.name)}" data-craft="${t.id}" style="cursor:pointer">${esc(shortName(t))}</text>`);
        labels.push(`<text x="${num(lx)}" y="37" text-anchor="middle" font-size="10.5" class="${active ? 'dim' : 'off'}">${esc(active ? bands : 'no signal')}</text>`);
        const [fx, fy] = dish.feed;
        if (!active) {
          lines.push(`<path class="link quiet" d="M${num(fx)} ${num(fy)} L${num(lx)} ${top - 18}"/>`);
          return;
        }
        dirs.forEach((dir, m) => {
          const dx = dirs.length > 1 ? (m ? 3 : -3) : 0;
          const d = `M${num(fx + dx)} ${num(fy)} L${num(lx + dx)} ${top - 18}`;
          lines.push(`<path class="link ${dir}" d="${d}"/>`);
          const sg = t.active.find((x) => x.dir === dir && x.rate > 0) || null;
          if (sg) {
            const perSecond = Math.max(0.5, Math.log10(sg.rate));
            const step = PULSE_SPEED / perSecond;
            lines.push(`<path class="pulse ${dir}" d="${d}" stroke-dasharray="0.01 ${num(step)}" style="--step:${num(step)}px;--period:${(1 / perSecond).toFixed(3)}s"/>`);
          }
        });
      });
    }
  });
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${hits.join('')}${parts.join('')}${lines.join('')}${labels.join('')}</svg>`;
}
const trim = (s, n) => (s.length > n ? `${s.slice(0, Math.max(3, n - 1))}…` : s);

// ------------------------------------------------------------------ the stage
function renderStage() {
  const stage = $('stage');
  const list = complexes();
  if (stage.children.length !== list.length) {
    stage.innerHTML = list.map((cx) => {
      const pic = SITES[cx.name];
      return `<section class="complex" id="c-${cx.name}" aria-label="${esc(cx.friendlyName)}">
        <div class="about">
          <h2>${esc(cx.friendlyName)}</h2>
          <div class="local" data-local></div>
          <div class="sky" data-sky></div>
          <div class="sky" data-count></div>
          ${pic ? `<figure><img src="${pic.src}" alt="${esc(pic.what)}" loading="eager"><figcaption>${esc(pic.by)} · <a href="${pic.licence.link}" rel="noopener">${esc(pic.licence.text.split(',')[0])}</a></figcaption></figure>` : ''}
        </div>
        <div class="drawing"></div>
      </section>`;
    }).join('');
  }
  list.forEach((cx) => {
    const section = $(`c-${cx.name}`);
    const box = section.querySelector('.drawing');
    const talking = cx.dishes.filter((d) => d.status === 'talking').length;
    section.querySelector('[data-count]').textContent = state.data.dsn
      ? `${cx.dishes.length} dishes · ${talking} talking`
      : `${cx.dishes.length} dishes · state absent`;
    box.innerHTML = drawComplex(cx, Math.max(200, box.clientWidth), Math.max(240, box.clientHeight));
  });
  renderClocks();
}

function renderClocks() {
  const now = Date.now() / 1000;
  for (const cx of complexes()) {
    const section = $(`c-${cx.name}`);
    if (!section) continue;
    const t = localTime(ZONE[cx.name], now);
    section.querySelector('[data-local]').innerHTML = `${t.time}<span>${esc(t.date)} · ${esc(t.offset)} · local time</span>`;
    section.querySelector('[data-sky]').innerHTML = daylight(cx.lat, cx.lon, now);
  }
  $('clock').textContent = `${new Date(now * 1000).toISOString().slice(11, 19)} UTC`;
  const dsn = state.data.dsn;
  $('asOf').textContent = dsn ? `Dishes as DSN Now reported at ${clock(dsn.time / 1000)} UTC, ${sky.age(now - dsn.time / 1000)}` : 'DSN Now’s state is absent';
}
const clock = (t) => new Date(t * 1000).toISOString().slice(11, 19);

// ------------------------------------------------------------------ the side
function findDish(name) {
  for (const cx of complexes()) for (const d of cx.dishes) if (d.name === name) return { cx, dish: d };
  return null;
}

function renderDish() {
  const found = findDish(state.sel);
  if (!found) {
    $('dishTitle').textContent = 'Dish';
    $('dishBody').innerHTML = '<p class="note">Click a dish to read its link.</p>';
    return;
  }
  const { cx, dish } = found;
  $('dishTitle').textContent = `${dish.name.replace('DSS', 'DSS ')} · ${cx.friendlyName}`;
  const rows = [
    ['Size', dish.size ? `${dish.size} m${dish.type === '34MHEF' ? ', high-efficiency' : ''}` : 'not known (sites absent)'],
    ['Pointing', dish.live ? `azimuth ${dish.live.az.toFixed(0)}°, elevation ${dish.live.el.toFixed(0)}°` : 'not reported'],
    ['State', STATUS[dish.status]],
  ];
  if (dish.live?.activity) rows.push(['Activity', dish.live.activity]);
  let html = `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  for (const t of dish.targets) {
    const name = craftName(t.name, t.id);
    html += `<div class="target"><h3><a href="#dish=${esc(dish.name)}&amp;craft=${t.id}">${esc(name)}</a> <span class="note">${esc(t.name)}</span></h3>`;
    for (const sg of t.signals) {
      const what = sg.active
        ? `${sg.band} band · ${sg.type === 'carrier' ? 'carrier only' : sky.rate(sg.rate)} · ${power(sg)}`
        : `${sg.band} band · off`;
      html += `<div class="signal"><span class="dir ${sg.dir}">${sg.dir}</span><span class="${sg.active ? '' : 'quiet'}">${esc(what)}</span></div>`;
    }
    const range = t.downRange || t.upRange;
    html += `<dl class="kv"><dt>Range</dt><dd>${range ? `${figures(range)} km${range > 0.05 * sky.AU ? ` · ${Number((range / sky.AU).toPrecision(3))} AU` : ''}` : 'not given'}</dd>`;
    html += `<dt>One-way light</dt><dd>${t.rtlt > 0 ? sky.lightTime(t.rtlt / 2) : 'not given'}</dd></dl>`;
    const check = pointingCheck(dish, t, cx);
    html += `<p class="check">${check.deg != null ? `The dish points <b>${check.deg.toFixed(1)}°</b> from where Horizons puts it.` : `<span class="note">No pointing check: ${esc(check.why)}.</span>`}</p>`;
    html += '</div>';
  }
  if (!dish.targets.length && dish.status !== 'absent') html += '<p class="note">Talking to nothing.</p>';
  $('dishBody').innerHTML = html;
}
const power = (sg) => (sg.power == null ? 'power not given' : sg.dir === 'up' ? `${sg.power} kW sent` : `${String(sg.power).replace('-', '−')} dBm received`);
const figures = (x) => Number(x.toPrecision(3)).toLocaleString('en-GB');

function renderCraft() {
  const found = findDish(state.sel);
  const t = found?.dish.targets.find((x) => String(x.id) === String(state.craft)) || found?.dish.targets[0];
  if (!t) {
    $('craftTitle').textContent = 'Spacecraft';
    $('craftBody').innerHTML = '<p class="note">This dish is talking to no spacecraft.</p>';
    return;
  }
  const id = String(t.id);
  const name = craftName(t.name, t.id);
  $('craftTitle').textContent = name;
  const pic = CRAFT[id];
  let html = pic
    ? `<figure class="photo"><img src="${pic.src}" alt="${esc(pic.what)}"><figcaption>${esc(pic.what)}. Photo: ${esc(pic.by)}, <a href="${pic.licence.link}" rel="noopener">${esc(pic.licence.text)}</a> · <a href="${pic.source}" rel="noopener">source</a></figcaption></figure>`
    : `<figure class="photo">${DRAWING}<figcaption>A drawing, not the craft. ${esc(NO_PHOTO[id] || 'No photograph of this craft is kept here yet.')}</figcaption></figure>`;
  const rows = [['DSN code', t.name], ['NAIF id', id]];
  const body = state.data.positions?.bodies?.[id];
  const now = Date.now() / 1000;
  const earth = sky.positionAt(state.data.positions?.bodies?.['399']?.states, now);
  const here = body && sky.positionAt(body.states, now);
  if (here && earth) {
    const d = sky.length(sky.sub(here, earth));
    rows.push(['From Earth now', `${sky.distance(d)} (Horizons)`], ['Light from it', sky.lightTime(d / sky.C)]);
  } else rows.push(['Position', body ? 'outside Horizons’ table now' : 'Horizons has no table for it']);
  html += `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  html += body
    ? `<a class="go" href="../solar-system/#c=${encodeURIComponent(id)}">See it in the solar system, centred →</a>`
    : '<p class="note">Not in the solar system page: Horizons does not place it.</p>';
  $('craftBody').innerHTML = html;
}

// a plain drawing of a spacecraft: a bus, a dish and two panels
const DRAWING = `<svg viewBox="0 0 320 180" role="img" aria-label="A drawing of a spacecraft, not a photograph">
  <rect width="320" height="180" style="fill:var(--s-section)"/>
  <g style="stroke:var(--s-dim);stroke-width:1.5;fill:none">
    <rect x="140" y="78" width="40" height="34"/>
    <path d="M128 78 Q160 40 192 78 Z"/>
    <line x1="160" y1="78" x2="160" y2="56"/>
    <rect x="52" y="86" width="78" height="18"/><rect x="190" y="86" width="78" height="18"/>
    <line x1="130" y1="95" x2="140" y2="95"/><line x1="180" y1="95" x2="190" y2="95"/>
    <line x1="72" y1="86" x2="72" y2="104"/><line x1="92" y1="86" x2="92" y2="104"/><line x1="112" y1="86" x2="112" y2="104"/>
    <line x1="208" y1="86" x2="208" y2="104"/><line x1="228" y1="86" x2="228" y2="104"/><line x1="248" y1="86" x2="248" y2="104"/>
  </g>
</svg>`;

function renderSources() {
  const now = Date.now() / 1000;
  const rows = [
    source('DSN Now, live state', 'dsn', (f) => f.time / 1000, 'reported at'),
    source('DSN Now, sites and names', 'sites', (f) => Date.parse(f.fetchedAt) / 1000, 'asked at'),
    source('JPL Horizons, positions', 'positions', (f) => Date.parse(f.fetchedAt) / 1000, 'asked at'),
  ];
  $('sources').innerHTML = rows.map((r) => `<li class="st-${r.cls}"><span class="ic">${r.cls === 'fresh' ? '●' : r.cls === 'stale' ? '◐' : '○'}</span>${esc(r.text)} <em>${esc(r.note)}</em></li>`).join('');
  function source(text, name, when, word) {
    const file = state.data[name];
    if (!file) return { cls: 'absent', text, note: `absent (${state.failed[name] || 'not loaded'})` };
    const t = when(file);
    const a = now - t;
    const failed = file.ok === false ? ` · the job’s last visit failed (${file.error}); showing the last good state` : '';
    const fresh = a < FRESH[name] && file.ok !== false;
    return { cls: fresh ? 'fresh' : 'stale', text, note: `${word} ${clock(t)} UTC, ${sky.age(a)}${a < FRESH[name] ? '' : ' · stale'}${failed}` };
  }
  const missing = [];
  if (!state.data.dsn) missing.push('DSN Now’s live state is absent, so no dish’s pointing or link is shown.');
  if (!state.data.sites) missing.push('DSN Now’s sites are absent: the complexes’ places and the dishes’ sizes are not known.');
  $('banner').hidden = !missing.length;
  $('banner').textContent = missing.join(' ');
}

function renderCredits() {
  const seen = new Set();
  const all = [...Object.values(SITES), ...Object.values(CRAFT)].filter((p) => !seen.has(p.src) && seen.add(p.src));
  $('credits').innerHTML = all.map((p) => `<li>${esc(p.what)}: ${esc(p.by)}, <a href="${p.licence.link}" rel="noopener">${esc(p.licence.text)}</a> · <a href="${p.source}" rel="noopener">source</a></li>`).join('');
}

function renderSide() {
  renderDish();
  renderCraft();
  renderSources();
}

// ------------------------------------------------------------------ choosing
// The address names the choice: #dish=DSS63&craft=-31
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  state.sel = q.get('dish') || state.sel || defaultDish();
  state.craft = q.get('craft');
  renderStage();
  renderSide();
}
function defaultDish() {
  const dishes = complexes().flatMap((c) => c.dishes);
  const far = dishes.filter((d) => d.status === 'talking').sort((a, b) => Math.max(...b.targets.map((t) => t.rtlt || 0)) - Math.max(...a.targets.map((t) => t.rtlt || 0)));
  return (far[0] || dishes[0])?.name || null;
}
function choose(dish, craft) {
  const q = new URLSearchParams({ dish });
  if (craft) q.set('craft', craft);
  location.hash = q.toString();
}
$('stage').addEventListener('click', (e) => {
  const hit = e.target.closest('[data-dish]');
  if (hit) choose(hit.dataset.dish, hit.dataset.craft);
});
$('stage').addEventListener('keydown', (e) => {
  const hit = e.target.closest('[data-dish]');
  if (hit && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(hit.dataset.dish); }
});

// ------------------------------------------------------------------ OpenBridge, then start
async function loadOpenBridge() {
  for (const path of ['components/top-bar/top-bar.js', 'components/card/card.js']) {
    try { await import(`${OB}${path}/+esm`); } catch (error) { state.obError = error.message; }
  }
}

async function start() {
  loadOpenBridge();
  renderCredits();
  await loadAll();
  readHash();
  addEventListener('hashchange', readHash);
  new ResizeObserver(() => renderStage()).observe($('stage'));
  setInterval(renderClocks, 1000);
  setInterval(renderSources, 30 * 1000);
  // the job's files, not the sources: they change every 8 minutes at most
  setInterval(async () => { await loadAll(); renderStage(); renderSide(); }, 5 * 60 * 1000);
}
start();
