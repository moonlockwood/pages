// Renderer test with stubbed canvas + local d3-geo stub.
// Run: node --import ./test/register.mjs test/render.test.mjs
import assert from 'node:assert/strict';
import { GRID } from '../js/data.js';
import { makeField } from '../js/field.js';

// ---- canvas / DOM stubs
const log = { strokes: [], fills: [], fillRects: 0 };
function ctx2d(canvas) {
  let path = [];
  return {
    canvas, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '', imageSmoothingEnabled: true, font: '', textBaseline: '', shadowColor: '', shadowBlur: 0,
    setTransform() {}, clearRect() {}, setLineDash() {}, arc() {}, rect() {}, fillText() {}, measureText: (t) => ({ width: t.length * 6 }),
    fillRect() { log.fillRects++; },
    beginPath() { path = []; },
    moveTo(x, y) { path.push(['M', x, y]); }, lineTo(x, y) { path.push(['L', x, y]); },
    stroke() { if (canvas.cls?.includes('trails')) log.strokes.push({ color: this.strokeStyle, width: this.lineWidth, path }); },
    fill() { if (canvas.cls?.includes('raster')) log.fills.push(this.fillStyle); },
    putImageData(img) { canvas.lastImage = img; }, drawImage() {},
    createPattern(src) { return { src }; },
  };
}
class Canvas { constructor() { this.width = 300; this.height = 150; this.style = {}; this._c = null; } getContext() { return (this._c ||= ctx2d(this)); } set className(v) { this.cls = v; } get className() { return this.cls; } }
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
globalThis.document = { createElement: () => new Canvas() };
globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.ResizeObserver = class { observe() {} };
let rafQ = [];
globalThis.requestAnimationFrame = (f) => { rafQ.push(f); return rafQ.length; };
globalThis.cancelAnimationFrame = () => {};
const asked = [];
globalThis.fetch = async (url) => { asked.push(String(url)); throw new Error('offline'); };
const listeners = {};
const container = {
  clientWidth: 960, clientHeight: 600, children: [], appendChild(c) { this.children.push(c); },
  addEventListener(t, f) { (listeners[t] ||= []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, releasePointerCapture() {},
};

const interactions = [];
const { Stage, REST_MS, GLIDE_MS, HIST, COAST_50M, COAST_10M } = await import('../js/render.js');
const stage = new Stage(container, { onInteract: (by) => interactions.push(by) });
let ts = 0;
const frames = (n) => { for (let k = 0; k < n; k++) { const q = rafQ; rafQ = []; ts += 16.7; log.strokes = []; q.forEach((f) => f(ts)); } }; // strokes: the last frame only
const RAD = Math.PI / 180;

const fullMask = new Uint8Array(GRID.nCells).fill(1);
function uniformField(u, v, { holeLats = [], mode = 'wind', level = 250 } = {}) {
  const n = GRID.nCells;
  const U = new Float32Array(n).fill(u), V = new Float32Array(n).fill(v);
  for (const r of GRID.rows) if (holeLats.includes(r.lat)) for (let j = 0; j < r.n; j++) { U[r.off + j] = NaN; V[r.off + j] = NaN; }
  return makeField(GRID, U, V, fullMask, { mode, level, lower: 850, upper: 250 });
}
const accent = (s) => s.color.startsWith(`rgba(${stage.theme.accentRgb},`);
const pointsOf = (strokes) => strokes.flatMap((s) => s.path.map(([, x, y]) => [x, y]));

// 0) While idle it rests two minutes, then turns 20° over 6 s, then rests again.
stage.setField(uniformField(40, 0));
const yaw0 = stage.cam.state.yaw;
frames(30);
assert.equal(stage.cam.state.yaw, yaw0, 'rests first');
frames(Math.ceil((REST_MS + GLIDE_MS) / 16.7) - 30);
assert.ok(Math.abs((stage.cam.state.yaw - yaw0) / RAD - 20) < 0.05, `turned ${((stage.cam.state.yaw - yaw0) / RAD).toFixed(2)}°`);
console.log('ok - idle turn: rests, then 20° over 6 s');

// 1) Westerly 40 m/s: threads drawn, each running back west from its head.
log.strokes = [];
frames(60);
const segs = stage.drawnSegments;
assert.ok(segs > 20000, `segments ${segs}`);
let west = 0, all = 0;
for (const s of log.strokes) for (let k = 0; k + 1 < s.path.length; k++) {
  const [a, b] = [s.path[k], s.path[k + 1]];
  if (b[0] !== 'L' || Math.hypot(a[1] - 480, a[2] - 300) > 120) continue;
  all++; if (b[1] < a[1]) west++;
}
assert.ok(all > 500 && west / all > 0.95, `westward tail ${west}/${all}`);
assert.ok(!log.strokes.some(accent), 'no accent below 50 m/s');
console.log(`ok - westerly: ${stage.active} parcels, ${segs} segments, tails run west (${(100 * west / all).toFixed(1)}%)`);

// 2) A turn carries the threads: the history is kept and drawn again where the globe now puts it.
{
  const before = stage.drawnSegments, hist = stage.hn.slice(0, stage.active).reduce((a, b) => a + b, 0);
  // a parcel with a full history, far from the end of its life, near the middle of the disc
  const c = [0, 0];
  const i = [...Array(stage.active).keys()].find((k) => stage.hn[k] === HIST && stage.age[k] < stage.maxAge[k] - 3000
    && stage.project(stage.lon[k], stage.lat[k], c) && Math.hypot(c[0] - 480, c[1] - 300) < 60);
  const j = i * HIST + ((stage.hh[i] - 1 + HIST) % HIST);
  const ll = [stage.hlon[j], stage.hlat[j]];
  stage.cam.state.yaw += 30 * RAD; stage.cam.goal.yaw += 30 * RAD; // as a drag or the idle turn would
  log.strokes = [];
  frames(1);
  const after = stage.drawnSegments, histAfter = stage.hn.slice(0, stage.active).reduce((a, b) => a + b, 0);
  assert.ok(after > 0.85 * before, `threads after a 30° turn: ${after} of ${before}`);
  assert.ok(histAfter >= 0.95 * hist, 'the histories are kept through the turn');
  const p = [0, 0];
  assert.ok(stage.project(ll[0], ll[1], p), 'the point is still in view');
  const near = pointsOf(log.strokes).some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 0.5);
  assert.ok(near, 'a remembered point is drawn where the turned globe now puts it');
  console.log(`ok - a 30° turn keeps ${after} of ${before} segments; histories kept and re-projected`);
}

// 3) While the camera moves, 40% of the threads at half length; back to full once it settles.
{
  const full = stage.drawnSegments;
  stage.cam.held = true;
  frames(20);
  const moving = stage.drawnSegments;
  assert.ok(moving < 0.35 * full && moving > 0.05 * full, `moving: ${moving} of ${full}`);
  stage.cam.held = false;
  frames(60);
  assert.ok(stage.drawnSegments > 0.85 * full, `settled: ${stage.drawnSegments} of ${full}`);
  console.log(`ok - moving draws ${moving} of ${full} segments, then returns`);
}

// 4) A jet core gets the accent; stale data never does.
log.strokes = [];
stage.setField(uniformField(60, 0));
frames(60);
assert.ok(log.strokes.some(accent), 'jet axis drawn in the accent');
stage.setField(uniformField(60, 0), { stale: true });
log.strokes = [];
frames(40);
assert.ok(log.strokes.length > 0 && !log.strokes.some(accent), 'stale: no accent');
assert.ok(log.strokes.every((s) => s.color.startsWith(`rgba(${stage.theme.staleRgb},`)), 'stale: the dim colour');
stage.setStale(false);
console.log('ok - accent on the jet axis; stale threads dim, no accent');

// 5) No data: nothing drawn as wind; the hatching is drawn where data is absent.
log.strokes = []; log.fills = [];
stage.setShowMissing(true);
stage.setField(uniformField(NaN, NaN));
frames(20);
assert.equal(log.strokes.length, 0, 'no threads without data');
assert.ok(log.fills.includes(stage.missingPattern), 'hatching drawn');
console.log('ok - no data: no threads, hatching drawn');

// 6) Partial: rows 0 and 10°N missing -> threads elsewhere, none inside the gap.
log.strokes = [];
stage.setField(uniformField(40, 0, { holeLats: [0, 10] }));
frames(80);
let inBand = 0, total = 0;
for (const [x, y] of pointsOf(log.strokes)) {
  const ll = stage.invert(x, y);
  if (!ll) continue;
  total++;
  if (ll[1] > -9 && ll[1] < 19) inBand++;
}
assert.ok(total > 300, `points ${total}`);
assert.equal(inBand, 0, `points inside the missing band: ${inBand}`);
console.log(`ok - partial: ${total} points, none inside the missing band`);

// 7) Calm: still dots, no threads.
log.strokes = []; log.fillRects = 0;
stage.setField(uniformField(0, 0));
frames(10);
assert.equal(log.strokes.length, 0);
assert.ok(log.fillRects > 500, `calm dots ${log.fillRects}`);
console.log(`ok - calm: ${log.fillRects} still dots, no threads`);

// 8) A touch stops the turning for good.
listeners.pointerdown[0]({ button: 0, clientX: 400, clientY: 300, pointerId: 1 });
listeners.pointerup[0]({ type: 'pointerup', clientX: 400, clientY: 300, pointerId: 1 });
const yawStop = stage.cam.state.yaw;
frames(Math.ceil((REST_MS + GLIDE_MS) / 16.7));
assert.ok(Math.abs(stage.cam.state.yaw - yawStop) < 1e-6, 'holds still after a touch');
assert.equal(interactions.length, 1);
console.log('ok - a touch stops the turning');

// 9) Map projection draws; shear shading puts pixels.
stage.setField(uniformField(40, 0));
stage.setProjection('map');
log.strokes = [];
frames(30);
assert.ok(log.strokes.length > 0, 'map draws threads');
stage.setProjection('globe');
stage.setField(uniformField(30, 30, { mode: 'shear' }));
frames(2);
assert.ok(stage.smallShade.lastImage?.data.some((x) => x > 0), 'shading pixels');
console.log('ok - map draws; shear shading');

// 10) Coast detail by zoom: at load only 1:110m is asked; 1:50m from the hemisphere; the 3 MB
// 1:10m only once the camera is four times closer than that.
{
  const files = () => asked.filter((u) => /land-/.test(u)).map((u) => u.match(/land-(\w+)\.json/)[1]);
  assert.deepEqual(files(), ['110m'], `asked at load: ${files()}`);
  const at = async (zoom) => { stage.cam.goal.logD = -Math.log10(zoom); frames(120); await new Promise((r) => setTimeout(r, 20)); };
  await at(COAST_50M * 0.95);
  assert.deepEqual(files(), ['110m']);
  await at(COAST_10M * 0.95);
  assert.deepEqual(files(), ['110m', '50m'], `the hemisphere asks 1:50m, not 1:10m: ${files()} at ${stage.zoom} ${stage.projKind}`);
  await at(COAST_10M * 1.05);
  assert.deepEqual(files(), ['110m', '50m', '10m'], 'four times closer asks 1:10m');
  console.log('ok - coasts asked by zoom: 1:110m at load, 1:50m from the hemisphere, 1:10m only close in');
}
process.exit(0);
