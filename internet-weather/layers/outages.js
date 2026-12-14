// Outages: IODA's signals per country, read from the scheduled job's
// outages.json. Each country is drawn by how far its signals sit below its
// own last 24 hours: it sinks toward darkness by that amount (lightness only), and
// while it is dark its outline appears in the warm accent, its name is
// written on it, and a low bell with its own fixed pitch is held.
//
// Freshness is the age of IODA's data, not of the job's file: IODA runs 20
// to 40 minutes behind and the job reads it every 30 minutes.

import { readJobFile } from '../data.js';
import { SECOND, MINUTE, HOUR, Freshness } from '../layers.js';
import { bell, bellHz } from '../instruments.js';
import * as say from '../caption.js';

// How much each signal's fall counts. The darknet (unsolicited traffic reaching
// a telescope) is background noise whose dip is not an outage, and for small
// countries it counts few sources and swings by chance: it weighs below BGP
// and active probing, only a large fall is read, and it is never read alone.
export const SIGNALS = Object.freeze({
  bgp: { word: 'BGP', weight: 1, noticeable: 0.05 },
  'ping-slash24': { word: 'probing', weight: 1, noticeable: 0.05 },
  'merit-nt': { word: 'darknet', weight: 0.4, noticeable: 0.25, alone: false },
});
export const SMALLEST = 20; // a signal with a usual below this is too small to read
export const DARK = 0.1; // from here a country is dark: outline, name and bell
const BELLS = 4; // at most this many held at once, the darkest
const LABELS = 6;

/**
 * How dark a country is, 0..1: the largest weighted fall of its signals below
 * their own usual, counting a fall only past the signal's noticeable share and
 * three times its spread, and only when BGP or active probing has fallen: the
 * darknet adds weight beside them, never alone. A signal whose newest point is
 * over an hour behind the others of its kind has gone quiet and is not read.
 */
export function darkness(signals, signalsReferTo = {}) {
  let best = { amount: 0, signal: null, fall: 0 };
  let fallen = false;
  for (const [name, { weight, noticeable }] of Object.entries(SIGNALS)) {
    const s = signals?.[name];
    if (!s || !(s.baseline >= SMALLEST)) continue;
    const newest = Date.parse(signalsReferTo[name]);
    if (newest - Date.parse(s.at) > HOUR) continue;
    const fall = 1 - s.value / s.baseline;
    if (fall < noticeable || s.baseline - s.value <= 3 * (s.spread ?? 0)) continue;
    if (SIGNALS[name].alone !== false) fallen = true;
    if (weight * fall > best.amount) best = { amount: Math.min(1, weight * fall), signal: name, fall };
  }
  return fallen ? best : { amount: 0, signal: null, fall: 0 };
}

/**
 * How far a country sinks toward darkness: its weighted fall itself, so a 14%
 * dip dims by 14% and only signals near zero go near black. The ground mixes
 * in sRGB-encoded values, which step close to evenly in perceived lightness.
 */
const shadeFor = (amount) => amount;

export const ENOUGH = 12; // half hours heard before a signal's day is drawn: six hours of the 48

/**
 * A signal's last 24 hours as a sparkline from zero: its usual (median and spread) as a band,
 * the 48 half-hour means as a line, the newest reading as a dot, warm when it has fallen.
 * null until ENOUGH half hours are heard: no history is drawn that the job did not hear.
 */
export function daySpark(s, fallen) {
  const day = s?.day ?? [];
  const points = day.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (points.length < ENOUGH || !(s.baseline > 0)) return null;
  const W = 160, H = 24;
  const lo = Math.max(0, s.baseline - (s.spread ?? 0)), hi = s.baseline + (s.spread ?? 0);
  const top = Math.max(hi, s.value ?? 0, ...points.map(([, v]) => v)) || 1;
  const x = (i) => ((i / (day.length - 1)) * W).toFixed(1);
  const y = (v) => (H - 1 - (v / top) * (H - 2)).toFixed(1);
  const line = points.map(([i, v]) => `${x(i)},${y(v)}`).join(' ');
  return `<svg class="spark day" viewBox="0 0 ${W} ${H}" aria-hidden="true">`
    + `<rect x="0" width="${W}" y="${y(hi)}" height="${Math.max(1, y(lo) - y(hi)).toFixed(1)}" fill="rgb(140 133 123 / 0.18)"/>`
    + `<polyline points="${line}" fill="none" stroke="var(--quiet)" stroke-width="1" vector-effect="non-scaling-stroke"/>`
    + `<circle cx="${x(day.length - 1)}" cy="${y(s.value ?? 0)}" r="2.5" fill="${fallen ? 'var(--accent-warm)' : 'var(--text)'}"/></svg>`;
}

export const definition = {
  id: 'outages',
  name: 'Outages',
  source: { name: 'IODA, Georgia Tech', url: 'https://ioda.inetintel.cc.gatech.edu/', credit: 'Georgia Tech' },
  freshness: { staleAfterMs: 80 * MINUTE, deadAfterMs: 3 * HOUR },
  measure: 'level',
  unit: 'countries dark',
  voice: { degree: 1, pan: 0 },
  absence: { land: 1 },
};

export function start({ layer, ground, sound, inspect }) {
  let atlas = null;
  let last = null; // the job's last file, for the rollover
  let labels = null;
  let dark = []; // [{ code, amount, signal, fall }], darkest first
  let note = null;
  const outlines = new Map();
  const bells = new Map();
  let lastStrike = 0;

  async function prepare() {
    atlas = await (await import('../countries.js')).loadCountries();
    if (ground) labels = (await import('../labels.js')).createLabels(ground);
  }

  async function read() {
    let file;
    try {
      file = await readJobFile('outages.json');
    } catch (error) {
      note = `the job's file could not be read (${error.message})`;
      return;
    }
    const failed = file.ok ? '' : `, the job's last attempt failed`;
    note = `IODA runs 20 to 40 minutes behind${failed}`;
    if (!file.refersTo || !file.countries) return;
    last = file;
    layer.heard(Date.parse(file.refersTo));
    dark = Object.entries(file.countries)
      .map(([code, c]) => ({ code, ...darkness(c.signals, file.signalsReferTo) }))
      .filter((d) => d.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    draw();
  }

  function draw() {
    if (!ground || !atlas || !labels) return;
    // A stale or silent feed keeps its last picture, its outlines dashed: never drawn as calm,
    // never as live (art direction §4.5). The land's hatching says how long it has been silent.
    const fresh = layer.snapshot().freshness.state === Freshness.FRESH;
    const now = dark.filter((d) => atlas.has(d.code));
    ground.shade(now.map((d) => ({ shape: atlas.get(d.code).shape, amount: shadeFor(d.amount) })));
    const outlined = new Set(now.filter((d) => d.amount >= DARK).map((d) => d.code));
    for (const code of outlined) if (!outlines.has(code)) outlines.set(code, ground.outline(atlas.get(code).rings, 'warm'));
    for (const [code, line] of outlines) {
      if (outlined.has(code)) {
        line.dashed(!fresh);
        continue;
      }
      line.dispose();
      outlines.delete(code);
    }
    const named = now.filter((d) => d.amount >= DARK).slice(0, LABELS);
    for (const d of named) {
      const c = atlas.get(d.code);
      labels.set(d.code, {
        lon: c.labelAt[0],
        lat: c.labelAt[1],
        tone: 'warm',
        text: c.name,
        value: `${SIGNALS[d.signal].word} ${Math.round(d.fall * 100)}% below its usual`,
      });
    }
    for (const id of labels.ids()) if (!named.some((d) => d.code === id)) labels.remove(id);
  }

  function ring() {
    const state = layer.snapshot().freshness.state;
    const bus = sound.on && (state === Freshness.FRESH || state === Freshness.STALE) ? sound.busFor(definition.id) : null;
    const want = bus ? dark.filter((d) => d.amount >= DARK).slice(0, BELLS).map((d) => d.code) : [];
    for (const [code, b] of bells) {
      if (want.includes(code)) continue;
      b.release();
      bells.delete(code);
    }
    // New bells are struck a few seconds apart, never all at once.
    const next = want.find((code) => !bells.has(code));
    if (next && Date.now() - lastStrike > 4 * SECOND) {
      bells.set(next, bell(bus, bellHz(next)));
      lastStrike = Date.now();
    }
  }

  let wasFresh = null;
  function everySecond() {
    const state = layer.snapshot().freshness.state;
    const dead = state === Freshness.DEAD;
    const n = dark.filter((d) => d.amount >= DARK).length;
    const count = dead ? null : `${n} ${n === 1 ? 'country' : 'countries'} dark`;
    layer.setAttention(!dead && n > 0);
    layer.setNote([count, note].filter(Boolean).join(', '));
    caption(state);
    if ((state === Freshness.FRESH) !== wasFresh) draw();
    wasFresh = state === Freshness.FRESH;
    ring();
  }

  /** The caption's sentence: the darkest country, or, while IODA is stale, its last picture. */
  function caption(state) {
    if (!last || state === Freshness.WAITING) return layer.setCaption(null);
    const named = dark.filter((d) => d.amount >= DARK).map((d) => ({
      ...d,
      name: atlas?.get(d.code)?.name ?? last.countries[d.code]?.name ?? d.code,
      at: Date.parse(last.countries[d.code].signals[d.signal].at),
    }));
    const agoMs = Date.now() - (named[0]?.at ?? Date.parse(last.refersTo));
    const s = say.outages({ dark: named, agoMs, fresh: state === Freshness.FRESH });
    layer.setCaption(s?.text, s?.weight);
  }

  /** For the keyboard: every country this layer can speak of, the dark first, darkest first. */
  if (inspect) inspect.darkFirst = () => dark.filter((d) => d.amount >= DARK).map((d) => d.code);

  /** A country's rollover: IODA's three signals against its own last 24 hours. */
  const number = (n) => (n == null ? 'no data' : Math.round(n).toLocaleString('en-GB'));
  if (inspect) inspect.country = (code, name) => {
    const snap = layer.snapshot();
    const fresh = snap.freshness.state === Freshness.FRESH ? null : `IODA ${snap.freshness.text}`;
    const c = last?.countries?.[code];
    if (!c) return { title: name, note: last ? 'IODA does not report this country.' : 'Outages not heard yet.', fresh };
    const d = dark.find((x) => x.code === code);
    const rows = Object.entries(SIGNALS).map(([key, { word }]) => {
      const s = c.signals?.[key];
      if (!s || s.value == null) return [word, '<span class="u">no data</span>'];
      const spark = daySpark(s, d?.amount >= DARK && s.baseline > 0 && s.value / s.baseline <= 1 - DARK) ?? '<span class="u day">its 24 hours not heard yet</span>';
      return [word, `${number(s.value)} <span class="u">usual ${number(s.baseline)}</span>${spark}`];
    });
    const hero = d ? `${Math.round(d.fall * 100)}% <span class="u">below its usual, by ${SIGNALS[d.signal].word}</span>` : 'as usual';
    return { title: name, hero, rows, note: "IODA's three signals over the last 24 hours, each against its own usual, the band.", fresh };
  };

  prepare()
    .catch((error) => {
      note = `the map's countries could not be loaded (${error.message})`;
      console.error(error);
    })
    .finally(read);
  const timers = [setInterval(read, 5 * MINUTE), setInterval(everySecond, SECOND)];
  return () => timers.forEach(clearInterval);
}
