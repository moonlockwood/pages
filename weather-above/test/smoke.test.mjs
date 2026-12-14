// Smoke test: boots js/app.js against a tiny DOM stub, a fake job file and a
// virtual clock.
// Catches wiring errors (missing element ids, typos, exceptions in the
// console's rendering). It cannot test canvas drawing: the stub has no canvas,
// so the stage reports that it failed, and that path is exercised too.
// Run: node test/smoke.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

class El {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase(); this.id = id; this.children = []; this.attrs = {}; this.dataset = {};
    this.style = { setProperty() {} }; this.textContent = ''; this.innerHTML = ''; this.hidden = false; this.className = ''; this.title = ''; this.value = '';
    this.listeners = {};
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c), contains: (c) => cls.has(c) };
  }
  append(...c) { this.children.push(...c); }
  appendChild(c) { this.children.push(c); return c; }
  insertBefore(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  toggleAttribute(k, on) { if (on ?? !(k in this.attrs)) this.attrs[k] = ''; else delete this.attrs[k]; return k in this.attrs; }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  click() { for (const f of this.listeners.click || []) f({}); }
  querySelector(sel) { return ((this._q ||= {})[sel] ||= new El('div')); }
  querySelectorAll() { return []; }
  closest() { return null; }
  matches() { return false; }
  focus() {}
  insertAdjacentHTML() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 600 }; }
  get offsetWidth() { return 200; }
  get offsetHeight() { return 100; }
  get clientWidth() { return 288; }
  get clientHeight() { return 304; }
}
const byId = new Map();
const missing = new Set();
globalThis.document = {
  documentElement: Object.assign(new El('html'), { dataset: { obcTheme: 'night' } }),
  head: new El('head'),
  title: '',
  getElementById(id) {
    if (!ids.has(id)) missing.add(id);
    if (!byId.has(id)) byId.set(id, new El('div', id));
    return byId.get(id);
  },
  createElement: (t) => new El(t),
  querySelectorAll: () => [],
  body: new El('body'),
  activeElement: null,
};
globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
globalThis.matchMedia = () => ({ matches: false });
globalThis.location = { search: '', hash: '', pathname: '/pages/weather-above/' };
globalThis.innerWidth = 1600; globalThis.innerHeight = 900;
globalThis.requestAnimationFrame = () => 0;
globalThis.window = globalThis;
globalThis.window.addEventListener = () => {};
globalThis.customElements = { get: () => undefined, whenDefined: () => new Promise(() => {}) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', fontSize: '16px' });

// ---- virtual clock: timers run in virtual-time order, only when the app is idle
const realSetTimeout = globalThis.setTimeout;
let vnow = Date.UTC(2026, 11, 12, 22, 10);
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [vnow])); } static now() { return vnow; } };
let timers = [], tid = 0;
globalThis.setTimeout = (fn, ms = 0, ...a) => { const id = ++tid; timers.push({ id, due: vnow + ms, fn: () => fn(...a) }); return id; };
globalThis.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); };
globalThis.setInterval = () => 0;
const settle = () => new Promise((r) => realSetTimeout(r, 3));
async function runFor(ms) {
  const end = vnow + ms;
  for (let step = 0; step < 5000; step++) {
    await settle(); await settle();
    timers.sort((a, b) => a.due - b.due);
    const t = timers[0];
    if (!t || t.due > end) break;
    timers.shift();
    vnow = Math.max(vnow, t.due);
    t.fn();
  }
  vnow = Math.max(vnow, end);
}

// Fake job file on the data branch: westerly 20 m/s, a 65 m/s jet near 40°N at 250 hPa.
const { LEVELS, GRID, gridPoints, DATA_URL } = await import('../js/data.js');
const T0 = Math.floor(vnow / 3600000) * 3600 - 3 * 3600;
const times = Array.from({ length: 27 }, (_, k) => T0 + k * 3600);
const b64 = (a) => Buffer.from(a.buffer).toString('base64');
const winds = { ver: 3, sig: GRID.sig, levels: LEVELS, times, model: 'gfs_global', fetchedAt: vnow - 2 * 3600000, runInit: (T0 - 3 * 3600) * 1000, requests: 6, fetched: b64(new Uint8Array(GRID.nCells).fill(1)), u: {}, v: {} };
for (const L of LEVELS) {
  const u = new Int16Array(times.length * GRID.nCells);
  for (const p of gridPoints()) for (let t = 0; t < times.length; t++) u[t * GRID.nCells + p.cell] = L === 250 && Math.abs(p.lat - 40) <= 5 ? 650 : 200;
  winds.u[L] = b64(u); winds.v[L] = b64(new Int16Array(times.length * GRID.nCells));
}
const file = { source: 'Open-Meteo', ok: true, error: null, attemptedAt: '2026-12-12T22:00:00Z', fetchedAt: '2026-12-12T22:00:00Z', winds };
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  return new Response(JSON.stringify(file), { status: 200 });
};

const errors = [];
process.on('unhandledRejection', (e) => errors.push(e));
await import('../js/app.js');
await runFor(5000);

const s = globalThis.wotw.state;
assert.deepEqual([...missing], [], `ids used by app.js but absent from index.html: ${[...missing]}`);
assert.deepEqual(errors, []);
assert.ok(s.ds && !s.loading, 'the job\'s grid adopted');
const dataAsks = asked.filter((u) => !u.endsWith('sources.json'));
assert.deepEqual(dataAsks, [new URL('winds.json', DATA_URL).href], 'the page asks only the job\'s file (and the site\'s own registry)');
assert.ok(s.field.coverage > 0.999, `coverage ${s.field.coverage}`);
assert.ok(byId.get('banner').hidden, 'no banner when the file was read');
assert.match(byId.get('timeLabel').textContent, /UTC/);
assert.match(byId.get('runLine').textContent, /^GFS \d\dZ \d+ \w+ · forecast \+\d+\u00a0h$/, 'the run line, its hours held to their number');
assert.match(byId.get('fresh').textContent, /all fresh|last heard/);
assert.match(globalThis.document.title, /m\/s over .* · the weather above the weather/);
// the inspector opens only while a point is held
assert.ok(!byId.get('app').classList.contains('inspector-open'));
// shear: two heights chosen on the profile
const group = byId.get('segMode').children[0];
for (const f of group.listeners.value) f({ detail: { value: 'shear' } });
assert.equal(s.mode, 'shear');
assert.match(byId.get('pointTitle').textContent, /Shear, 1.5 to 10.5 km/);
console.log('time       :', byId.get('timeLabel').textContent, '·', byId.get('runLine').textContent);
console.log('freshness  :', byId.get('fresh').textContent);
console.log(`\nsmoke ok (${dataAsks.length} request for data, to the job's file)`);
process.exit(0);
