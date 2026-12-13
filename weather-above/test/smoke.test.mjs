// Smoke test: boots js/app.js against a tiny DOM stub, a fake Open-Meteo and
// a virtual clock (so the paced, ~2-minute load runs in a moment).
// Catches wiring errors (missing element ids, typos, exceptions in panel
// rendering). It cannot test canvas drawing: render.js imports d3-geo from a
// CDN, which Node cannot load offline, so the app reports "Renderer failed"
// — that path is exercised too.  Run: node test/smoke.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

class El {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase(); this.id = id; this.children = []; this.attrs = {}; this.dataset = {};
    this.style = {}; this.textContent = ''; this.innerHTML = ''; this.hidden = false; this.className = ''; this.title = ''; this.value = '';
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
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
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
};
globalThis.window = globalThis;
globalThis.window.addEventListener = () => {};
globalThis.customElements = { get: () => undefined };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };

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

// Fake API: the rest-of-the-globe cover (two requests of 174) is rate-limited every time.
const { LEVELS } = await import('../js/data.js');
const T0 = Math.floor(vnow / 3600000) * 3600 - 3 * 3600;
const times = Array.from({ length: 27 }, (_, k) => T0 + k * 3600);
let calls = 0;
const sends = [];
globalThis.fetch = async (url) => {
  calls++;
  const u = new URL(url);
  if (u.pathname.endsWith('meta.json')) return new Response(JSON.stringify({ last_run_initialisation_time: T0 - 3 * 3600, last_run_availability_time: T0 }), { status: 200 });
  const lats = u.searchParams.get('latitude').split(',').map(Number);
  sends.push([vnow, lats.length, lats[0]]);
  if (lats.length === 174) return new Response(JSON.stringify({ error: true, reason: 'Minutely API request limit exceeded. Please try again in one minute.' }), { status: 429 });
  const body = lats.map((lat) => {
    const hourly = { time: times };
    for (const L of LEVELS) { hourly[`wind_speed_${L}hPa`] = times.map(() => (L === 250 && Math.abs(lat - 40) <= 5 ? 65 : 20)); hourly[`wind_direction_${L}hPa`] = times.map(() => 250); }
    return { latitude: lat, hourly, hourly_units: {} };
  });
  return new Response(JSON.stringify(body), { status: 200 });
};

const errors = [];
process.on('unhandledRejection', (e) => errors.push(e));
const t0 = vnow;
await import('../js/app.js');
await runFor(20000);

const s = globalThis.wotw.state;
assert.deepEqual([...missing], [], `ids used by app.js but absent from index.html: ${[...missing]}`);
assert.deepEqual(errors, []);
assert.ok(s.ds, 'dataset adopted within 20 s');
assert.ok(s.loading, 'still loading in stages');
assert.ok(s.ds.fetched.some((x) => x), 'first band in');
assert.match(byId.get('gridNote').textContent, /stages/);
assert.match(byId.get('banner').innerHTML, /PARTIAL DATA/);
console.log('after 20 s :', byId.get('gridNote').textContent);
console.log('banner     :', byId.get('banner').innerHTML.replace(/<[^>]+>/g, ''));

await runFor(12 * 60000); // two rate-limited requests each retry twice (65 s apart)
assert.ok(!s.loading, 'load finished');
assert.equal(s.ds.batches.filter((b) => b.status === 'error').length, 2, 'two rest-of-globe requests failed');
assert.ok(s.field.coverage > 0.3 && s.field.coverage < 0.95, `coverage ${s.field.coverage}`);
assert.match(byId.get('banner').innerHTML, /PARTIAL DATA/);
assert.match(byId.get('kvValid').textContent, /UTC/);
assert.match(byId.get('kvRun').textContent, /GFS \d\dZ/);
assert.match(byId.get('kvSource').innerHTML, /Open-Meteo/);
// the "About this data" fold
assert.ok(byId.get('about').hidden, 'about folded by default');
byId.get('aboutRow').children[0].click();
assert.ok(!byId.get('about').hidden, 'about opens');
assert.match(byId.get('batchList').innerHTML, /5° jet band 25–60°N \(stronger jet, measured: mean 250 hPa wind \d+ vs 20 m\/s\)/);
assert.match(byId.get('sysList').innerHTML, /Renderer failed|OpenBridge/);
assert.match(byId.get('kvBudget').textContent, /This browser/);
// shear pair
assert.ok(byId.get('secShear').hidden && !byId.get('secLevel').hidden);
const group = byId.get('segMode').children[0]; // an <obc-toggle-button-group>
for (const f of group.listeners.value) f({ detail: { value: 'shear' } });
assert.ok(!byId.get('secShear').hidden && byId.get('secLevel').hidden);
assert.match(byId.get('topbar').getAttribute('pagename'), /shear 850 → 250/);
// minute budget respected by the real app
for (const [t] of sends) {
  const n = sends.filter(([x]) => x <= t && t - x < 60000).reduce((a, [, k]) => a + k, 0);
  assert.ok(n <= 450, `minute window ${n}`);
}
assert.ok(store.has('wotw-cache-v3'), 'cached');
console.log('sends      :', sends.map(([t, n, lat]) => `${Math.round((t - t0) / 1000)}s:${n}@${lat}`).join(' '));
console.log('banner     :', byId.get('banner').innerHTML.replace(/<[^>]+>/g, ''));
console.log('run        :', byId.get('kvRun').textContent);
console.log('grid       :', byId.get('gridNote').textContent);
console.log('requests   :', byId.get('batchList').innerHTML.replace(/<[^>]+>/g, ' | '));
console.log(`\nsmoke ok (${calls} fake requests)`);
process.exit(0);
