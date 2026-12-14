// main.js: the Deep Space Network now. The three complexes, every dish turned
// to the pointing DSN Now reports, and the spacecraft each one is talking to.
//
// The page asks no source itself. It reads the solar system's job files: DSN
// Now's live state (asked every 8 minutes), its sites and names (daily), and
// JPL Horizons' positions (hourly).

import * as sky from '../solar-system/sky.js';
import { geoEquirectangular, geoPath, geoCircle } from '../vendor/d3-geo@3.1.1/d3-geo.js';
import { feature } from '../vendor/topojson-client@3.1.0/topojson-client.js';
import { caption as makeCaption, rollover as makeRollover, drawer as makeDrawer, palette, PALETTES, age, utc, vu, esc } from '../house/surfaces.js';
import { SITES, CRAFT, NO_PHOTO } from './pictures.js';
import { dishShape, restingShape, project, dot, TO_CAMERA, beamwidth } from './dish.js';

// The solar system job's files: the data branch, which raw.githubusercontent.com
// serves to any origin. On the bench, the samples beside that job: '../solar-system/job/samples/'.
const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/solar-system/';
const OB = '../vendor/openbridge-webcomponents@1.0.1/';
const LAND = '../vendor/world-atlas@2.0.2/land-110m.json';
// each source's cadence in seconds, from its line in sources.json; stale after twice that (§4.5.2)
const CADENCE = { dsn: 480, sites: 86280, positions: 3480 };
const NAMES = { dsn: 'DSN Now', sites: 'DSN Now’s sites', positions: 'Horizons' };
const ORDER = ['gdscc', 'mdscc', 'cdscc'];
const ZONE = { gdscc: 'America/Los_Angeles', mdscc: 'Europe/Madrid', cdscc: 'Australia/Sydney' };
const DEG = Math.PI / 180;
const PULSE_SPEED = 60; // px/s along a line, the same for every link

const $ = (id) => document.getElementById(id);
const state = { data: {}, failed: {}, sel: null, craft: null, hover: null, land: null };
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const isPhone = () => innerWidth < 600;
const wallQ = (() => { const q = new URLSearchParams(location.search).get('wall'); return q === '1' ? true : q === '0' ? false : null; })();
const isWall = () => (wallQ ?? innerWidth >= 2560);

// ------------------------------------------------------------------ data
async function load(name) {
  try {
    const response = await fetch(new URL(`${name}.json`, DATA_URL), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data[name] = await response.json();
    delete state.failed[name];
  } catch (error) {
    state.failed[name] = { why: error.message, at: Date.now() / 1000 };
  }
}
/** Each link now, as dish|direction ('down', 'up' or 'quiet'). */
function linkKeys() {
  const keys = new Set();
  for (const cx of complexes()) for (const dish of cx.dishes) {
    if (!dish.targets.length) continue;
    const dirs = new Set(dish.targets.flatMap((t) => t.active.map((sg) => sg.dir)));
    for (const dir of dirs.size ? dirs : ['quiet']) keys.add(`${dish.name}|${dir}`);
  }
  return keys;
}
// links that a new DSN Now file brought: each draws itself out from its dish once (§5.5.2)
const grow = { keys: new Set(), at: 0 };
async function loadAll() {
  const before = state.data.dsn ? { time: state.data.dsn.time, keys: linkKeys() } : null;
  await Promise.all(['sites', 'dsn', 'positions'].map(load));
  if (before && state.data.dsn && state.data.dsn.time !== before.time) {
    grow.keys = new Set([...linkKeys()].filter((k) => !before.keys.has(k)));
    grow.at = performance.now();
  }
}

/** When a file was last heard, in unix seconds. */
function heardAt(name) {
  const f = state.data[name];
  if (!f) return null;
  return name === 'dsn' ? f.time / 1000 : Date.parse(f.fetchedAt) / 1000;
}
/** fresh, stale or absent, by the house grammar: stale after twice the source's cadence. */
function freshness(name, now = Date.now() / 1000) {
  const t = heardAt(name);
  if (t == null) return { state: 'absent', words: state.failed[name] ? `${NAMES[name]} did not load` : `${NAMES[name]} not heard yet` };
  const a = now - t;
  const stale = a > 2 * CADENCE[name] || state.data[name].ok === false;
  return { state: stale ? 'stale' : 'fresh', age: a, words: `${NAMES[name]} last heard ${age(a)}` };
}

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
    return { name, friendlyName: site?.friendlyName || station?.friendlyName || { gdscc: 'Goldstone', mdscc: 'Madrid', cdscc: 'Canberra' }[name], lat: site?.lat, lon: site?.lon, dishes };
  });
}

function dishModel(name, type, live, haveLive, station) {
  const size = type ? (type.startsWith('70') ? 70 : 34) : null;
  const dish = { name, station, label: name.replace('DSS', 'DSS '), number: Number(name.replace(/\D/g, '')), type, size, live, targets: [] };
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
  dish.pose = !!(live && live.az != null && live.el != null);
  return dish;
}

const STATUS = {
  talking: 'talking',
  assigned: 'assigned, no signal',
  idle: 'idle',
  unlisted: 'idle, not reported',
  absent: 'not heard yet',
};
// the one word under a dish; the rollover carries the rest
const SHORT = { talking: 'talking', assigned: 'assigned', idle: 'idle', unlisted: 'idle', absent: 'not heard' };
const sizeWords = (dish) => (dish.size ? `${dish.size} m${dish.type === '34MHEF' ? ' HEF' : ''}` : 'size not known');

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
/** The target a dish's words are about: the chosen craft, else one with a signal flowing, else the first. */
const primary = (dish, craft) => dish.targets.find((t) => String(t.id) === String(craft)) || dish.targets.find((t) => t.active.length) || dish.targets[0];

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

// ------------------------------------------------------------------ the Sun
/** The Sun's declination and right ascension (radians) at unix time t (the Astronomical Almanac's low-precision formula, about 0.01°). */
function sun(t) {
  const n = t / 86400 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) * DEG;
  const g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  return { ra: Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)), dec: Math.asin(Math.sin(eps) * Math.sin(lambda)) };
}
function sunElevation(lat, lon, t) {
  const { ra, dec } = sun(t);
  const h = sky.gmst(t) + lon * DEG - ra;
  return Math.asin(Math.sin(lat * DEG) * Math.sin(dec) + Math.cos(lat * DEG) * Math.cos(dec) * Math.cos(h)) / DEG;
}
/** Where the Sun is overhead now, [lon, lat] in degrees. */
function subsolar(t) {
  const { ra, dec } = sun(t);
  const lon = (((ra - sky.gmst(t)) / DEG + 540) % 360) - 180;
  return [lon, dec / DEG];
}
function daylight(lat, lon, t) {
  if (lat == null) return null;
  const e = sunElevation(lat, lon, t);
  return { e, word: e > -0.833 ? 'Day' : e > -6 ? 'Twilight' : 'Night' };
}
function localTime(zone, t) {
  const d = new Date(t * 1000);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const offset = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || '';
  return { time, date, offset: offset.replace('GMT', 'UTC').replace('-', '−') };
}

// ------------------------------------------------------------------ words for quantities (§9.3)
const MINUS = (x) => String(x).replace('-', '−');
function dur(s) {
  if (s < 1) return 'under a second';
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 2 * 86400) { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return m ? `${h} h ${m} min` : `${h} h`; }
  return `${Math.round(s / 86400)} days`;
}
/** The data rate made sensible: one comparison for each order of magnitude, computed. */
function rateSay(bps) {
  if (!bps) return null;
  const r = sky.rate(bps);
  if (bps < 1e3) return `At ${r}, a sentence like this one (400 bits) takes ${dur(400 / bps)} to arrive.`;
  if (bps < 1e5) return `At ${r}, a page of text (2,000 characters) takes ${dur(16000 / bps)}.`;
  if (bps < 1e7) return `At ${r}, a 3 MB phone photograph takes ${dur(24e6 / bps)}.`;
  return `At ${r}, an hour of HD video (3 GB) takes ${dur(24e9 / bps)}.`;
}
/** A received power in words, computed from the reported dBm. */
function powerSay(dBm) {
  const k = Math.round(-Math.log10(10 ** ((dBm - 30) / 10)));
  if (!(k > 0)) return null;
  const billions = Math.floor(k / 9), rest = k - 9 * billions;
  const small = ['', 'a tenth of ', 'a hundredth of ', 'a thousandth of ', 'a ten-thousandth of ', 'a hundred-thousandth of ', 'a millionth of ', 'a ten-millionth of ', 'a hundred-millionth of '][rest];
  return `about ${small}${'a billionth of '.repeat(billions)}a watt`;
}
const figures = (x) => Number(x.toPrecision(3)).toLocaleString('en-GB');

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
const mix = (over, under, k) => `rgb(${over.map((c, i) => Math.round(under[i] + (c - under[i]) * k)).join(',')})`;
let C = null;
const readColours = () => { C = { bg: rgb('--h-backdrop'), light: rgb('--h-ink'), dark: rgb('--h-dim'), metal: rgb('--instrument-frame-tertiary-color') }; };

// ------------------------------------------------------------------ measuring type for labels
const measure = document.createElement('canvas').getContext('2d');
const textWidth = (text, px, weight = 400) => { measure.font = `${weight} ${px}px "Noto Sans", sans-serif`; return measure.measureText(text).width; };

// ------------------------------------------------------------------ drawing a complex
const num = (x) => x.toFixed(1);
// each band's labels as last drawn, so one that loses its room fades out rather than vanishing (§5.3.4)
const lastLabels = new Map();
const BEAM = 0.8; // a beam's drawn length in three dimensions, as a share of the sky over the ground; the same for every dish

/**
 * The band's drawing: each dish at its size and pointing, its beam along the
 * boresight, its words under the ground and its craft named at the beam's end,
 * the names placed by priority so none overlaps another or a dish (§2.5, §7.7).
 * W, H: the drawing's pixels; slot: the width each dish has; x0: where the first slot starts.
 */
function drawComplex(cx, W, H, slot, x0 = 0) {
  const R = rootPx(), fs = 0.75 * R, lh = R;
  const ground = Math.round(H - 2 * lh - 0.5 * R) + 0.5;
  const top = 0.5 * R;
  const s = Math.max(0.2, Math.min(((ground - top) * 0.6) / 74, (slot * 0.9) / 70)); // px per metre, the same for every dish here
  const stale = freshness('dsn').state !== 'fresh';
  const behind = [], body = [], front = [], under = [], asks = [], boxes = [], words = [];
  body.push(`<line class="ground" x1="0" x2="${W}" y1="${ground}" y2="${ground}"/>`);
  cx.dishes.forEach((dish, i) => {
    const xc = x0 + slot * (i + 0.5);
    const D = dish.size || 34;
    const k = dish.status === 'talking' ? 1 : 0.62; // a quiet dish is drawn quieter
    const X = (p) => num(xc + p[0] * s), Y = (p) => num(ground - p[1] * s);
    const path = (pts) => `M${pts.map((p) => `${X(p)} ${Y(p)}`).join(' L')} Z`;
    const g = [];
    let shape = null;
    if (!dish.pose) {
      // pointing not reported: the bowl at rest as a dashed ghost, filled with the ground so the mount stays behind it (§4.5)
      const [base, ghost, rim] = restingShape(D).items;
      g.push(`<path d="${path(base.pts)}" style="fill:${mix(C.metal, C.bg, k)}"/>`, `<path class="ghost" d="${path(ghost.pts)}"/>`, `<path class="ghost rim" d="${path(rim.pts)}"/>`);
      const lines = textWidth('pointing not reported', fs) <= slot - 0.5 * R ? ['pointing not reported'] : ['pointing', 'not reported'];
      const w = Math.max(...lines.map((l) => textWidth(l, fs))), y0 = ground - Math.max(...ghost.pts.map((p) => p[1])) * s - 4 - lines.length * lh;
      const x = Math.min(W - w / 2 - 2, Math.max(w / 2 + 2, xc));
      boxes.push({ x: x - w / 2, y: y0, w, h: lines.length * lh });
      under.push(`<g class="under" data-dish="${esc(dish.name)}">${lines.map((l, n) => `<text x="${num(x)}" y="${num(y0 + (n + 0.8) * lh)}" text-anchor="middle" font-size="${fs}" class="dim">${l}</text>`).join('')}</g>`);
    } else {
      shape = dishShape(D, dish.live.az * DEG, dish.live.el * DEG);
      for (const it of shape.items) {
        if (it.kind === 'mount') g.push(`<path d="${path(it.pts)}" style="fill:${mix(C.metal, C.bg, k)}"/>`);
        else if (it.kind === 'leg') g.push(`<line x1="${X(it.pts[0])}" y1="${Y(it.pts[0])}" x2="${X(it.pts[1])}" y2="${Y(it.pts[1])}" style="stroke:${mix(C.dark, C.bg, k * 0.9)};stroke-width:1"/>`);
        else if (it.kind === 'rib') g.push(`<line x1="${X(it.pts[0])}" y1="${Y(it.pts[0])}" x2="${X(it.pts[1])}" y2="${Y(it.pts[1])}" style="stroke:${mix(C.dark, C.bg, k * 0.75)};stroke-width:0.75"/>`);
        else if (it.kind === 'feed') g.push(`<circle cx="${X(it.pts[0])}" cy="${Y(it.pts[0])}" r="${num(Math.max(1.5, D * s * 0.03))}" style="fill:${mix(C.dark, C.bg, k)}"/>`);
        else {
          const fill = it.kind === 'inside' ? mix(C.light, C.bg, k * (0.35 + 0.65 * it.shade)) : mix(C.dark, C.bg, k * (0.1 + 0.35 * it.shade));
          g.push(`<path d="${path(it.pts)}" style="fill:${fill};stroke:${fill};stroke-width:0.5"/>`);
          if (it.rim) g.push(`<line x1="${X(it.pts[1])}" y1="${Y(it.pts[1])}" x2="${X(it.pts[2])}" y2="${Y(it.pts[2])}" style="stroke:${it.kind === 'inside' ? mix(C.light, C.bg, k * 0.9) : mix(C.dark, C.bg, k * 0.7)};stroke-width:1"/>`);
        }
      }
    }
    // the dish's box on screen, for the hit target and for keeping labels off it
    const half = (D * s) / 2 + 2, high = (D * 1.08) * s + 4;
    const box = { x: xc - half, y: ground - high, w: 2 * half, h: high };
    boxes.push(box);
    const hitW = Math.max(44, Math.min(slot - 4, box.w + 16));
    words.push({ dish, xc });
    const aria = `${dish.label}, ${sizeWords(dish)}, ${cx.friendlyName}: ${STATUS[dish.status]}`;
    body.push(`<g class="dish" data-dish="${esc(dish.name)}" tabindex="0" role="button" aria-label="${esc(aria)}">`
      + `<rect class="hit" x="${num(xc - hitW / 2)}" y="${num(Math.min(box.y - 4, ground - 44))}" width="${num(hitW)}" height="${num(ground - Math.min(box.y - 4, ground - 44) + 2 * lh + 4)}"/>`
      + g.join('')
      + `<line class="mark" x1="${num(xc - half)}" x2="${num(xc + half)}" y1="${ground}" y2="${ground}"/>`
      + `</g>`);
    if (shape && dish.targets.length) beam(dish, shape, X, Y, shape.facing ? front : behind);
  });
  underWords();
  const labels = place();
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${behind.join('')}${body.join('')}${front.join('')}${under.join('')}${labels}</svg>`;

  /**
   * Each dish's two lines under the ground: its name and size, then its state.
   * A line may lean into a neighbour's room, the row packed left to right with
   * a gap, so a long one ("DSS 65 · 34 m HEF") is kept whole; the sizes go
   * only when the whole row cannot hold them.
   */
  function underWords() {
    const gap = 0.75 * R, pad = 0.5 * R;
    const lay = (withSize) => {
      const row = words.map(({ dish, xc }) => {
        const line1 = withSize ? `${dish.label} · ${sizeWords(dish)}` : dish.label;
        return { dish, xc, withSize, w: Math.max(textWidth(line1, fs, 500), textWidth(SHORT[dish.status], fs)) };
      });
      let edge = pad;
      for (const r of row) { r.x = Math.max(r.xc, edge + r.w / 2); edge = r.x + r.w / 2 + gap; }
      edge = W - pad;
      for (const r of [...row].reverse()) { r.x = Math.min(r.x, edge - r.w / 2); edge = r.x - r.w / 2 - gap; }
      return row[0] && row[0].x - row[0].w / 2 < pad - 0.5 ? null : row;
    };
    const row = lay(true) || lay(false) || words.map(({ dish, xc }) => ({ dish, xc, x: xc, withSize: false, w: Math.max(textWidth(dish.label, fs, 500), textWidth(SHORT[dish.status], fs)) }));
    for (const { dish, x, w, withSize } of row) {
      boxes.push({ x: x - w / 2, y: ground, w, h: 2 * lh + 2 });
      under.push(`<g class="under" data-dish="${esc(dish.name)}"><text x="${num(x)}" y="${num(ground + 0.8 * lh + 2)}" text-anchor="middle" font-size="${fs}"><tspan font-weight="500">${esc(dish.label)}</tspan>${withSize ? `<tspan class="dim"> · ${esc(sizeWords(dish))}</tspan>` : ''}</text>`
        + `<text x="${num(x)}" y="${num(ground + 1.8 * lh + 2)}" text-anchor="middle" font-size="${fs}" class="dim">${esc(SHORT[dish.status])}</text></g>`);
    }
  }

  /** The beam: out of the bowl's centre along the boresight, projected like the dish. */
  function beam(dish, shape, X, Y, layer) {
    const sx = Number(X(shape.vertex)), sy = Number(Y(shape.vertex));
    const p = project(shape.axis);
    const toward = dot(shape.axis, TO_CAMERA); // 1 is straight at the viewer, -1 straight away
    const L = BEAM * (ground - top);
    let ex = sx + L * p[0], ey = sy - L * p[1];
    // cut where it would leave the band, keeping its direction
    const m = 0.5 * R;
    const cut = Math.min(1, ...[
      ex < m ? (sx - m) / (sx - ex) : 1, ex > W - m ? (W - m - sx) / (ex - sx) : 1,
      ey < m ? (sy - m) / (sy - ey) : 1, ey > ground - 8 ? (ground - 8 - sy) / (ey - sy) : 1,
    ].filter((v) => v > 0));
    ex = sx + (ex - sx) * cut; ey = sy + (ey - sy) * cut;
    const len = Math.hypot(ex - sx, ey - sy);
    const ux = len > 1 ? (ex - sx) / len : 0, uy = len > 1 ? (ey - sy) / len : -1;
    const endOpacity = toward > 0 ? Math.max(0.15, 1 - toward) : 1; // a beam coming at you fades as it nears you
    const active = dish.targets.flatMap((t) => t.active);
    const dirs = [...new Set(active.map((sg) => sg.dir))].sort();
    const lines = dirs.length ? dirs : ['quiet'];
    const tag = `data-dish="${esc(dish.name)}"`;
    const t = primary(dish);
    // the outer part of the beam answers the pointer for its craft, clear of the bowl
    layer.push(`<path class="beam" ${tag} data-craft="${esc(t.id)}" d="M${num(sx + (ex - sx) * 0.3)} ${num(sy + (ey - sy) * 0.3)} L${num(ex)} ${num(ey)}"/>`);
    lines.forEach((dir, n) => {
      const since = performance.now() - grow.at;
      const growing = grow.keys.has(`${dish.name}|${dir}`) && since < 700;
      if (growing) {
        layer.push(`<mask id="g-${esc(dish.name)}-${dir}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><path class="grow" d="M${num(sx)} ${num(sy)} L${num(ex)} ${num(ey)}" pathLength="1" stroke-dasharray="1 1" stroke-width="16" style="animation-delay:-${Math.round(since)}ms"/></mask><g mask="url(#g-${esc(dish.name)}-${dir})">`);
      }
      const off = lines.length > 1 ? (n ? 2.5 : -2.5) : 0;
      const ox = -uy * off, oy = ux * off;
      const d = `M${num(sx + ox)} ${num(sy + oy)} L${num(ex + ox)} ${num(ey + oy)}`;
      if (dir === 'quiet') { layer.push(`<path class="link quiet" ${tag} d="${d}"/>${growing ? '</g>' : ''}`); return; }
      const fade = endOpacity < 0.99 ? ` style="stroke-opacity:1" mask="url(#f-${esc(dish.name)})"` : '';
      if (endOpacity < 0.99 && n === 0) {
        layer.push(`<mask id="f-${esc(dish.name)}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><linearGradient id="fg-${esc(dish.name)}" gradientUnits="userSpaceOnUse" x1="${num(sx)}" y1="${num(sy)}" x2="${num(ex)}" y2="${num(ey)}"><stop offset="0" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="${endOpacity.toFixed(2)}"/></linearGradient><rect width="${W}" height="${H}" fill="url(#fg-${esc(dish.name)})"/></mask>`);
      }
      layer.push(`<path class="link ${dir}" ${tag} d="${d}"${fade}/>`);
      // its direction as a shape (§4.2.3): a chevron pointing the way the signal travels
      const t = 0.5, ax = sx + ox + (ex - sx) * t, ay = sy + oy + (ey - sy) * t;
      const vx = dir === 'down' ? -ux : ux, vy = dir === 'down' ? -uy : uy, a = 4;
      layer.push(`<path class="arrow ${dir}" ${tag} d="M${num(ax - vx * a - vy * a)} ${num(ay - vy * a + vx * a)} L${num(ax)} ${num(ay)} L${num(ax - vx * a + vy * a)} ${num(ay - vy * a - vx * a)}"/>`);
      const sg = active.find((x) => x.dir === dir && x.rate > 0);
      if (sg && !stale) {
        const perSecond = Math.max(0.5, Math.log10(sg.rate));
        const step = PULSE_SPEED / perSecond;
        layer.push(`<path class="pulse ${dir}" ${tag} d="${d}" stroke-dasharray="0.01 ${num(step)}" style="--step:${num(step)}px;--period:${(1 / perSecond).toFixed(3)}s"/>`);
      }
      if (growing) layer.push('</g>');
    });
    const more = dish.targets.length - 1;
    const down = active.find((sg) => sg.dir === 'down'), up = active.find((sg) => sg.dir === 'up');
    // the second line as runs: a rate's value in ink, its unit dim after a thin space (§2.4.2); words and arrows dim
    const runs = [];
    if (!active.length) runs.push(['no signal', 'dim']);
    if (down) {
      const r = down.rate ? sky.rate(down.rate).split(' ') : null;
      runs.push(['↓ ', 'dim'], ...(r ? [[r[0], ''], [`\u2009${r[1]}`, 'dim']] : [['carrier', 'dim']]));
    }
    if (up) runs.push([down ? ' ↑' : '↑', 'dim']);
    const second = runs.map(([t]) => t).join('');
    asks.push({ dish, t, more, second, runs, sx, sy, ex, ey, ux, uy, talking: active.length > 0 });
  }

  /** Each craft's two lines at its beam's end, by priority: talking first, then the rest; a label with no room is left out. */
  function place() {
    const placed = [], out = [], now = new Map();
    const gap = 4, pad = 0.5 * R;
    const hits = (b) => [...boxes, ...placed].some((o) => b.x < o.x + o.w + gap && b.x + b.w + gap > o.x && b.y < o.y + o.h + gap && b.y + b.h + gap > o.y);
    const inside = (b) => b.x >= 2 && b.x + b.w <= W - 2 && b.y >= 2 && b.y + b.h <= ground - 4;
    asks.sort((a, b) => b.talking - a.talking);
    for (const a of asks) {
      const name = shortName(a.t);
      const w = Math.max(textWidth(name, fs, 500) + (a.more ? textWidth(` +${a.more}`, fs) : 0), textWidth(a.second, fs)) + 2;
      const h = 2 * lh;
      let spot = null;
      for (const f of [1, 0.82, 0.64, 0.46]) {
        const px = a.sx + (a.ex - a.sx) * f, py = a.sy + (a.ey - a.sy) * f;
        const sides = [
          { x: px + pad, y: py - h / 2 }, { x: px - pad - w, y: py - h / 2 },
          { x: px - w / 2, y: py - pad - h }, { x: px - w / 2, y: py + pad },
        ];
        const order = a.ux > 0.3 ? [0, 2, 3, 1] : a.ux < -0.3 ? [1, 2, 3, 0] : a.uy < 0 ? [2, 0, 1, 3] : [3, 0, 1, 2];
        for (const o of order) {
          const b = { ...sides[o], w, h };
          if (inside(b) && !hits(b)) { spot = b; break; }
        }
        if (spot) break;
      }
      if (!spot) continue; // no room: the rollover and the inspector carry it
      placed.push(spot);
      const inner = `<text x="${num(spot.x)}" y="${num(spot.y + 0.8 * lh)}" font-size="${fs}"><tspan class="name">${esc(name)}</tspan>${a.more ? `<tspan class="dim"> +${a.more}</tspan>` : ''}</text>`
        + `<text x="${num(spot.x)}" y="${num(spot.y + 1.8 * lh)}" font-size="${fs}" style="white-space:pre">${a.runs.map(([t, c]) => `<tspan${c ? ` class="${c}"` : ''}>${esc(t)}</tspan>`).join('')}</text>`;
      const key = `${a.dish.name}|${a.t.id}`;
      const html = (cls) => `<g class="label${a.talking ? '' : ' quiet'}${cls}" data-dish="${esc(a.dish.name)}" data-craft="${esc(a.t.id)}">${inner}</g>`;
      now.set(key, html);
      out.push(html(''));
    }
    // a label drawn last time with no room now fades out where it was; after a resize the band simply re-fits (§3.4.3)
    const before = lastLabels.get(cx.name);
    if (before && before.W === W && before.H === H) for (const [key, html] of before.labels) if (!now.has(key)) out.push(html(' leaving'));
    lastLabels.set(cx.name, { W, H, labels: now });
    return out.join('');
  }
}

// ------------------------------------------------------------------ the world strip (§9.3)
let worldTimer = 0;
function drawWorld() {
  const host = $('world');
  const W = host.clientWidth, H = host.clientHeight;
  if (!W || !H) return;
  const R = rootPx(), pad = 0.5 * R, fm = 0.6875 * R;
  const now = Date.now() / 1000;
  // the whole world at its true aspect, 60° S to 78° N, in the strip's height
  const mapH = H - 2 * pad, k = mapH / (138 * DEG), mapW = k * 2 * Math.PI;
  const left = isPhone() ? (W - mapW) / 2 : 1.5 * R;
  const proj = geoEquirectangular().scale(k).translate([left + mapW / 2, pad + k * 78 * DEG]).precision(0.5)
    .clipExtent([[left, pad], [left + mapW, pad + mapH]]);
  const path = geoPath(proj);
  const night = geoCircle().center(subsolar(now).map((v, i) => (i ? -v : v + 180))).radius(90)();
  const [sunx, suny] = proj(subsolar(now));
  const parts = [`<rect x="${num(left)}" y="${num(pad)}" width="${num(mapW)}" height="${num(mapH)}" style="fill:var(--h-section)"/>`];
  if (state.land) parts.push(`<path d="${path(state.land)}" style="fill:var(--h-faint)"/>`);
  parts.push(`<path d="${path(night)}" style="fill:var(--h-backdrop);fill-opacity:0.6"/>`);
  parts.push(`<circle cx="${num(sunx)}" cy="${num(suny)}" r="${num(0.25 * R)}" style="fill:none;stroke:var(--h-ink)"/>`);
  for (const cx of complexes()) {
    if (cx.lat == null) continue;
    const [x, y] = proj([cx.lon, cx.lat]);
    // Goldstone's name under its dot, Madrid's above, Canberra's to the right: clear of each other at any size
    // every offset a whole step of the 4 px grid (a quarter of the root)
    const [dx, dy, anchor] = { gdscc: [0, 1.0, 'middle'], mdscc: [0.25, -0.5, 'start'], cdscc: [0.5, 0.25, 'start'] }[cx.name];
    parts.push(`<circle cx="${num(x)}" cy="${num(y)}" r="${num(0.1875 * R)}" style="fill:var(--h-ink)"/>`
      + `<text x="${num(x + dx * R)}" y="${num(y + dy * R)}" text-anchor="${anchor}" font-size="${fm}" style="paint-order:stroke;stroke:var(--h-section);stroke-width:${num(0.25 * R)}px">${esc(cx.friendlyName)}</text>`
      + `<circle class="place" data-place="${cx.name}" cx="${num(x)}" cy="${num(y)}" r="${num(0.75 * R)}"/>`);
  }
  parts.push(`<circle class="place" data-place="sun" cx="${num(sunx)}" cy="${num(suny)}" r="${num(0.75 * R)}"/>`);
  // the compass, drawn once: the drawings below are seen from the south, 12° up
  if (!isPhone()) {
    const cxp = left + mapW + 3 * R, cyp = H / 2, rx = 1.5 * R, ry = rx * Math.sin(12 * DEG);
    parts.push(`<g aria-hidden="true"><ellipse cx="${num(cxp)}" cy="${num(cyp)}" rx="${num(rx)}" ry="${num(ry)}" style="fill:none;stroke:var(--h-dim)"/>`
      + `<line x1="${num(cxp)}" y1="${num(cyp)}" x2="${num(cxp)}" y2="${num(cyp - ry)}" style="stroke:var(--h-ink);stroke-width:1.5"/>`
      + `<text x="${num(cxp)}" y="${num(cyp - ry - 0.5 * R)}" text-anchor="middle" font-size="${fm}">N</text>`
      + `<text x="${num(cxp)}" y="${num(cyp + ry + 1.0 * R)}" text-anchor="middle" font-size="${fm}" class="dim">S</text>`
      + `<text x="${num(cxp + rx + 0.5 * R)}" y="${num(cyp + 0.25 * R)}" font-size="${fm}">E</text>`
      + `<text x="${num(cxp - rx - 0.5 * R)}" y="${num(cyp + 0.25 * R)}" text-anchor="end" font-size="${fm}" class="dim">W</text>`
      + `<text x="${num(cxp + rx + 1.5 * R)}" y="${num(cyp)}" font-size="${fm}" class="dim">Each dish below is seen from the south,</text>`
      + `<text x="${num(cxp + rx + 1.5 * R)}" y="${num(cyp + 1.0 * R)}" font-size="${fm}" class="dim">12° above the horizon: north is away, east right.</text></g>`);
  }
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`;
  clearTimeout(worldTimer);
  worldTimer = setTimeout(drawWorld, 60 * 1000); // the terminator moves a quarter of a degree a minute
}

// ------------------------------------------------------------------ photographs (§6)
const PORTRAIT_SIZES = '(max-width: 599px) calc(100vw - 2rem), 10rem'; // the column is at most 10rem wide (style.css)
const CRAFT_SIZES = '(min-width: 3840px) 640px, (min-width: 1920px) 400px, (min-width: 600px) 320px, 100vw';
const shortLicence = (p) => p.licence.text.split(',')[0];
const creditLine = (p, full = false) => `${esc(p.by)} · <a href="${p.licence.link}" rel="noopener">${esc(full ? p.licence.text : shortLicence(p))}</a> · <a href="${p.source}" rel="noopener">source</a>`;
function photo(p, ratio, sizes) {
  const set = (ext) => p.widths.map((w) => `img/${p.name}-${w}.${ext} ${w}w`).join(', ');
  return `<figure class="photo ${ratio}" style="--ph:rgb(${p.colour.join(' ')})" data-pic="${p.name}">`
    + `<button class="frame" type="button" aria-label="Open the photograph: ${esc(p.caption)}"><picture>`
    + `<source type="image/avif" srcset="${set('avif')}" sizes="${sizes}"><source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">`
    + `<img src="img/${p.name}-640.jpg" srcset="${set('jpg')}" sizes="${sizes}" width="${p.w}" height="${p.h}" alt="${esc(p.alt)}" decoding="async" style="object-position:${p.fx * 100}% ${p.fy * 100}%">`
    + `</picture></button><figcaption><span class="cap">${esc(p.caption)}</span><span class="credit">${creditLine(p)}</span></figcaption></figure>`;
}
const PICS = Object.fromEntries([...Object.values(SITES), ...Object.values(CRAFT)].map((p) => [p.name, p]));
/** Each picture fades in once decoded; one that fails keeps its colour and says so. */
function wirePhotos(root) {
  for (const img of root.querySelectorAll('.photo img:not([data-wired])')) {
    img.dataset.wired = '1';
    const fig = img.closest('.photo');
    const show = () => img.decode().then(() => img.classList.add('in')).catch(() => img.classList.add('in'));
    const fail = () => { fig.classList.add('failed'); fig.querySelector('.frame').disabled = true; };
    if (img.complete && img.naturalWidth) show();
    else if (img.complete && img.currentSrc) fail();
    else { img.addEventListener('load', show, { once: true }); img.addEventListener('error', fail, { once: true }); }
  }
}

// the lightbox (§6.6.4): grows from its slot, full colour, caption and credit beneath
let lightFrom = null;
function openLightbox(frame) {
  const p = PICS[frame.closest('.photo').dataset.pic];
  if (!p) return;
  const lb = $('lightbox'), img = lb.querySelector('img');
  lightFrom = frame;
  const jpgs = p.widths.map((w) => `img/${p.name}-${w}.jpg ${w}w`);
  if (p.w > p.widths.at(-1)) jpgs.push(`img/${p.name}.jpg ${p.w}w`);
  img.srcset = jpgs.join(', ');
  img.sizes = '90vw';
  img.src = `img/${p.name}-${p.widths.at(-1)}.jpg`;
  img.alt = p.alt;
  lb.querySelector('.lb-caption').textContent = p.caption;
  lb.querySelector('.lb-credit').innerHTML = `Photo: ${creditLine(p, true)}`;
  lb.hidden = false;
  const capH = lb.querySelector('figcaption').offsetHeight + 0.75 * rootPx();
  const fit = Math.min((innerWidth * 0.9) / p.w, (innerHeight * 0.86 - capH) / p.h, 1); // never larger than the master's own pixels
  img.style.width = `${Math.round(p.w * fit)}px`;
  img.style.height = `${Math.round(p.h * fit)}px`;
  const to = img.getBoundingClientRect(), from = frame.getBoundingClientRect();
  const k = Math.max(from.width / to.width, from.height / to.height);
  img.style.transition = 'none';
  img.style.transform = `translate(${from.left + from.width / 2 - (to.left + (to.width * k) / 2)}px, ${from.top + from.height / 2 - (to.top + (to.height * k) / 2)}px) scale(${k})`;
  img.getBoundingClientRect();
  img.style.transition = '';
  requestAnimationFrame(() => { lb.classList.add('on'); img.style.transform = 'none'; });
  lb.tabIndex = -1;
  lb.focus({ preventScroll: true });
}
function closeLightbox() {
  const lb = $('lightbox');
  if (lb.hidden) return;
  const img = lb.querySelector('img');
  if (lightFrom?.isConnected) {
    const to = img.getBoundingClientRect(), from = lightFrom.getBoundingClientRect();
    const k = Math.max(from.width / to.width, from.height / to.height);
    img.style.transform = `translate(${from.left + from.width / 2 - (to.left + (to.width * k) / 2)}px, ${from.top + from.height / 2 - (to.top + (to.height * k) / 2)}px) scale(${k})`;
  }
  lb.classList.remove('on');
  setTimeout(() => { lb.hidden = true; img.style.transform = ''; }, reduced() ? 0 : 280);
  lightFrom?.focus?.({ preventScroll: true });
  lightFrom = null;
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
{
  const lb = $('lightbox');
  let down = null;
  lb.addEventListener('pointerdown', (e) => { down = { y: e.clientY }; });
  lb.addEventListener('pointerup', (e) => { if (down && e.clientY - down.y > 60) closeLightbox(); });
  lb.addEventListener('click', (e) => { if (!e.target.closest('a')) closeLightbox(); });
}

// ------------------------------------------------------------------ the bands
function buildBands() {
  const box = document.createElement('div');
  box.className = 'complexes';
  box.id = 'complexes';
  box.innerHTML = ORDER.map((name, i) => {
    const pic = SITES[name];
    return `<section class="complex" id="c-${name}" data-complex="${name}">
      <div class="portrait">${pic ? photo(pic, 'r32', PORTRAIT_SIZES, i === 0) : ''}</div>
      <div class="words">
        <h2><span class="name"></span><span class="local"></span></h2>
        <div class="when"></div><div class="sky"></div><div class="count"></div>
        ${pic ? `<div class="credit-lines photo"><span class="cap">${esc(pic.caption)}</span><span class="credit">${creditLine(pic)}</span></div>` : ''}
      </div>
      <div class="drawing"><div class="strip-snaps"></div></div>
    </section>`;
  }).join('');
  $('stage').append(box);
  wirePhotos(box);
}

let renderQueued = false;
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderStage(); });
}
function renderStage() {
  const list = complexes();
  const stale = freshness('dsn').state !== 'fresh';
  $('stage').classList.toggle('stale', stale);
  for (const cx of list) {
    const section = $(`c-${cx.name}`);
    section.classList.toggle('absent', !state.data.dsn);
    const box = section.querySelector('.drawing');
    const n = Math.max(1, cx.dishes.length);
    let W = box.clientWidth, H = box.clientHeight, slot = W / n, x0 = 0;
    if (isPhone()) {
      slot = Math.round(W * 0.56);
      x0 = Math.round((W - slot) / 2);
      const snaps = box.querySelector('.strip-snaps');
      if (snaps.children.length !== n) snaps.innerHTML = cx.dishes.map(() => '<span></span>').join('');
      snaps.style.width = `${n * slot + 2 * x0}px`;
      snaps.style.paddingLeft = `${x0}px`;
      [...snaps.children].forEach((sp) => { sp.style.width = `${slot}px`; });
      W = n * slot + 2 * x0;
    }
    if (W < 40 || H < 40) continue;
    const old = box.querySelector('svg');
    const html = drawComplex(cx, W, H, slot, x0);
    if (old) old.outerHTML = html; else box.insertAdjacentHTML('beforeend', html);
  }
  applySelection(false);
  renderWords();
}

function renderWords() {
  const now = Date.now() / 1000;
  for (const cx of complexes()) {
    const section = $(`c-${cx.name}`);
    if (!section) continue;
    const t = localTime(ZONE[cx.name], now);
    const day = daylight(cx.lat, cx.lon, now);
    const talking = cx.dishes.filter((d) => d.status === 'talking').length;
    set(section.querySelector('.name'), cx.friendlyName);
    set(section.querySelector('.local'), t.time);
    set(section.querySelector('.when'), `${t.date} · ${t.offset}`);
    section.querySelector('.sky').innerHTML = day ? `<b>${day.word}</b> · the Sun ${Math.abs(day.e).toFixed(0)}° ${day.e >= 0 ? 'up' : 'down'}` : 'the complex’s place is not known';
    set(section.querySelector('.count'), state.data.dsn ? `${talking} of ${cx.dishes.length} dishes talking` : `${cx.dishes.length} dishes · not heard yet`);
  }
}
const set = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };

// ------------------------------------------------------------------ selection and hover (§8.2, §8.3)
function findDish(name) {
  for (const cx of complexes()) for (const d of cx.dishes) if (d.name === name) return { cx, dish: d };
  return null;
}
function applySelection(announce = true) {
  const box = $('complexes');
  if (!box) return;
  box.classList.toggle('has-sel', !!state.sel);
  for (const el of box.querySelectorAll('[data-dish]')) {
    el.classList.toggle('sel', el.dataset.dish === state.sel);
    el.classList.toggle('hover', el.dataset.dish === state.hover && el.classList.contains('dish'));
  }
  layout();
  renderInspector();
  setCaption();
  if (announce) {
    const f = findDish(state.sel);
    const t = f && primary(f.dish, state.craft);
    $('live').textContent = f ? `Held ${f.dish.label}, ${f.cx.friendlyName}${t ? `: ${craftName(t.name, t.id)}` : ''}.` : '';
  }
}
function choose(dish, craft) {
  const q = new URLSearchParams({ dish });
  if (craft) q.set('craft', craft);
  if (location.hash.slice(1) === q.toString()) return;
  location.hash = q.toString();
}
function release() {
  if (!state.sel) return;
  history.pushState(null, '', location.pathname + location.search);
  readHash();
}
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  state.sel = q.get('dish') || null;
  state.craft = q.get('craft');
  applySelection();
}

const roll = makeRollover($('stageWrap'));
function anchorOf(el, touch = false) {
  const host = $('stageWrap').getBoundingClientRect();
  const r = (el.querySelector('.hit') || el).getBoundingClientRect();
  return { x: r.left + r.width / 2 - host.left, y: r.top + r.height / 2 - host.top, r: Math.min(r.width, r.height) / 2, touch };
}
function hoverOn(el, touch = false) {
  const name = el.dataset.dish;
  const f = findDish(name);
  if (!f) return;
  const craft = el.dataset.craft || null;
  state.hover = name;
  for (const d of $('complexes').querySelectorAll('.dish')) d.classList.toggle('hover', d.dataset.dish === name);
  const anchor = anchorOf(el, touch);
  if (el.classList.contains('beam')) anchor.r = 0;
  roll.show(anchor, craft ? craftRollover(f, craft) : dishRollover(f), `${name}|${craft || ''}`);
}
/** A place on the world strip: a complex's local time and sky, or the Sun's overhead point. */
function placeOn(el, touch = false) {
  const now = Date.now() / 1000, where = el.dataset.place;
  const ll = (lat, lon) => `${Math.abs(lat).toFixed(0)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}° ${lon >= 0 ? 'E' : 'W'}`;
  let c;
  if (where === 'sun') {
    const [lon, lat] = subsolar(now);
    c = { title: 'The Sun overhead', rows: [['Place', ll(lat, lon)]], note: 'The ring is where the Sun stands straight up now; the shade is night.' };
  } else {
    const cx = complexes().find((x) => x.name === where);
    if (!cx) return;
    const t = localTime(ZONE[cx.name], now), day = daylight(cx.lat, cx.lon, now);
    const talking = cx.dishes.filter((d) => d.status === 'talking').length;
    c = { title: cx.friendlyName, hero: vu(t.time, ''), rows: [['Date', `${esc(t.date)} · ${esc(t.offset)}`], ['Sky', day ? `${day.word} · the Sun ${Math.abs(day.e).toFixed(0)}° ${day.e >= 0 ? 'up' : 'down'}` : 'not known'], ['Place', ll(cx.lat, cx.lon)], ['Dishes', state.data.dsn ? `${talking} of ${cx.dishes.length} talking` : `${cx.dishes.length}, not heard yet`]] };
  }
  roll.show({ ...anchorOf(el, touch), r: 4 }, c, `place|${where}`);
}
function hoverOff() {
  state.hover = null;
  for (const d of $('complexes')?.querySelectorAll('.dish.hover') || []) d.classList.remove('hover');
  roll.hide();
}

function dishRollover({ cx, dish }) {
  const t = primary(dish);
  const rows = [['Pointing', dish.pose ? `az ${dish.live.az.toFixed(0)}° · el ${dish.live.el.toFixed(0)}°` : 'not reported']];
  rows.push(['State', esc(STATUS[dish.status])]);
  if (dish.live?.activity && dish.status !== 'talking') rows.push(['Doing', esc(dish.live.activity)]);
  if (t) rows.push(['Craft', esc(craftName(t.name, t.id)) + (dish.targets.length > 1 ? ` <span class="u">and ${dish.targets.length - 1} more</span>` : '')]);
  const down = t?.active.find((sg) => sg.dir === 'down');
  const hero = down?.rate ? `↓ ${vu(...sky.rate(down.rate).split(' '))}` : vu(dish.size || '—', dish.size ? 'm' : '');
  const note = !dish.pose
    ? (dish.status === 'absent' ? 'DSN Now has not been heard, so no dish is turned.' : 'Not in DSN Now’s live state, so its pointing is not reported: its bowl is drawn at rest, dashed.')
    : `Turned to the pointing DSN Now reports, seen from the south: ${dishShape(34, dish.live.az * DEG, dish.live.el * DEG).facing ? 'its bowl faces you' : 'its back faces you'}.`;
  const f = freshness('dsn');
  return { title: `${dish.label} · ${cx.friendlyName}`, hero, rows, note, fresh: f.state === 'fresh' ? null : `${f.words}${f.state === 'stale' ? ' · stale' : ''}` };
}
function craftRollover({ cx, dish }, craftId) {
  const t = dish.targets.find((x) => String(x.id) === String(craftId)) || primary(dish);
  const rows = [];
  const range = t.downRange || t.upRange;
  if (range > 0) rows.push(['Distance', distanceVU(range)]); // DSN Now writes -1 for a range it does not give
  for (const sg of t.active) rows.push([sg.dir === 'down' ? '↓ Down' : '↑ Up', `${esc(sg.band)} band · ${sg.dir === 'down' ? (sg.rate ? vu(...sky.rate(sg.rate).split(' ')) : 'carrier') : sg.power ? vu(sg.power, 'kW') : 'sent'}`]);
  rows.push(['Dish', `${esc(dish.label)}, ${esc(cx.friendlyName)}`]);
  const down = t.active.find((sg) => sg.dir === 'down' && sg.rate);
  const note = down
    ? `${rateSay(down.rate)} Its pulses run one a second for each tenfold of the rate.`
    : t.active.length ? 'A signal with no rate given is drawn as a steady line.' : 'Assigned to this dish, but no signal is flowing: a dotted line.';
  const f = freshness('dsn');
  const pic = CRAFT[String(t.id)];
  const thumb = pic ? `<span class="r-thumb"><picture><source type="image/avif" srcset="img/${pic.name}-320.avif"><source type="image/webp" srcset="img/${pic.name}-320.webp"><img src="img/${pic.name}-320.jpg" width="48" height="48" alt="" decoding="async" style="object-position:${pic.fx * 100}% ${pic.fy * 100}%"></picture></span>` : '';
  const light = t.rtlt > 0 ? vu(...splitTime(sky.lightTime(t.rtlt / 2))) : '';
  return {
    title: craftName(t.name, t.id),
    hero: thumb + light || null,
    rows, note,
    fresh: f.state === 'fresh' ? null : `${f.words}${f.state === 'stale' ? ' · stale' : ''}`,
  };
}
const splitTime = (s) => [s, 'of light, one way'];
function distanceVU(km) {
  if (km > 0.05 * sky.AU) return vu(Number((km / sky.AU).toPrecision(3)), 'AU');
  if (km > 1e6) return vu(Number((km / 1e6).toPrecision(3)), 'million km');
  return vu(figures(km), 'km');
}

// ------------------------------------------------------------------ the inspector
let inspectorKey = '';
function renderInspector() {
  const f = findDish(state.sel);
  const key = f ? `${state.sel}|${state.craft}|${state.data.dsn?.time}|${state.data.positions?.fetchedAt}|${document.documentElement.dataset.obcTheme}` : '';
  if (key === inspectorKey) return;
  const wasOpen = !!inspectorKey;
  inspectorKey = key;
  const body = $('inspectorBody');
  if (!f) return;
  const fill = () => { body.innerHTML = inspectorHTML(f); wirePhotos(body); body.classList.remove('out'); };
  if (wasOpen && !reduced()) { body.classList.add('out'); setTimeout(fill, 110); } else fill();
}
function inspectorHTML({ cx, dish }) {
  const rows = [
    ['Pointing', dish.pose ? `azimuth ${dish.live.az.toFixed(0)}°, elevation ${dish.live.el.toFixed(0)}°` : 'not reported'],
    ['State', STATUS[dish.status]],
  ];
  if (dish.live?.activity) rows.push(['Doing', dish.live.activity]);
  const bands = [...new Set(dish.targets.flatMap((t) => t.signals.map((sg) => sg.band)))];
  if (dish.size && bands.length) rows.push(['Beamwidth', bands.map((b) => { const w = beamwidth(dish.size, b); return w ? `${b} ${w.toFixed(3)}°` : `${b} not known`; }).join(', ')]);
  let html = `<h2 class="i-title">${esc(dish.label)}</h2><p class="i-what">${esc(cx.friendlyName)} · ${esc(sizeWords(dish))} across</p>`
    + `<dl class="i-rows">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  html += `<p class="i-sub">To scale</p>${scaleFigure(dish.size)}`;
  const t = primary(dish, state.craft);
  if (t) html += craftHTML(t, dish, cx);
  const others = dish.targets.filter((x) => x !== t);
  if (others.length) html += `<p class="i-sub">Also assigned to this dish</p><ul class="i-others">${others.map((o) => `<li><button type="button" data-dish="${esc(dish.name)}" data-craft="${esc(o.id)}">${esc(craftName(o.name, o.id))}</button></li>`).join('')}</ul>`;
  return html;
}
function craftHTML(t, dish, cx) {
  const id = String(t.id);
  const name = craftName(t.name, t.id);
  const pic = CRAFT[id];
  let html = `<section class="i-craft"><h3>${esc(name)} <span class="u">${esc(t.name)}</span></h3>`;
  if (pic) html += photo(pic, 'r45', CRAFT_SIZES, true);
  const rows = [];
  for (const sg of t.signals) {
    const what = !sg.active ? `${sg.band} band · off`
      : sg.dir === 'down' ? `${sg.band} band · ${sg.type === 'carrier' || !sg.rate ? 'carrier only' : sky.rate(sg.rate)}${sg.power != null ? ` · ${MINUS(sg.power)} dBm` : ''}`
        : `${sg.band} band${sg.power ? ` · ${sg.power} kW sent` : ''}`;
    rows.push([sg.dir === 'down' ? '↓ Down' : '↑ Up', esc(what)]);
  }
  const range = t.downRange || t.upRange;
  rows.push(['Range', range > 0 ? `${distanceVU(range)}${range > 0.05 * sky.AU ? ` <span class="u">· ${esc(figures(range))} km</span>` : ''}` : 'not given']);
  rows.push(['Light, one way', t.rtlt > 0 ? esc(sky.lightTime(t.rtlt / 2, true)) : 'not given']);
  html += `<dl class="i-rows">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const down = t.active.find((sg) => sg.dir === 'down');
  const words = down?.power != null && down.power < 0 ? powerSay(down.power) : null;
  if (words) html += `<p class="i-say">It arrives at ${esc(words)}: computed from the reported ${esc(MINUS(down.power))} dBm.</p>`;
  if (down?.rate) html += `<p class="i-say">${esc(rateSay(down.rate))}</p>`;
  if (dish.pose) {
    const check = pointingCheck(dish, t, cx);
    const narrowest = Math.min(...t.signals.map((sg) => beamwidth(dish.size, sg.band)).filter((w) => w));
    html += `<p class="i-note">${check.deg != null ? `The dish points ${check.deg.toFixed(1)}° from where Horizons puts it; its beam is ${isFinite(narrowest) ? `${narrowest.toFixed(3)}°` : 'narrow'} wide, so the check is only as fine as the whole-degree pointing.` : `No pointing check: ${esc(check.why)}.`}</p>`;
  }
  if (t.rtlt > 0) html += `<p class="i-sub">Light from it, on a scale of tenfolds</p>${distanceStrip(t.rtlt / 2, name)}`;
  const body = state.data.positions?.bodies?.[id];
  html += body
    ? `<a class="go" href="../solar-system/#c=${encodeURIComponent(id)}">See ${esc(name)} in the solar system →</a>`
    : `<p class="i-note">Not on the solar system page: Horizons does not place it.</p>`;
  return `${html}</section>`;
}

/** The scale figure (§9.3): a person, 1.8 m, beside a 34 m and a 70 m dish, drawn from the same model as the stage. */
function scaleFigure(size) {
  const W = 288, H = 132, ground = 116, s = 1.45;
  const part = (D, x0, on) => {
    const shape = dishShape(D, 0, 90 * DEG);
    const fill = on ? 'var(--h-dim)' : 'var(--h-faint)';
    return shape.items.filter((it) => !['leg', 'rib', 'feed'].includes(it.kind))
      .map((it) => `<path d="M${it.pts.map((p) => `${num(x0 + p[0] * s)} ${num(ground - p[1] * s)}`).join(' L')} Z" style="fill:${fill};stroke:${fill};stroke-width:0.5"/>`).join('');
  };
  const px = 252;
  return `<svg class="aid" viewBox="0 0 ${W} ${H}" role="img" aria-label="To scale: a person, 1.8 m, beside a 34 m and a 70 m dish">`
    + part(70, 70, size === 70) + part(34, 190, size === 34)
    + `<line x1="0" x2="${W}" y1="${ground}" y2="${ground}" style="stroke:var(--h-divider)"/>`
    + `<line x1="${px}" x2="${px}" y1="${ground}" y2="${num(ground - 1.8 * s)}" style="stroke:var(--h-ink);stroke-width:1.5"/>`
    + `<text x="70" y="${ground + 13}" text-anchor="middle" class="${size === 70 ? '' : 'dim'}">70 m</text>`
    + `<text x="190" y="${ground + 13}" text-anchor="middle" class="${size === 34 ? '' : 'dim'}">34 m</text>`
    + `<text x="${px}" y="${ground + 13}" text-anchor="middle" class="dim">a person</text></svg>`;
}

/** The distance strip (§9.3): Earth to the craft, with the light-time rings as ticks, ten-fold steps evenly spaced. */
function distanceStrip(seconds, name) {
  const W = 288, H = 44, l = 6, r = W - 6, y = 18;
  const lo = Math.log10(0.5), hi = Math.log10(2 * 86400);
  const x = (t) => l + ((Math.log10(Math.max(0.5, t)) - lo) / (hi - lo)) * (r - l);
  const ticks = [[1, '1 s'], [60, '1 min'], [600, '10 min'], [3600, '1 h'], [36000, '10 h'], [86400, '1 day']];
  const cx = x(seconds);
  return `<svg class="aid" viewBox="0 0 ${W} ${H}" role="img" aria-label="Light from ${esc(name)} takes ${esc(sky.lightTime(seconds))}">`
    + `<line x1="${l}" x2="${r}" y1="${y}" y2="${y}" style="stroke:var(--h-faint)"/>`
    + ticks.map(([t, w]) => `<line x1="${num(x(t))}" x2="${num(x(t))}" y1="${y - 4}" y2="${y + 4}" style="stroke:var(--h-faint)"/><text x="${num(x(t))}" y="${y + 18}" text-anchor="middle" class="dim">${w}</text>`).join('')
    + `<circle cx="${l}" cy="${y}" r="3" style="fill:var(--h-ink)"/><text x="${l}" y="${y - 8}" class="dim">Earth</text>`
    + `<line x1="${l}" x2="${num(cx)}" y1="${y}" y2="${y}" style="stroke:var(--h-ink);stroke-width:1.5"/>`
    + `<rect x="${num(cx - 3)}" y="${y - 3}" width="6" height="6" style="fill:none;stroke:var(--h-ink);stroke-width:1.5"/>`
    + `<text x="${num(Math.min(r, Math.max(l + 40, cx)))}" y="${y - 8}" text-anchor="${cx > r - 40 ? 'end' : 'middle'}">${esc(name)}</text></svg>`;
}

// ------------------------------------------------------------------ the caption, freshness and banner
const cap = makeCaption($('stageWrap'));
let visibleComplex = null;
// a sentence may carry its age as {ago}: the house caption ticks it in place and crossfades only when the words change
function setCaption() { const [text, ago = ''] = [].concat(captionText()); cap.set(text, ago); }
function captionText() {
  const dsn = state.data.dsn;
  if (!dsn) return state.failed.dsn ? 'DSN Now has not been heard, so no dish is drawn turned.' : 'Listening for the Deep Space Network…';
  const f = freshness('dsn');
  const all = complexes();
  const sel = findDish(state.sel);
  if (sel) {
    const { dish } = sel;
    const t = primary(dish, state.craft);
    if (t && state.craft) {
      return t.rtlt > 0 ? `${craftName(t.name, t.id)}. What it says now, we hear in ${sky.lightTime(t.rtlt / 2)}.` : `${craftName(t.name, t.id)}, at ${dish.label}.`;
    }
    const head = `${dish.label}, ${dish.size || 'unknown'} m across`;
    if (!t) return `${head}, ${dish.status === 'idle' || dish.status === 'unlisted' ? 'idle' : STATUS[dish.status]}.`;
    const down = t.active.find((sg) => sg.dir === 'down'), up = t.active.find((sg) => sg.dir === 'up');
    const verb = down && up ? 'talking with' : down ? 'listening to' : up ? 'sending to' : 'assigned to';
    return `${head}, ${verb} ${shortName(t)}${down?.rate ? ` at ${sky.rate(down.rate)}` : ''}.`;
  }
  if (isPhone() && visibleComplex) {
    const cx = all.find((c) => c.name === visibleComplex);
    const day = daylight(cx.lat, cx.lon, Date.now() / 1000);
    const n = cx.dishes.filter((d) => d.status === 'talking').length;
    return `${n} of ${cx.dishes.length} talking${day ? `; the Sun ${Math.abs(day.e).toFixed(0)}° ${day.e >= 0 ? 'up' : 'down'}` : ''}.`;
  }
  const dishes = all.flatMap((c) => c.dishes);
  const n = dishes.filter((d) => d.status === 'talking').length;
  if (f.state === 'stale') return [`As last heard, {ago}: ${n} of ${dishes.length} dishes were talking.`, age(f.age)];
  return `Three complexes a third of the world apart: ${n} of ${dishes.length} dishes talking.`;
}
function renderFreshness() {
  const now = Date.now() / 1000;
  const not = ['dsn', 'positions', 'sites'].map((n) => freshness(n, now)).filter((f) => f.state !== 'fresh');
  const groups = new Map();
  for (const f of not) {
    const tail = f.words.replace(/^(DSN Now’s sites|DSN Now|Horizons) /, '');
    groups.set(tail + f.state, { tail: tail + (f.state === 'stale' ? ' · stale' : ''), names: [...(groups.get(tail + f.state)?.names || []), f.words.slice(0, f.words.length - tail.length - 1)] });
  }
  $('fresh').textContent = not.length ? [...groups.values()].map((g) => `${g.names.join(' and ')} ${g.tail}`).join(' · ') : `all fresh · ${utc(now, true)} UTC`;
  const failed = Object.entries(state.failed);
  const banner = failed.map(([name, f]) => `${NAMES[name]} did not load at ${utc(f.at, true)} UTC (${f.why}). ${state.data[name] ? 'Showing what was last heard.' : name === 'dsn' ? 'No dish can be drawn turned until it does.' : ''}`);
  $('banner').hidden = !banner.length;
  $('banner').textContent = banner.join(' ');
}
function second() {
  const now = Date.now() / 1000;
  $('clock').textContent = utc(now);
  renderWords();
  renderFreshness();
  setCaption();
  // the tab carries the page's one live fact: the farthest craft talking now
  const far = complexes().flatMap((c) => c.dishes).flatMap((d) => d.targets.filter((t) => t.active.length && t.rtlt > 0)).sort((a, b) => b.rtlt - a.rtlt)[0];
  document.title = far ? `${craftName(far.name, far.id)} · ${sky.lightTime(far.rtlt / 2)} · the Deep Space Network` : 'The Deep Space Network, now';
  const stale = freshness('dsn', now).state !== 'fresh';
  if (stale !== $('stage').classList.contains('stale')) queueRender();
}

// ------------------------------------------------------------------ layout (§3.3, §3.4)
function layout() {
  const w = innerWidth, app = $('app');
  app.classList.toggle('wall', isWall());
  document.body.className = `obc-component-size-${w >= 3840 ? 'xl' : w >= 2560 ? 'large' : w >= 1920 ? 'medium' : 'regular'}`;
  app.classList.toggle('inspector-docked', w >= 1024 && !isWall()); // the wall docks nothing (§3.4)
  app.classList.toggle('inspector-open', !!findDish(state.sel));
  $('topbar').setAttribute('pagename', w < 600 ? 'The Deep Space Network' : '');
}

// ------------------------------------------------------------------ input
const stage = $('stage');
let lastPointer = 'mouse';
stage.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; }, true);
stage.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  const place = e.target.closest('.place');
  if (place) { placeOn(place); return; }
  const el = e.target.closest('.dish, .label, .beam');
  if (el) hoverOn(el);
});
stage.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'touch') return;
  const el = e.target.closest('.dish, .label, .beam, .place');
  if (el && !el.contains(e.relatedTarget)) hoverOff();
});
stage.addEventListener('click', (e) => {
  const frame = e.target.closest('.photo .frame');
  if (frame) { if (!frame.closest('.failed')) openLightbox(frame); return; }
  if (e.target.closest('a')) return;
  const place = e.target.closest('.place');
  if (place) { if (lastPointer === 'touch') placeOn(place, true); return; }
  const el = e.target.closest('.dish, .label, .beam');
  if (!el) { hoverOff(); release(); return; }
  // touch: the first tap is the hover, the second holds (§8.4.1)
  const key = `${el.dataset.dish}|${el.dataset.craft || ''}`;
  if (lastPointer === 'touch' && roll.key !== key && state.sel !== el.dataset.dish) { hoverOn(el, true); return; }
  roll.hide(true);
  choose(el.dataset.dish, el.dataset.craft);
});
stage.addEventListener('focusin', (e) => { const el = e.target.closest('.dish'); if (el) hoverOn(el); });
stage.addEventListener('focusout', (e) => { if (e.target.closest('.dish')) hoverOff(); });
stage.addEventListener('keydown', (e) => {
  const el = e.target.closest('.dish');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(el.dataset.dish); }
  if (e.key === ']' || e.key === '[') {
    const all = [...stage.querySelectorAll('.dish')];
    const i = all.indexOf(el);
    const next = all[(i + (e.key === ']' ? 1 : -1) + all.length) % all.length];
    next?.focus();
  }
});
$('inspector').addEventListener('click', (e) => {
  const frame = e.target.closest('.photo .frame');
  if (frame) { if (!frame.closest('.failed')) openLightbox(frame); return; }
  const b = e.target.closest('button[data-craft]');
  if (b) choose(b.dataset.dish, b.dataset.craft);
});
$('closeInspector').addEventListener('click', () => release());
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('lightbox').hidden) { closeLightbox(); e.stopImmediatePropagation(); return; }
  if (docs.open) return;
  if (state.sel) release();
});

// ------------------------------------------------------------------ the docs drawer (§9.4)
let registry = null;
fetch('../sources.json').then((r) => r.json()).then((j) => { registry = j; }).catch(() => {});
const docs = makeDrawer(() => {
  const lines = (registry?.sources || []).filter((l) => l.pages.includes('dsn'));
  const heard = { 'dsn-now': freshness('dsn'), horizons: freshness('positions'), 'dsn-config': freshness('sites') };
  const sample = (svg) => `<svg class="sample" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  const pics = [...new Set([...Object.values(SITES), ...Object.values(CRAFT)])];
  return `<h2 id="docs-what">The Deep Space Network, every dish, now</h2>
  <p>NASA’s three listening stations, at Goldstone in California, near Madrid and near Canberra, a third of the world apart so that one of them always faces any spacecraft. Each dish is drawn at its size and turned to the pointing DSN Now reports, with the craft it is talking to.</p>
  <h3 id="docs-read">How to read it</h3>
  <ul>
  <li>${sample('<path d="M3 14 Q12 2 21 14 Z" fill="var(--h-ink)"/><line x1="12" y1="10" x2="12" y2="4" stroke="var(--h-dim)"/>')}A bowl that faces you: lit inside, its ribs, feed legs and feed in front, its mount behind.</li>
  <li>${sample('<path d="M3 10 Q12 22 21 10 Z" fill="var(--h-dim)"/><path d="M10 12 L9 22 H15 L14 12 Z" fill="var(--h-faint)"/>')}A back that faces you: dark, with its mount in front. The dish points away.</li>
  <li>${sample('<line x1="2" y1="20" x2="22" y2="4" stroke="var(--h-live)" stroke-width="1.5"/><path d="M9 11 L12 12 L11 15" fill="none" stroke="var(--h-live)"/>')}Down from the craft: the beam in the accent, its chevron and pulses running toward the dish. Up from the dish is the same line in ink, running out. Pulses run one a second for each tenfold of the data rate (40 b/s gives 1.6 a second, 4 Mb/s 6.6); their speed along the line is the same for every link and means nothing.</li>
  <li>${sample('<line x1="2" y1="20" x2="22" y2="4" stroke="var(--h-faint)" stroke-dasharray="2 4"/>')}A dish assigned to a craft with no signal flowing. A signal with no rate given is a steady line.</li>
  <li>${sample('<line x1="2" y1="20" x2="22" y2="4" stroke="var(--h-dim)" stroke-width="1.5" stroke-dasharray="2 3"/>')}Stale: when DSN Now has not been heard for 16 minutes, the beams go dashed in the dim colour and the pulses stop. The picture is what was last heard.</li>
  <li>The world strip shows night as shade, the Sun’s overhead point as a ring and the three complexes as dots.</li>
  </ul>
  <h3 id="docs-sources">Sources</h3>
  <table><tr><th>Source</th><th>Gives</th><th>Asked</th><th>Last heard</th></tr>
  ${lines.map((l) => `<tr><td>${esc(l.credit.text)}</td><td>${esc(l.name)}</td><td>${l.kind === 'polled' ? `by the site’s job, at most every ${dur(l.cadence)}` : 'by your browser'}</td><td>${esc(heard[l.id]?.words.replace(/^.*?(last heard|did not load|not heard yet)/, '$1') || '—')}</td></tr>`).join('')}
  <tr><td>Natural Earth via world-atlas</td><td>the land in the world strip</td><td>kept on this site</td><td>—</td></tr></table>
  <h3 id="docs-method">Method and limits</h3>
  <p><b>Pointing.</b> Each dish is turned to the azimuth and elevation DSN Now reports, in whole degrees, and seen from the south and 12° above the horizon, orthographic. A dish the feed does not list is idle and its pointing is not reported, so its bowl is drawn at rest as a dashed outline, with the words “pointing not reported”.</p>
  <p><b>Beams.</b> Each beam leaves its dish’s centre along the boresight, drawn in the same view as the dish, so the bowl’s axis and the beam are one line. Every beam has the same length in three dimensions: one pointing at you is short and fades, one across the view is long. A beam is cut where it would leave its band. The craft is named at the beam’s end; it is not at that place on the page.</p>
  <p><b>Beamwidth.</b> Computed, about 70 λ/D degrees, with λ from the band (S 2.3, X 8.4, Ka 32 GHz): 0.036° for a 70 m dish at X band and 0.074° for a 34 m. At the drawn length that is a hairline, so the beam is a line, not a cone.</p>
  <p><b>Range and light.</b> Range is DSN Now’s, to three figures. One-way light-time is half its round-trip light-time. The pointing check takes the craft’s place from JPL Horizons at the DSN file’s own time and measures the angle between it and the dish’s reported pointing; whole-degree pointing alone allows up to about 0.7°.</p>
  <p><b>Power and rate in words.</b> The received power is turned from dBm into watts and said as tenfolds; the data rate is compared with a sentence, a page, a photograph or an hour of video. Both are computed here, not reported.</p>
  <p><b>Day and night.</b> The Sun’s elevation at each complex now, from the Astronomical Almanac’s low-precision formula; twilight is the Sun between 0.8° and 6° below the horizon.</p>
  <h3 id="docs-pictures">Pictures</h3>
  <p class="dim">Each photograph was downloaded once and is kept on this site with smaller copies made from it. None of the spacecraft has been photographed where it is now: every picture was taken on the ground before launch.</p>
  <ul>${pics.map((p) => `<li>${esc(p.caption)} Photo: ${creditLine(p, true)}.</li>`).join('')}${Object.values(NO_PHOTO).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
  <h3 id="docs-keys">Keys and gestures</h3>
  <ul><li>Point to learn, click to hold, click empty space to let go. On a touch screen, tap once to learn and again to hold; on a phone, scroll down for the next complex and sideways along its dishes.</li>
  <li><kbd>Tab</kbd> to a dish, <kbd>[</kbd> and <kbd>]</kbd> to step between dishes, <kbd>Enter</kbd> holds one, <kbd>Esc</kbd> lets go.</li>
  <li>Click a photograph, or <kbd>Enter</kbd> on it, to see it large; <kbd>Esc</kbd>, a click or a swipe down puts it back.</li>
  <li><kbd>c</kbd> puts the caption away; <kbd>?</kbd> opens this.</li></ul>
  <h3 id="docs-credits">Credits</h3>
  <p class="dim">${$('credits').innerHTML}</p>
  <h3 id="docs-pages">The other pages</h3>
  <ul><li><a href="../solar-system/">The solar system, from the planet out to Voyager 1</a></li><li><a href="../weather-above/">The weather above the weather</a></li><li><a href="../internet-weather/">The internet weather</a></li></ul>`;
}, { onToggle: (open) => $('docsButton').setAttribute('aria-expanded', String(open)) });

// ------------------------------------------------------------------ the bar, then start
async function loadOpenBridge() {
  try { await import(`${OB}components/top-bar/top-bar.js`); } catch (error) { state.obError = error.message; }
}
$('topbar').addEventListener('menu-button-clicked', () => docs.toggle());
$('topbar').addEventListener('dimming-button-clicked', () => {
  const next = PALETTES[(PALETTES.indexOf(document.documentElement.dataset.obcTheme) + 1) % PALETTES.length];
  palette(next);
  readColours();
  renderStage();
  drawWorld();
});
$('docsButton').addEventListener('click', () => docs.toggle());

async function loadLand() {
  try {
    const topo = await (await fetch(LAND)).json();
    state.land = feature(topo, topo.objects.land);
  } catch { state.land = null; }
  drawWorld();
}

async function start() {
  palette();
  readColours();
  layout();
  buildBands();
  loadOpenBridge();
  loadLand();
  setCaption();
  await loadAll();
  readHash();
  addEventListener('hashchange', readHash);
  addEventListener('popstate', readHash);
  renderStage();
  drawWorld();
  new ResizeObserver(() => { queueRender(); drawWorld(); }).observe($('stage'));
  for (const d of document.querySelectorAll('.complex .drawing')) new ResizeObserver(queueRender).observe(d);
  addEventListener('resize', layout);
  // on a phone the caption speaks of the complex on screen
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { visibleComplex = e.target.dataset.complex; setCaption(); }
  }, { root: $('complexes'), threshold: 0.6 });
  for (const s of document.querySelectorAll('.complex')) io.observe(s);
  second();
  setInterval(second, 1000);
  // the job's files, not the sources: they change every 8 minutes at most
  setInterval(async () => { await loadAll(); renderStage(); renderInspector(); }, 5 * 60 * 1000);
  addEventListener('load', () => { readColours(); queueRender(); });
  document.fonts?.ready.then(queueRender);
}
start();
