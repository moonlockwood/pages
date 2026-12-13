// Smoke test: boots js/app.js against a tiny DOM stub, a fake job file and a
// virtual clock.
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
assert.deepEqual(asked, [new URL('winds.json', DATA_URL).href], 'the page asks only the job\'s file');
assert.ok(s.field.coverage > 0.999, `coverage ${s.field.coverage}`);
assert.ok(byId.get('banner').hidden, 'no banner for a fresh, complete grid');
assert.match(byId.get('kvValid').textContent, /UTC/);
assert.match(byId.get('kvRun').textContent, /GFS \d\dZ/);
assert.match(byId.get('kvSource').innerHTML, /Open-Meteo/);
assert.match(byId.get('gridNote').textContent, /5° in the jet bands/);
// the "About this data" fold
assert.ok(byId.get('about').hidden, 'about folded by default');
byId.get('aboutRow').children[0].click();
assert.ok(!byId.get('about').hidden, 'about opens');
assert.match(byId.get('batchList').innerHTML, /Last visit .*: ok/);
assert.match(byId.get('kvBudget').textContent, /asks Open-Meteo nothing/);
assert.match(byId.get('sysList').innerHTML, /Renderer failed|OpenBridge/);
// shear pair
assert.ok(byId.get('secShear').hidden && !byId.get('secLevel').hidden);
const group = byId.get('segMode').children[0]; // an <obc-toggle-button-group>
for (const f of group.listeners.value) f({ detail: { value: 'shear' } });
assert.ok(!byId.get('secShear').hidden && byId.get('secLevel').hidden);
assert.match(byId.get('topbar').getAttribute('pagename'), /shear 850 → 250/);
console.log('run        :', byId.get('kvRun').textContent);
console.log('the job    :', byId.get('batchList').innerHTML.replace(/<[^>]+>/g, ''));
console.log(`\nsmoke ok (${asked.length} request, to the job's file)`);
process.exit(0);
