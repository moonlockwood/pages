// main.js: the Deep Space Network now. The three complexes, every dish turned
// to the pointing DSN Now reports, and the spacecraft each one is talking to.
//
// The page asks no source itself. It reads the solar system's job files: DSN
// Now's live state (asked every 8 minutes), its sites and names (daily), and
// JPL Horizons' positions (hourly).

import * as sky from '../solar-system/sky.js';
import { SITES, CRAFT, NO_PHOTO } from './pictures.js';
import { dishShape, mount, project, dot, TO_CAMERA, beamwidth } from './dish.js';

// The solar system job's files: the data branch, which raw.githubusercontent.com
// serves to any origin. On the bench, the samples beside that job: '../solar-system/job/samples/'.
const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/solar-system/';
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
  const plain = fromHorizons?.replace(/\s+(Space Telescope|Observatory)$/, ''); // Roman Space Telescope: Roman
  return [fromDsn, fromHorizons, plain].find((n) => n && n.length <= 16) || t.name;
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

// ------------------------------------------------------------------ colours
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
const BEAM = 0.8; // a beam's drawn length in three dimensions, as a share of the band's height; the same for every dish

function drawComplex(cx, W, H) {
  const n = Math.max(1, cx.dishes.length);
  const slot = W / n;
  const top = 64, ground = H - 52;
  const s = Math.max(0.6, Math.min((ground - top - 26) / 76, slot / 80)); // px per metre, the same for every dish here
  const hits = [], behind = [], parts = [`<line x1="0" x2="${W}" y1="${ground}" y2="${ground}" style="stroke:var(--s-rule)"/>`], front = [], labels = [];
  const bg = rgb('--s-space'), light = rgb('--s-text'), dark = rgb('--s-dim'), metal = rgb('--s-metal');
  cx.dishes.forEach((dish, i) => {
    const x0 = slot * (i + 0.5);
    const D = dish.size || 34;
    const on = dish.name === state.sel ? ' on' : '';
    hits.push(`<rect class="hit${on}" data-dish="${esc(dish.name)}" x="${num(x0 - slot / 2 + 3)}" y="4" width="${num(slot - 6)}" height="${H - 8}"/>`);
    const g = [`<g class="dish" data-dish="${esc(dish.name)}" tabindex="0" role="button" aria-label="${esc(dish.name)}">`];
    const X = (p) => num(x0 + p[0] * s), Y = (p) => num(ground - p[1] * s);
    const path = (pts) => `M${pts.map((p) => `${X(p)} ${Y(p)}`).join(' L')} Z`;
    const k = dish.status === 'talking' ? 1 : 0.5; // a quiet dish is drawn dimmer
    const pose = dish.live && dish.live.az != null && dish.live.el != null;
    if (!pose) g.push(`<path d="${path(mount(D))}" style="fill:${mix(metal, bg, k)}"/>`);
    else {
      const shape = dishShape(D, dish.live.az * DEG, dish.live.el * DEG);
      for (const it of shape.items) {
        if (it.kind === 'mount') g.push(`<path d="${path(it.pts)}" style="fill:${mix(metal, bg, k)}"/>`);
        else if (it.kind === 'leg') g.push(`<line x1="${X(it.pts[0])}" y1="${Y(it.pts[0])}" x2="${X(it.pts[1])}" y2="${Y(it.pts[1])}" style="stroke:${mix(dark, bg, k * 0.8)};stroke-width:1"/>`);
        else if (it.kind === 'feed') g.push(`<circle cx="${X(it.pts[0])}" cy="${Y(it.pts[0])}" r="${num(Math.max(1.5, D * s * 0.03))}" style="fill:${mix(dark, bg, k)}"/>`);
        else {
          const fill = it.kind === 'inside' ? mix(light, bg, k * (0.3 + 0.7 * it.shade)) : mix(dark, bg, k * (0.12 + 0.5 * it.shade));
          g.push(`<path d="${path(it.pts)}" style="fill:${fill};stroke:${fill};stroke-width:0.5"/>`);
          if (it.rim) g.push(`<line x1="${X(it.pts[1])}" y1="${Y(it.pts[1])}" x2="${X(it.pts[2])}" y2="${Y(it.pts[2])}" style="stroke:${mix(light, bg, k * 0.85)};stroke-width:1"/>`);
        }
      }
      if (dish.targets.length) beam(dish, shape, X, Y, k, shape.facing ? front : behind);
    }
    // its words
    const size = dish.size ? `${dish.size} m${dish.type === '34MHEF' ? ' HEF' : ''}` : 'size unknown';
    g.push(`<text x="${num(x0)}" y="${ground + 16}" text-anchor="middle" font-size="12" font-weight="600">${esc(dish.name.replace('DSS', 'DSS '))} <tspan class="dim" font-weight="400">· ${size}</tspan></text>`);
    g.push(`<text x="${num(x0)}" y="${ground + 30}" text-anchor="middle" font-size="11" class="dim">${pose ? `az ${dish.live.az.toFixed(0)}° · el ${dish.live.el.toFixed(0)}°` : 'pointing not reported'}</text>`);
    const word = dish.status === 'talking' ? 'talking' : dish.status === 'assigned' ? 'assigned, quiet' : dish.status === 'idle' ? (dish.live.activity || 'idle') : dish.status === 'unlisted' ? 'idle' : 'state absent';
    g.push(`<text x="${num(x0)}" y="${ground + 44}" text-anchor="middle" font-size="11" class="${dish.status === 'talking' ? '' : 'off'}">${esc(trim(word, Math.floor(slot / 6)))}</text>`);
    g.push('</g>');
    parts.push(g.join(''));
  });
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${hits.join('')}${behind.join('')}${parts.join('')}${front.join('')}${labels.join('')}</svg>`;

  /** The beam: out of the bowl's centre along the boresight, projected like the dish; its craft named at its end. */
  function beam(dish, shape, X, Y, k, layer) {
    const sx = Number(X(shape.vertex)), sy = Number(Y(shape.vertex));
    const p = project(shape.axis);
    const toward = dot(shape.axis, TO_CAMERA); // 1 is straight at the viewer, -1 straight away
    let L = BEAM * (ground - top);
    let ex = sx + L * p[0], ey = sy - L * p[1];
    // cut where it would leave the band, keeping its direction
    const cut = Math.min(1, ...[
      ex < 24 ? (sx - 24) / (sx - ex) : 1, ex > W - 24 ? (W - 24 - sx) / (ex - sx) : 1,
      ey < 40 ? (sy - 40) / (sy - ey) : 1, ey > ground - 8 ? (ground - 8 - sy) / (ey - sy) : 1,
    ].filter((v) => v > 0));
    ex = sx + (ex - sx) * cut; ey = sy + (ey - sy) * cut;
    const len = Math.hypot(ex - sx, ey - sy);
    const ux = len > 1 ? (ex - sx) / len : 0, uy = len > 1 ? (ey - sy) / len : -1;
    const endOpacity = toward > 0 ? Math.max(0.1, 1 - toward) : 1; // a beam coming at you fades as it nears you
    const active = dish.targets.flatMap((t) => t.active);
    const dirs = [...new Set(active.map((sg) => sg.dir))].sort();
    const lines = dirs.length ? dirs : ['quiet'];
    lines.forEach((dir, m) => {
      const off = lines.length > 1 ? (m ? 2.5 : -2.5) : 0;
      const ox = -uy * off, oy = ux * off;
      const d = `M${num(sx + ox)} ${num(sy + oy)} L${num(ex + ox)} ${num(ey + oy)}`;
      if (dir === 'quiet') { layer.push(`<path class="link quiet" d="${d}"/>`); return; }
      const id = `g-${dish.name}-${dir}`;
      const colour = dir === 'down' ? 'var(--s-down)' : 'var(--s-up)';
      layer.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(sx)}" y1="${num(sy)}" x2="${num(ex)}" y2="${num(ey)}"><stop offset="0" style="stop-color:${colour}"/><stop offset="1" style="stop-color:${colour};stop-opacity:${endOpacity.toFixed(2)}"/></linearGradient>`);
      layer.push(`<path class="link" d="${d}" style="stroke:url(#${id})"/>`);
      const sg = active.find((x) => x.dir === dir && x.rate > 0);
      if (sg) {
        const perSecond = Math.max(0.5, Math.log10(sg.rate));
        const step = PULSE_SPEED / perSecond;
        layer.push(`<path class="pulse ${dir}" d="${d}" stroke-dasharray="0.01 ${num(step)}" style="stroke:url(#${id});--step:${num(step)}px;--period:${(1 / perSecond).toFixed(3)}s"/>`);
      }
    });
    // the label, just past the beam's end
    const lx = Math.min(W - 60, Math.max(60, ex + ux * 16));
    const ly = Math.min(ground - 40, Math.max(16, ey + uy * 16 + (uy > 0.3 ? 8 : -12)));
    const names = dish.targets.map((t) => `<tspan data-dish="${esc(dish.name)}" data-craft="${t.id}" class="${t.active.length ? '' : 'off'}" style="cursor:pointer">${esc(shortName(t))}</tspan>`).join('<tspan class="off"> · </tspan>');
    const bands = active.map((sg) => `${sg.dir === 'down' ? '↓' : '↑'}${sg.band}${sg.dir === 'down' && sg.rate ? ` ${sky.rate(sg.rate)}` : ''}`).join(' ');
    const facing = toward > 0.5 ? 'pointing toward you' : toward < -0.5 ? 'pointing away from you' : '';
    const words = [bands || 'no signal', facing].filter(Boolean).join(' · ');
    labels.push(`<text x="${num(lx)}" y="${num(ly)}" text-anchor="middle" font-size="12" font-weight="600">${names}</text>`);
    labels.push(`<text x="${num(lx)}" y="${num(ly + 14)}" text-anchor="middle" font-size="10.5" class="${active.length ? 'dim' : 'off'}">${esc(words)}</text>`);
  }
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
          ${COMPASS}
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
    ['Beamwidth', widths(dish)],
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
    const narrowest = Math.min(...t.signals.map((sg) => beamwidth(dish.size, sg.band)).filter((w) => w));
    html += `<p class="check">${check.deg != null ? `The dish points <b>${check.deg.toFixed(1)}°</b> from where Horizons puts it.${isFinite(narrowest) ? ` <span class="note">Its beam is ${narrowest.toFixed(3)}° wide, so the check is only as fine as DSN Now’s whole-degree pointing.</span>` : ''}` : `<span class="note">No pointing check: ${esc(check.why)}.</span>`}</p>`;
    html += '</div>';
  }
  if (!dish.targets.length && dish.status !== 'absent') html += '<p class="note">Talking to nothing.</p>';
  $('dishBody').innerHTML = html;
}
/** The half-power beamwidth in each band the dish is using, computed from its size. */
function widths(dish) {
  const bands = [...new Set(dish.targets.flatMap((t) => t.signals.map((sg) => sg.band)))];
  if (!dish.size) return 'not known (size absent)';
  if (!bands.length) return 'no band in use';
  return `${bands.map((b) => { const w = beamwidth(dish.size, b); return w ? `${b} ${w.toFixed(3)}°` : `${b} not known`; }).join(', ')} (computed, about 70 λ/D)`;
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

// the view, on the ground: seen from the south, 12° above the horizon, so the ground's compass circle is flat
const COMPASS = `<svg class="compass" viewBox="0 0 200 40" role="img" aria-label="Seen from the south: north is away, east is right">
  <ellipse cx="34" cy="20" rx="26" ry="${(26 * Math.sin(12 * Math.PI / 180)).toFixed(1)}" style="fill:none;stroke:var(--s-dim)"/>
  <line x1="34" y1="20" x2="34" y2="${(20 - 26 * Math.sin(12 * Math.PI / 180)).toFixed(1)}" style="stroke:var(--s-text);stroke-width:1.5"/>
  <text x="34" y="10" text-anchor="middle" font-size="10" style="fill:var(--s-text)">N</text>
  <text x="34" y="37" text-anchor="middle" font-size="10" style="fill:var(--s-dim)">S</text>
  <text x="66" y="24" text-anchor="middle" font-size="10" style="fill:var(--s-text)">E</text>
  <text x="2" y="24" text-anchor="start" font-size="10" style="fill:var(--s-dim)">W</text>
  <text x="80" y="17" font-size="10" style="fill:var(--s-dim)">seen from the south:</text>
  <text x="80" y="30" font-size="10" style="fill:var(--s-dim)">N away, E right</text>
</svg>`;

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
