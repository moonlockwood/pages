// Renderer test with stubbed canvas + local d3-geo stub.
// Run: node --import ./test/register.mjs test/render.test.mjs
import assert from 'node:assert/strict';
import { GRID } from '../js/data.js';
import { makeField, JET_CORE_MS } from '../js/field.js';
import { N_BUCKETS } from '../js/render.js';

// ---- canvas / DOM stubs
const log = { strokes: [], fills: [], fillRects: 0, fades: 0 };
function ctx2d(canvas) {
  let path = [];
  return {
    canvas, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', imageSmoothingEnabled: true,
    setTransform() {}, clearRect() {}, setLineDash() {}, arc() {},
    fillRect() {
      log.fillRects++;
      if (canvas.cls?.includes('trails') && this.globalCompositeOperation === 'destination-in') log.fades++;
    },
    beginPath() { path = []; },
    moveTo(x, y) { path.push(['M', x, y]); }, lineTo(x, y) { path.push(['L', x, y]); },
    stroke() { if (canvas.cls?.includes('trails')) log.strokes.push({ color: this.strokeStyle, width: this.lineWidth, path }); },
    fill() { if (canvas.cls?.includes('raster')) log.fills.push(this.fillStyle); },
    putImageData(img) { canvas.lastImage = img; }, drawImage() {},
    createPattern(src) { return { src }; },
  };
}
class Canvas { constructor() { this.width = 300; this.height = 150; this.style = {}; this._c = null; } getContext() { return (this._c ||= ctx2d(this)); } set className(v) { this.cls = v; } }
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
globalThis.document = { createElement: () => new Canvas() };
globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.ResizeObserver = class { observe() {} };
let rafQ = [];
globalThis.requestAnimationFrame = (f) => { rafQ.push(f); return rafQ.length; };
globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => { throw new Error('offline'); };
const listeners = {};
const container = {
  clientWidth: 960, clientHeight: 600, children: [], appendChild(c) { this.children.push(c); },
  addEventListener(t, f) { (listeners[t] ||= []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, releasePointerCapture() {},
};

const statuses = [];
const interactions = [];
const { Stage, REST_MS, GLIDE_MS } = await import('../js/render.js');
const stage = new Stage(container, { onStatus: (...a) => statuses.push(a), onInteract: (by) => interactions.push(by) });
let ts = 0;
const frames = (n) => { for (let k = 0; k < n; k++) { const q = rafQ; rafQ = []; ts += 16.7; q.forEach((f) => f(ts)); } };

const fullMask = new Uint8Array(GRID.nCells).fill(1);
function uniformField(u, v, { holeLats = [], mode = 'wind', level = 250 } = {}) {
  const n = GRID.nCells;
  const U = new Float32Array(n).fill(u), V = new Float32Array(n).fill(v);
  for (const r of GRID.rows) if (holeLats.includes(r.lat)) for (let j = 0; j < r.n; j++) { U[r.off + j] = NaN; V[r.off + j] = NaN; }
  return makeField(GRID, U, V, fullMask, { mode, level, lower: 850, upper: 250 });
}
const segsOf = (strokes) => strokes.flatMap((s) => { const out = []; for (let k = 0; k + 1 < s.path.length; k += 2) out.push([s.path[k], s.path[k + 1], s.color]); return out; });

// 0) While idle it rests, then glides a little (20°), then rests again.
const rot0 = stage.rot[0];
stage.setField(uniformField(40, 0));
frames(30);
assert.equal(stage.rot[0], rot0, 'rests first');
frames(Math.ceil((REST_MS + GLIDE_MS) / 16.7) - 30); // one rest and one glide
assert.ok(Math.abs(stage.rot[0] - rot0 - 20) < 0.01, `glided ${(stage.rot[0] - rot0).toFixed(2)}°`);
console.log(`ok - idle turning: rests, then glides ${(stage.rot[0] - rot0).toFixed(2)}°`);

// 1) Westerly 40 m/s everywhere: segments drawn, moving east (+x) near centre; trails fade each frame.
log.strokes = []; log.fades = 0;
frames(40);
assert.ok(stage.active > 1500, `particles ${stage.active}`);
assert.ok(log.fades >= 40, `fade passes ${log.fades}`);
const segs = segsOf(log.strokes);
assert.ok(segs.length > 2000, `segments ${segs.length}`);
const central = segs.filter(([a]) => Math.hypot(a[1] - 480, a[2] - 300) < 120);
const east = central.filter(([a, b]) => b[1] > a[1]).length;
assert.ok(east / central.length > 0.95, `eastward share ${east}/${central.length}`);
const lens = central.map(([a, b]) => Math.hypot(b[1] - a[1], b[2] - a[2]));
const meanLen = lens.reduce((s, x) => s + x, 0) / lens.length;
assert.ok(meanLen > 0.6 && meanLen < 3, `mean segment ${meanLen.toFixed(2)} px/frame`);
assert.ok(!log.strokes.some((s) => s.color === stage.theme.accent), 'no accent below 50 m/s');
console.log(`ok - westerly: ${stage.active} particles, ${segs.length} segments, ${(100 * east / central.length).toFixed(1)}% eastward, ${meanLen.toFixed(2)} px/frame`);

// 2) Faster wind = longer segments and brighter buckets; jet core gets the accent.
log.strokes = [];
stage.setField(uniformField(20, 0));
frames(20);
const slow = segsOf(log.strokes);
const slowLen = slow.reduce((s, [a, b]) => s + Math.hypot(b[1] - a[1], b[2] - a[2]), 0) / slow.length;
log.strokes = [];
stage.setField(uniformField(60, 0));
frames(20);
const jetStrokes = log.strokes.filter((s) => s.color === stage.theme.accent);
assert.ok(jetStrokes.length > 0, 'jet core drawn in the accent colour');
const fast = segsOf(log.strokes);
const fastLen = fast.reduce((s, [a, b]) => s + Math.hypot(b[1] - a[1], b[2] - a[2]), 0) / fast.length;
assert.ok(fastLen > 2.5 * slowLen, `fast ${fastLen.toFixed(2)} vs slow ${slowLen.toFixed(2)}`);
assert.ok(jetStrokes[0].width > stage.styles[0].width);
console.log(`ok - speed: 20 m/s ${slowLen.toFixed(2)} px vs 60 m/s ${fastLen.toFixed(2)} px per frame; >${JET_CORE_MS} m/s in accent ${stage.theme.accent}`);

// 2b) Accent only where the core is continuous: an isolated fast patch stays white,
//     a long fast band gets the accent.
function patchField(fastFn) {
  const n = GRID.nCells, U = new Float32Array(n).fill(30), V = new Float32Array(n).fill(0);
  for (const r of GRID.rows) for (let j = 0; j < r.n; j++) { const lon = -180 + j * r.dLon; if (fastFn(r.lat, lon)) U[r.off + j] = 70; }
  return makeField(GRID, U, V, fullMask, { mode: 'wind', level: 250 });
}
stage.rot = [0, -40]; stage.setProjection('map'); stage.setProjection('globe');
log.strokes = [];
const patch = patchField((lat, lon) => (lat === 40 || lat === 45) && lon >= -40 && lon <= -30);
stage.setField(patch);
frames(40);
assert.equal(patch.coreRegions.kept, 0, 'patch is not a continuous core');
assert.ok(!log.strokes.some((s) => s.color === stage.theme.accent), 'isolated patch: no accent');
assert.ok(log.strokes.some((s) => s.color === stage.styles[N_BUCKETS - 1].color), 'isolated patch: brightest white');
log.strokes = [];
const band = patchField((lat, lon) => (lat === 40 || lat === 45) && lon >= -80 && lon <= 20);
stage.setField(band);
frames(40);
assert.equal(band.coreRegions.kept, 1);
assert.ok(log.strokes.some((s) => s.color === stage.theme.accent), 'long band: accent');
console.log(`ok - accent only on a continuous core (patch: ${patch.coreRegions.regions} region, 0 kept; band: kept)`);

// 2c) Inside the core, the accent is only the spine: a jet peaking at 45N
//     (70 m/s, over 50 m/s for ~±4.6°) is cyan only within ~±0.5° of 45N.
{
  const n = GRID.nCells, U = new Float32Array(n), V = new Float32Array(n);
  for (const r of GRID.rows) for (let j = 0; j < r.n; j++) U[r.off + j] = 70 * Math.exp(-(((r.lat - 45) / 8) ** 2));
  stage.setField(makeField(GRID, U, V, fullMask, { mode: 'wind', level: 250 }));
  log.strokes = [];
  frames(60);
  const latsOf = (pred) => log.strokes.filter(pred).flatMap((s) => s.path.map(([, x, y]) => stage.invert(x, y)?.[1]).filter((v) => v !== undefined));
  const cyan = latsOf((s) => s.color === stage.theme.accent), white = latsOf((s) => s.color !== stage.theme.accent);
  assert.ok(cyan.length > 50, `accent points ${cyan.length}`);
  assert.ok(cyan.every((lat) => Math.abs(lat - 45) < 0.8), `cyan lats ${Math.min(...cyan).toFixed(2)}–${Math.max(...cyan).toFixed(2)}`);
  assert.ok(white.some((lat) => Math.abs(lat - 45) > 2 && Math.abs(lat - 45) < 4), 'fast core off the axis stays white');
  console.log(`ok - accent only on the spine: ${cyan.length} accent points within ${Math.max(...cyan.map((l) => Math.abs(l - 45))).toFixed(2)}° of the axis`);
}

// 3) Shear mode: no accent even when strong.
log.strokes = [];
stage.setField(uniformField(60, 0, { mode: 'shear' }));
frames(10);
assert.ok(log.strokes.length > 0 && !log.strokes.some((s) => s.color === stage.theme.accent));
console.log('ok - shear: restrained ramp, no accent');

// 4) All-NaN field (nothing loaded): nothing drawn as wind, quiet no-data texture drawn.
log.strokes = []; log.fills = [];
stage.setField(uniformField(NaN, NaN));
frames(20);
assert.equal(log.strokes.length, 0, 'no trails without data');
assert.ok(log.fills.includes(stage.missingPattern), 'no-data texture drawn');
console.log('ok - no data: zero trails, texture drawn');

// 5) Full data: only the polar caps are textured (the grid stops at 80°).
stage.setField(uniformField(40, 0));
const caps = stage.missingGeo.coordinates.map((p) => p[0]);
assert.ok(caps.length > 0);
assert.ok(caps.every((ring) => ring.every(([, lat]) => Math.abs(lat) >= 80 - 1e-9)), 'only poleward of 80° is missing');
console.log(`ok - full data: ${caps.length} polar-cap polygons only`);

// 6) Calm (0 m/s): no line segments, but still dots (fillRect) => differs from no data.
log.strokes = []; log.fillRects = 0;
stage.setField(uniformField(0, 0));
const before = log.fillRects;
frames(10);
assert.equal(log.strokes.length, 0);
assert.ok(log.fillRects - before > 500, `calm dots ${log.fillRects - before}`);
console.log(`ok - calm: no trails, ${log.fillRects - before} still dots drawn`);

// 7) Partial: rows 0 and 10°N missing -> texture + trails elsewhere, none inside (-10, 20).
log.strokes = []; log.fills = [];
stage.setField(uniformField(40, 0, { holeLats: [0, 10] }));
frames(30);
assert.ok(log.fills.includes(stage.missingPattern));
let inBand = 0, total = 0;
for (const s of log.strokes) for (let k = 0; k < s.path.length; k += 2) {
  const ll = stage.invert(s.path[k][1], s.path[k][2]);
  if (!ll) continue;
  total++;
  if (ll[1] > -9 && ll[1] < 19) inBand++;
}
assert.ok(total > 300);
assert.equal(inBand, 0, `segments inside missing band: ${inBand}`);
console.log(`ok - partial: ${total} segments, none inside missing band`);

// 8) Touching the globe stops the turning for good.
const pd = listeners.pointerdown[0];
pd({ button: 0, clientX: 400, clientY: 300, pointerId: 1 });
listeners.pointerup[0]({ pointerId: 1 });
const rotStop = stage.rot[0];
frames(30);
assert.equal(stage.rot[0], rotStop, 'holds still after touch');
assert.equal(interactions.length, 1);
console.log('ok - pointer down stops the spin');

// 9) Stale colouring (no accent) and map projection
stage.setField(uniformField(60, 0), { stale: true });
assert.ok(stage.styles.every((s) => s.color.startsWith(`rgba(${stage.theme.staleRgb},`)));
stage.setProjection('map');
log.strokes = [];
frames(20);
assert.ok(log.strokes.length > 0);
assert.ok(log.strokes.every((s) => s.color.startsWith(`rgba(${stage.theme.staleRgb},`)));
console.log('ok - stale = threads in the palette\'s disabled colour, no accent; map projection draws');

// 10) Shear shading raster puts pixels
stage.setField(uniformField(30, 30, { mode: 'shear' }));
const img = stage.smallShade.lastImage;
assert.ok(img && img.data.some((x) => x > 0), 'shading pixels');
console.log('ok - shading raster');
console.log('coastline status (offline expected):', statuses.at(-1)?.slice(1).join(' — '));
process.exit(0);
