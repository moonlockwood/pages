// render.js: the globe (or map), the no-data hatching, shear shading and the
// wind threads, under the house camera (art direction §7.1–§7.4).
//
// Each thread is one parcel of air. It keeps where it has been as a short
// history of positions on the sphere (a point every SAMPLE_MS), and every frame
// the whole history is projected again through the camera as it is now. So a
// drag, a zoom, inertia or the idle turn carries the threads with the globe:
// nothing is wiped and nothing regrows. While the camera moves, fewer and
// shorter threads are drawn (40% count, half length), returning to full over
// 400 ms once it settles.
//
// Faster wind = longer, brighter thread, in one hue; threads dim toward the
// globe's edge. The jet's axis gets the palette's one accent. Every colour is
// a palette token read from CSS (retheme() reads them again).
import { geoOrthographic, geoEquirectangular, geoPath, geoGraticule10 } from '../../vendor/d3-geo@3.1.1/d3-geo.js';
import { createCamera } from '../../house/camera.js';
import { sampleField, coreMask, coreAids, jetName, onCore, onSpine, JET_CORE_MS } from './field.js';
import { LAT_LIMIT, gridPoints } from './data.js';
import { PLACES } from './places.js';
import { pack, trace, readLand } from './sphere.js';

const RAD = Math.PI / 180;
export const N_BUCKETS = 8;          // lightness steps below the jet axis
const ACCENT = N_BUCKETS;            // the jet-axis bucket
const N_ALPHA = 8;                   // alpha steps along a thread
const VEL = 0.042;                   // screen px per 16.7 ms for 1 m/s on a 400 px globe
export const SAMPLE_MS = 100, HIST = 30; // a thread is its last 3 s of path
const CALM_MS = 1.0;                 // below this a parcel is a still dot
const AXIS_TOL_MS = 1;               // the accent follows a parcel off the spine while it stays this fast
const MAX_PARTICLES = 15000;
const SPAWNS_PER_FRAME = 600;
const MIN_PARTICLES = 1500;
const AREA_PER_PARTICLE = 85;       // px² of visible globe per parcel: threads stay apart
export const MIN_ZOOM = 0.6, MAX_ZOOM = 9;
// Coast detail by zoom (art direction §7.6.2): 1:110m, 1:50m from the hemisphere, 1:10m from 4× that
export const COAST_50M = 1.8, COAST_10M = 4 * COAST_50M;
const COASTS = ['110m', '50m', '10m'];
const COAST_FADE_MS = 240;           // --d-swap: one coast crossfades into the next
// Night (§4.3.2): how far either side of the terminator the shading fades (the Sun's height as a sine,
// about 6°), and how strongly it holds the night side to the night colour
const NIGHT_SOFT = 0.1, NIGHT_ALPHA = 1;
export const HOME = [35, -38];       // over the North Atlantic jet (35°W, 38°N)
// Idle turning: two minutes' rest, then a 20° turn over 6 s on --e-both. It
// stops for good at the first touch.
export const REST_MS = 120000, GLIDE_MS = 6000, GLIDE_DEG = 20;
// On the wall (art direction §3.4) the idle turn becomes a tour: the whole globe, then each of the
// fastest jet cores at hemisphere scale with its point held, a stop every half minute, gliding as the
// idle turn does. A touch stops it; after two minutes without one it goes on.
export const TOUR_DWELL_MS = 30000, TOUR_ZOOM = 2.4;
const easeBoth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// Zoom bands: the whole globe, a hemisphere, a region (art direction §9.3)
export const bandOf = (zoom) => (zoom < 1.8 ? 'globe' : zoom < 3.5 ? 'hemisphere' : 'region');
// how much of a band's aids is drawn at a zoom: they fade across its edges rather than cut
const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const inBand = (zoom, lo, hi) => (lo ? ramp(zoom, lo - 0.15, lo + 0.15) : 1) * (hi ? 1 - ramp(zoom, hi - 0.15, hi + 0.15) : 1);

/** Where the Sun is overhead at a time (ms): [lon, lat], to a few hundredths of a degree. */
export function subsolar(ms) {
  const d = ms / 86400000 - 10957.5, r = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / r, dec = Math.asin(Math.sin(e) * Math.sin(L)) / r;
  const gmst = 280.46061837 + 360.98564736629 * d;
  return [wrap180(ra - gmst), dec];
}

function cssVar(el, name, fallback) {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}
/** "rgb(1, 2, 3)" or "rgba(...)" -> "1,2,3" */
export function rgbOf(c) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(c);
  return m ? `${Math.round(m[1])},${Math.round(m[2])},${Math.round(m[3])}` : '128,128,128';
}

/**
 * Thread styles: N_BUCKETS steps of lightness in one hue (faint and thin to
 * strong and a little thicker), then the jet axis in the accent. Stale: the
 * dim colour, no accent.
 */
export function trailStyles(stale, theme) {
  const out = [];
  for (let b = 0; b < N_BUCKETS; b++) {
    const t = (b + 0.5) / N_BUCKETS;
    out.push({ rgb: stale ? theme.staleRgb : theme.trailRgb, a: 0.16 + 0.74 * Math.pow(t, 1.25), width: 0.6 + 0.5 * t });
  }
  out.push(stale ? { rgb: theme.staleRgb, a: 0.9, width: 1.0 } : { rgb: theme.accentRgb, a: 0.85, width: 1.1, accent: true });
  return out;
}

function rectRing(w, e, s, n) {
  const ring = [[w, s], [w, n]];
  for (let lo = w + 2.5; lo <= e + 1e-9; lo += 2.5) ring.push([lo, n]);
  ring.push([e, s]);
  for (let lo = e - 2.5; lo >= w - 1e-9; lo -= 2.5) ring.push([lo, s]);
  ring[ring.length - 1] = [w, s];
  return ring;
}
function parallel(lat) {
  const c = [];
  for (let lo = -180; lo <= 180; lo += 2.5) c.push([lo, lat]);
  return c;
}
const wrap180 = (x) => x - 360 * Math.floor((x + 180) / 360);

export class Stage {
  constructor(container, { onHover = () => {}, onHold = () => {}, onView = () => {}, onStatus = () => {}, onInteract = () => {}, onLimit = () => {} } = {}) {
    this.el = container;
    Object.assign(this, { onHover, onHold, onView, onStatus, onInteract });
    this.base = this._canvas('layer-base');
    this.raster = this._canvas('layer-raster');
    this.trails = this._canvas('layer-trails');
    this.markLayer = this._canvas('layer-mark');
    this.ghost = this._canvas('layer-ghost'); // the outgoing picture during a crossfade
    this.smallShade = document.createElement('canvas');
    this.projKind = 'globe';
    this.cam = createCamera({ minLogD: () => -Math.log10(MAX_ZOOM), maxLogD: -Math.log10(MIN_ZOOM), onLimit });
    this.cam.state.yaw = this.cam.goal.yaw = HOME[0] * RAD;
    this.cam.state.pitch = this.cam.goal.pitch = HOME[1] * RAD;
    this.cam.state.logD = this.cam.goal.logD = 0;
    this.rot = HOME.slice();
    this.zoom = 1;
    this.field = null;
    this.stale = false;
    this.mode = 'wind';
    this.lands = {};
    this.graticule = geoGraticule10();
    this.edges = { type: 'MultiLineString', coordinates: [parallel(LAT_LIMIT), parallel(-LAT_LIMIT)] };
    this.packedGrat = pack(this.graticule.coordinates, { lines: true });
    this.packedEdges = pack(this.edges.coordinates, { lines: true });
    this.missingGeo = null;
    this.showMissing = false;
    this.uv = new Float64Array(2);
    this.pt = new Float64Array(2);
    this.active = 0; this.target = 0;
    this.motion = 0;          // 0 settled … 1 moving
    this.budget = 1; this.ema = 0; this._adapt = 0; // share of threads drawn, by the frame's cost
    this.drawnSegments = 0;
    this.hoverLL = null; this.heldLL = null; this.focusCross = false;
    this.anchor = null;       // zoom toward the pointer: { ll, x, y }
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.reduced = reduce;
    this.spin = !reduce;
    this.spinStoppedBy = reduce ? 'reduced-motion setting' : null;
    this._spinT = 0;
    this._alloc();
    this._readTheme();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(container);
    this._bindPointer();
    this._loadLand('110m');
    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  _canvas(cls) {
    const c = document.createElement('canvas');
    c.className = `layer ${cls}`;
    this.el.appendChild(c);
    return c;
  }

  _alloc() {
    const n = MAX_PARTICLES, h = n * HIST;
    this.lon = new Float64Array(n); this.lat = new Float64Array(n);
    this.age = new Float32Array(n); this.maxAge = new Float32Array(n);
    for (let i = 0; i < n; i++) this.maxAge[i] = 7000 + Math.random() * 8000; // ms: one long thread each
    this.axisSpeed = new Float32Array(n);
    this.bucket = new Uint8Array(n);
    this.calm = new Uint8Array(n);
    // the history, newest at hh[i]-1 (a ring of HIST): unit vectors for the globe, lon/lat for the map
    this.hx = new Float32Array(h); this.hy = new Float32Array(h); this.hz = new Float32Array(h);
    this.hlon = new Float32Array(h); this.hlat = new Float32Array(h);
    this.hb = new Uint8Array(h);
    this.hn = new Uint8Array(n); this.hh = new Uint8Array(n);
    this.sampleAcc = 0;
    this.batches = Array.from({ length: (N_BUCKETS + 1) * N_ALPHA }, () => ({ buf: new Float32Array(4096), n: 0, last: -1 }));
    this.dots = new Float32Array(2 * n); this.nDots = 0;
  }

  _readTheme() {
    const el = this.el;
    const t = this.theme = {
      sphere: cssVar(el, '--w-sphere', 'rgb(0, 0, 0)'),
      land: cssVar(el, '--w-land', 'rgb(39, 27, 16)'),
      coast: cssVar(el, '--w-coast', 'rgb(72, 52, 31)'),
      grat: cssVar(el, '--w-graticule', 'rgb(39, 27, 16)'),
      rim: cssVar(el, '--w-rim', 'rgb(120, 83, 44)'),
      accent: cssVar(el, '--w-accent', 'rgb(88, 200, 162)'),
      mark: cssVar(el, '--w-mark', 'rgb(199, 136, 66)'),
      ink: cssVar(el, '--h-ink', 'rgb(234, 167, 94)'),
      faint: cssVar(el, '--h-faint', 'rgb(72, 52, 31)'),
      backdrop: cssVar(el, '--h-backdrop', 'rgb(0, 0, 0)'),
      trailRgb: rgbOf(cssVar(el, '--w-trail', 'rgb(234, 167, 94)')),
      staleRgb: rgbOf(cssVar(el, '--w-stale', 'rgb(156, 106, 52)')),
      shadeRgb: rgbOf(cssVar(el, '--w-shade', 'rgb(56, 167, 132)')).split(',').map(Number),
      off: cssVar(el, '--h-off', 'rgb(72, 52, 31)'),
    };
    t.accentRgb = rgbOf(t.accent);
    t.calm = `rgba(${rgbOf(cssVar(el, '--w-calm', 'rgb(156, 106, 52)'))},0.35)`;
    t.edge = cssVar(el, '--w-edge', 'rgb(156, 106, 52)');
    t.font = getComputedStyle(el).fontFamily || 'sans-serif';
    this._styles();
    // the house hatching (§4.5): 135°, 1 px lines on a 5 px pitch, in the off colour
    const m = document.createElement('canvas');
    m.width = m.height = 5;
    const mc = m.getContext('2d');
    mc.strokeStyle = t.off; mc.lineWidth = 1;
    mc.beginPath(); mc.moveTo(-1, 6); mc.lineTo(6, -1); mc.stroke();
    this.missingTile = m;
  }

  _styles() {
    this.styles = trailStyles(this.stale, this.theme);
    // one stroke style per (bucket, alpha step)
    this.batchStyle = [];
    for (let b = 0; b <= N_BUCKETS; b++) {
      const s = this.styles[b];
      for (let a = 0; a < N_ALPHA; a++) this.batchStyle.push(`rgba(${s.rgb},${(s.a * (a + 1) / N_ALPHA).toFixed(3)})`);
    }
  }

  /** The palette changed: read the colours again and redraw. */
  retheme() {
    this._readTheme();
    this.resize();
  }

  // The land files are read and packed off the main thread (sphere.js as a worker), so
  // even the 1:10m coast never holds a frame; without workers, here.
  _loadLand(res) {
    if (this.lands[res]) return;
    this.lands[res] = 'loading';
    if (res === '110m') this.onStatus('coastlines', 'loading', 'Natural Earth 1:110m via world-atlas');
    const done = ({ packed, geo, error }) => {
      if (error) {
        this.lands[res] = null;
        if (res === '110m') this.onStatus('coastlines', 'error', `coastlines unavailable: ${error}`);
        return;
      }
      this.lands[res] = { packed, geo };
      this.onStatus('coastlines', 'ok', `Natural Earth 1:${res} (world-atlas)`);
      this._dirty = true;
    };
    const here = () => readLand(res).then(done, (e) => done({ error: e.message }));
    if (typeof Worker === 'undefined') return here();
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./sphere.js', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }) => this._landDone?.[data.res]?.(data);
      } catch { this.worker = null; return here(); }
    }
    (this._landDone ||= {})[res] = done;
    this.worker.postMessage({ res });
  }

  // ---------------------------------------------------------------- view
  /** Globe or map. The old picture fades out over --d-swap while the new one fades up. */
  setProjection(kind) {
    if (kind === this.projKind) return;
    this._crossfade(true);
    this.projKind = kind;
    this._dirty = true;
  }

  stopSpin(by = 'you moved the globe') {
    this._lastInput = performance.now();
    if (this.tour) { if (this.tour.held && this.heldLL === this.tour.held) this.setMarks({ held: null }); this.tour = null; }
    if (!this.spin) return;
    this.spin = false;
    this.spinStoppedBy = by;
    this.onInteract(by);
  }

  /** The wall: no pointer assumed, and the tour instead of the idle turn. */
  setWall(on) { this.wall = Boolean(on); }

  // One step of the wall's tour: glide to the next stop, then rest there.
  _tourStep(dt) {
    const cam = this.cam, T = (this.tour ||= { i: 0, rest: TOUR_DWELL_MS - 20000, glide: null, held: null });
    if (T.glide) {
      const g = T.glide;
      g.t += dt;
      const k = easeBoth(Math.min(1, g.t / GLIDE_MS));
      cam.state.yaw = cam.goal.yaw = g.from[0] + (g.to[0] - g.from[0]) * k;
      cam.state.pitch = cam.goal.pitch = g.from[1] + (g.to[1] - g.from[1]) * k;
      cam.state.logD = cam.goal.logD = g.from[2] + (g.to[2] - g.from[2]) * k;
      if (g.t < GLIDE_MS) return;
      T.glide = null; T.rest = 0;
      if (g.hold) { T.held = g.hold; this.setMarks({ held: g.hold }); }
      return;
    }
    if ((T.rest += dt) < TOUR_DWELL_MS) return;
    const jets = (this.aids?.jets || []).slice(0, 3);
    T.i = (T.i + 1) % (jets.length + 1);
    const J = jets[T.i - 1], next = J || jets[0];
    if (T.held && this.heldLL === T.held) this.setMarks({ held: null });
    T.held = null;
    const lon = next ? next.lon : -HOME[0], lat = J ? J.lat : next ? 30 * Math.sign(next.lat) : -HOME[1];
    const to = [this._near(-lon * RAD, cam.state.yaw), Math.max(-80 * RAD, Math.min(80 * RAD, -lat * RAD)), J ? -Math.log10(TOUR_ZOOM) : 0];
    this.anchor = null;
    T.glide = { t: 0, from: [cam.state.yaw, cam.state.pitch, cam.state.logD], to, hold: J ? [J.lon, J.lat] : null };
  }

  /** Home: the opening view, reached by the camera's own smoothing. */
  home() {
    this.cam.interrupt();
    this.anchor = null;
    this.cam.goal.yaw = this._near(HOME[0] * RAD, this.cam.state.yaw);
    this.cam.goal.pitch = HOME[1] * RAD;
    this.cam.goal.logD = 0;
  }
  /** Turn by degrees (keys). */
  turn(dLon, dLat) {
    this.stopSpin('you turned the globe');
    this.anchor = null;
    this.cam.turn(dLon * RAD, this.projKind === 'globe' ? -dLat * RAD : 0);
  }
  zoomBy(f, at) {
    if (this.projKind !== 'globe') return;
    this.stopSpin('you zoomed');
    const ll = at && this.invert(at[0], at[1]);
    this.anchor = ll ? { ll, x: at[0], y: at[1] } : null;
    this.cam.zoomBy(f);
  }
  /** The phone sheet covers this many px of the stage's bottom: the globe centres above it. */
  setInset(px) { px = Math.round(px); if (px !== this.inset) { this.inset = px; this._dirty = true; this._insetMoved = true; } }
  _near(a, ref) { return a + 2 * Math.PI * Math.round((ref - a) / (2 * Math.PI)); }

  resize() {
    const W = Math.max(1, this.el.clientWidth), H = Math.max(1, this.el.clientHeight);
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (W === this.W && H === this.H && dpr === this.dpr && this.baseCtx && !this._themeChanged) { this._dirty = true; return; }
    this.W = W; this.H = H; this.dpr = dpr;
    for (const c of [this.base, this.raster, this.trails, this.markLayer]) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      if (c.style) { c.style.width = `${W}px`; c.style.height = `${H}px`; }
    }
    this.baseCtx = this.base.getContext('2d');
    this.rasterCtx = this.raster.getContext('2d');
    this.trailCtx = this.trails.getContext('2d');
    this.markCtx = this.markLayer.getContext('2d');
    for (const ctx of [this.baseCtx, this.rasterCtx, this.trailCtx, this.markCtx]) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.missingPattern = this.rasterCtx.createPattern(this.missingTile, 'repeat');
    this._dirty = true;
    this._makeProjection();
    this._retarget();
  }

  _makeProjection() {
    const { W } = this, H = Math.max(1, this.H - (this.inset || 0)); // the part of the stage the phone sheet leaves open
    this.baseRadius = Math.min(W, H) * (W < 600 ? 0.47 : 0.44);
    const r0 = this.rot[0], r1 = this.rot[1];
    let p;
    if (this.projKind === 'globe') {
      const r = this.baseRadius * this.zoom;
      p = geoOrthographic().scale(r).translate([W / 2, H / 2]).rotate([r0, r1]).clipAngle(90);
      this.radius = r;
      this.bbox = [Math.max(0, W / 2 - r), Math.max(0, H / 2 - r), Math.min(W, W / 2 + r), Math.min(H, H / 2 + r)];
      const half = Math.hypot(W, H) / 2;
      this.visAngle = r > half ? Math.asin(half / r) : Math.PI / 2;
    } else {
      const s = Math.min(W / (2 * Math.PI), H / Math.PI) * 0.98;
      p = geoEquirectangular().scale(s).translate([W / 2, H / 2]).rotate([r0, 0]).precision(0.6);
      this.radius = s;
      this.bbox = [Math.max(0, W / 2 - Math.PI * s), Math.max(0, H / 2 - (Math.PI / 2) * s),
        Math.min(W, W / 2 + Math.PI * s), Math.min(H, H / 2 + (Math.PI / 2) * s)];
      this.visAngle = Math.PI;
    }
    this.proj = p;
    this.s = p.scale();
    this.tx = W / 2; this.ty = H / 2;
    this.path = geoPath(p, this.baseCtx);
    this.rpath = geoPath(p, this.rasterCtx);
    const R = r0 * RAD, P0 = (this.projKind === 'globe' ? -r1 : 0) * RAD;
    this.cR = Math.cos(R); this.sR = Math.sin(R); this.cP = Math.cos(P0); this.sP = Math.sin(P0);
    this.lam0 = -R;
    // the view's centre on the sphere, for spawning
    const cl = -r0 * RAD, cp = P0; // the centre is at longitude −rot[0], latitude −rot[1]
    this.cx3 = [Math.cos(cp) * Math.cos(cl), Math.cos(cp) * Math.sin(cl), Math.sin(cp)];
    this.view = { cR: this.cR, sR: this.sR, cP: this.cP, sP: this.sP, tx: this.tx, ty: this.ty, s: this.s, c: this.cx3, reach: this.visAngle + 2 * RAD, W, H: this.H };
  }

  // Project a unit vector (globe): returns z (≤0.02 = far side) and writes x, y.
  _proj3(x, y, z, out) {
    const px = this.cR * x - this.sR * y;
    out[0] = this.tx + this.s * (this.sR * x + this.cR * y);
    out[1] = this.ty - this.s * (this.cP * z - this.sP * px);
    return this.sP * z + this.cP * px;
  }
  _projMap(lon, lat, out) {
    out[0] = this.tx + this.s * wrap180(lon + this.rot[0]) * RAD;
    out[1] = this.ty - this.s * lat * RAD;
  }
  /** [lon, lat] to screen; false on the far side. */
  project(lon, lat, out) {
    if (this.projKind === 'globe') {
      const cp = Math.cos(lat * RAD);
      return this._proj3(cp * Math.cos(lon * RAD), cp * Math.sin(lon * RAD), Math.sin(lat * RAD), out) > 0.02;
    }
    this._projMap(lon, lat, out);
    return true;
  }

  _unproject(x, y, out) {
    const X = (x - this.tx) / this.s, Y = -(y - this.ty) / this.s;
    if (this.projKind === 'globe') {
      const rho = Math.hypot(X, Y);
      if (rho >= 0.995) return false;
      const cc = Math.sqrt(1 - rho * rho);
      const phi = Math.asin(cc * this.sP + Y * this.cP);
      const lam = Math.atan2(X, cc * this.cP - Y * this.sP);
      out[0] = wrap180((this.lam0 + lam) / RAD); out[1] = phi / RAD;
      return true;
    }
    const lat = Y / RAD, lam = X / RAD;
    if (lat > 90 || lat < -90 || lam > 180 || lam < -180) return false;
    out[0] = wrap180(lam - this.rot[0]); out[1] = lat;
    return true;
  }

  _inside(x, y) {
    if (this.projKind === 'globe') {
      const dx = x - this.tx, dy = y - this.ty;
      return dx * dx + dy * dy < this.radius * this.radius * 0.99;
    }
    const b = this.bbox;
    return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  }

  invert(x, y) {
    if (!this.proj || !this._inside(x, y)) return null;
    const out = [0, 0];
    return this._unproject(x, y, out) ? out : null;
  }

  /**
   * The rotation that puts [lon, lat] at screen (x, y) on a globe of radius r
   * (true grab: the point under the pointer stays under it). Null if no
   * rotation without roll can.
   */
  _solve(ll, x, y, r) {
    let X = (x - this.tx) / r, Y = -(y - this.ty) / r;
    const rho = Math.hypot(X, Y);
    if (rho > 0.98) { X *= 0.98 / rho; Y *= 0.98 / rho; }
    const Z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y));
    const R = Math.hypot(Z, Y), sl = Math.sin(ll[1] * RAD);
    if (Math.abs(sl) > R) return null;
    const base = Math.atan2(Y, Z), a = Math.asin(sl / R);
    const cur = -this.cam.goal.pitch; // φ0 = −pitch
    const c1 = a - base, c2 = Math.PI - a - base;
    const n1 = this._near(c1, cur), n2 = this._near(c2, cur);
    const phi0 = Math.abs(n1 - cur) <= Math.abs(n2 - cur) ? n1 : n2;
    if (Math.abs(phi0) > 85 * RAD) return null;
    const lam = Math.atan2(X, Z * Math.cos(phi0) - Y * Math.sin(phi0));
    return { yaw: lam - ll[0] * RAD, pitch: -phi0 };
  }

  /** The yaw that puts [lon, lat] at screen x, at this pitch; null if none on the near side. */
  _solveX(ll, x, pitch, r) {
    const X = (x - this.tx) / r, cp = Math.cos(ll[1] * RAD), sp = Math.sin(ll[1] * RAD);
    if (Math.abs(X) >= cp * 0.999) return null;
    const a = Math.asin(X / cp), phi0 = -pitch, cur = this.cam.goal.yaw;
    let best = null;
    for (const dl of [a, Math.PI - a]) {
      if (Math.sin(phi0) * sp + Math.cos(phi0) * cp * Math.cos(dl) <= 0.02) continue; // far side
      const yaw = this._near(dl - ll[0] * RAD, cur);
      if (best == null || Math.abs(yaw - cur) < Math.abs(best - cur)) best = yaw;
    }
    return best;
  }

  // ---------------------------------------------------------------- data
  setField(field, { stale = false, soft = false } = {}) {
    const first = !this.field;
    const changed = !first && !soft && (this.field.kind !== field.kind || this.field.level !== field.level || this.field.rampMax !== field.rampMax);
    if (changed) this._crossfade(false);
    this.field = field;
    this.mode = field.kind;
    if (stale !== this.stale) { this.stale = stale; this._styles(); }
    this.missingGeo = this._missingGeometry(field);
    this.packedMissing = this.missingGeo && pack(this.missingGeo.coordinates);
    this.aids = field.kind === 'wind' ? coreAids(field) : null;
    this.packedOutline = this.aids?.segs.length ? pack(this.aids.segs, { lines: true }) : null;
    this.core = field.kind === 'wind' ? coreMask(field) : null;
    this._dirty = true;
    this._retarget();
    if (first) this._seed();
  }

  /** The hour shown: night is shaded for it. */
  setTime(ms) {
    if (!(ms > 0) || ms === this.timeMs) return;
    this.timeMs = ms;
    this.sun = unit(...subsolar(ms));
    this._dirty = true;
  }
  /** Whether the Sun is down at [lon, lat] at the hour shown. */
  isNight(lon, lat) {
    if (!this.sun) return false;
    const u = unit(lon, lat), S = this.sun;
    return u[0] * S[0] + u[1] * S[1] + u[2] * S[2] < 0;
  }

  setStale(stale) {
    if (stale === this.stale) return;
    this.stale = stale;
    this._styles();
  }
  /** Draw the hatching where data is absent (off while the first file is still on its way). */
  setShowMissing(on) { if (on !== this.showMissing) { this.showMissing = on; this._dirty = true; } }

  /** Where the field has no data, as lon/lat rectangles on a 2.5° lattice. */
  _missingGeometry(f) {
    const polys = [];
    const out = this.uv;
    let any = false;
    for (let i = 0; i < 72; i++) {
      const s = -90 + i * 2.5, n = s + 2.5, c = s + 1.25;
      let runStart = null;
      for (let j = 0; j <= 144; j++) {
        const lon = -180 + j * 2.5 + 1.25;
        const miss = j < 144 && !sampleField(f, lon, c, out);
        if (miss && runStart === null) runStart = j;
        if (!miss && runStart !== null) {
          for (let a = runStart; a < j; a += 36) {
            const b = Math.min(j, a + 36);
            polys.push([rectRing(-180 + a * 2.5, -180 + b * 2.5, s, n)]);
          }
          any = true;
          runStart = null;
        }
      }
    }
    return any ? { type: 'MultiPolygon', coordinates: polys } : null;
  }

  /** A held point (the instrument reads it) and the hovered point. */
  setMarks({ held = this.heldLL, hover = this.hoverLL } = {}) {
    this.heldLL = held; this.hoverLL = hover;
    this._marksDirty = true;
  }

  // Snapshot the picture as it is into the ghost layer and fade it out (--d-swap, --e-in);
  // the live layers fade up (--d-move, --e-out). base too when the projection changes.
  _crossfade(all) {
    const g = this.ghost;
    if (!this.W || !g.getContext) return;
    g.width = this.trails.width; g.height = this.trails.height;
    const c = g.getContext('2d');
    if (all) { c.drawImage(this.base, 0, 0); }
    c.drawImage(this.raster, 0, 0); c.drawImage(this.trails, 0, 0);
    if (!g.style || this.reduced) return;
    g.style.transition = 'none'; g.style.opacity = '1';
    const live = all ? [this.base, this.raster, this.trails] : [this.raster, this.trails];
    for (const l of live) { l.style.transition = 'none'; l.style.opacity = '0'; }
    void g.offsetWidth;
    requestAnimationFrame(() => {
      g.style.transition = 'opacity var(--d-swap) var(--e-in)'; g.style.opacity = '0';
      setTimeout(() => { for (const l of live) { l.style.transition = 'opacity var(--d-move) var(--e-out)'; l.style.opacity = '1'; } }, 120);
    });
  }

  // ---------------------------------------------------------------- drawing
  // Natural Earth 1:110m for the whole globe, 1:50m from the hemisphere, 1:10m from four times
  // closer (art direction §7.6.2); the flat map keeps 1:110m.
  _coastRes() {
    if (this.projKind !== 'globe' || this.zoom < COAST_50M) return '110m';
    return this.zoom < COAST_10M ? '50m' : '10m';
  }

  _renderBase() {
    const ctx = this.baseCtx, t = this.theme;
    if (!ctx || !this.proj) return;
    ctx.clearRect(0, 0, this.W, this.H);
    const globe = this.projKind === 'globe';
    const res = this._coastRes();
    if (this.lands[res] === undefined) this._loadLand(res);
    const veil = this._nightVeil();
    if (!globe) {
      const path = this.path, sphere = { type: 'Sphere' };
      ctx.beginPath(); path(sphere); ctx.fillStyle = t.sphere; ctx.fill();
      ctx.beginPath(); path(this.graticule); ctx.strokeStyle = t.grat; ctx.lineWidth = 0.5; ctx.stroke();
      const geo = this.lands['110m']?.geo;
      if (geo) { ctx.beginPath(); path(geo); ctx.fillStyle = t.land; ctx.fill(); }
      this._drawVeil(ctx, veil);
      if (geo) { ctx.strokeStyle = t.coast; ctx.lineWidth = 0.7; ctx.stroke(); }
      this._landShown = null;
      return;
    }
    // until a finer file has arrived, the next coarser one
    let land = null;
    for (let k = COASTS.indexOf(res); k >= 0 && !land; k--) if (this.lands[COASTS[k]]?.packed) { land = this.lands[COASTS[k]]; this._coastDrawn = COASTS[k]; }
    // a change of coast crossfades over --d-swap (§5.3.5): the old one drawn here, the new over it
    const now = performance.now();
    if (land !== this._landShown) {
      this._fade = this._landShown ? { from: this._landShown, t0: now } : null;
      this._landShown = land;
    }
    const k = this._fade ? easeBoth(Math.min(1, (now - this._fade.t0) / COAST_FADE_MS)) : 1;
    if (k >= 1) this._fade = null;
    this._globeLayer(ctx, this._fade ? this._fade.from : land, veil);
    if (this._fade) {
      const sc = (this._scratch ||= document.createElement('canvas'));
      if (sc.width !== this.base.width || sc.height !== this.base.height) { sc.width = this.base.width; sc.height = this.base.height; }
      const x = sc.getContext('2d');
      x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); x.clearRect(0, 0, this.W, this.H);
      this._globeLayer(x, land, veil);
      ctx.globalAlpha = k; ctx.drawImage(sc, 0, 0, this.W, this.H); ctx.globalAlpha = 1;
    }
    ctx.beginPath(); ctx.arc(this.tx, this.ty, this.s, 0, 2 * Math.PI); ctx.strokeStyle = t.rim; ctx.lineWidth = 1; ctx.stroke();
  }

  /** The globe's ground: the sea, the graticule, the land, night over them, then the coast on top. */
  _globeLayer(ctx, land, veil) {
    const t = this.theme, v = this.view;
    ctx.beginPath(); ctx.arc(this.tx, this.ty, this.s, 0, 2 * Math.PI); ctx.fillStyle = t.sphere; ctx.fill();
    ctx.beginPath(); trace(ctx, this.packedGrat, v); ctx.strokeStyle = t.grat; ctx.lineWidth = 0.5; ctx.stroke();
    if (land) { ctx.beginPath(); trace(ctx, land.packed, v); ctx.fillStyle = t.land; ctx.fill('evenodd'); }
    this._drawVeil(ctx, veil);
    if (land) { ctx.strokeStyle = t.coast; ctx.lineWidth = 0.7; ctx.stroke(); } // the land's path is still the current one
  }

  /**
   * Night (§4.3.2), as the solar system shades its Earth: the night side is the backdrop and one step toward
   * the ink, so it stays a disc and never a hole, and it falls to the day side through a soft terminator, one
   * smooth function of the Sun's height (no crease, no line). It is worked out on a coarse grid of the view
   * (a soft edge needs no more) and drawn over the ground, under the coast and the threads.
   */
  _nightVeil() {
    if (!this.sun) return null;
    const globe = this.projKind === 'globe', b = this.bbox;
    const step = globe ? Math.max(4, Math.min(24, this.radius * 0.045)) : 8;
    const w = Math.ceil((b[2] - b[0]) / step) + 1, h = Math.ceil((b[3] - b[1]) / step) + 1;
    const c = (this._veil ||= document.createElement('canvas'));
    if (c.width !== w || c.height !== h || !this._veilImg) { c.width = w; c.height = h; this._veilImg = new ImageData(w, h); }
    const img = this._veilImg, d = img.data, S = this.sun, s = this.s, n = this._nightRgb();
    let Sx, Sy, Sz;
    if (globe) { // the Sun in the view's frame: x right, y up, z toward the viewer
      const px = this.cR * S[0] - this.sR * S[1];
      Sx = this.sR * S[0] + this.cR * S[1]; Sy = this.cP * S[2] - this.sP * px; Sz = this.sP * S[2] + this.cP * px;
    }
    for (let j = 0, o = 0; j < h; j++) {
      const y = b[1] + (j + 0.5) * step;
      const lat = -(y - this.ty) / s, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i < w; i++, o += 4) {
        const x = b[0] + (i + 0.5) * step;
        let mu;
        if (globe) {
          let X = (x - this.tx) / s, Y = -(y - this.ty) / s;
          const rr = X * X + Y * Y;
          if (rr > 1) { const r = Math.sqrt(rr); X /= r; Y /= r; } // past the limb, the limb's value: no dark fringe
          mu = Sx * X + Sy * Y + Sz * Math.sqrt(Math.max(0, 1 - X * X - Y * Y));
        } else {
          const lon = (x - this.tx) / s - this.rot[0] * RAD;
          mu = cl * Math.cos(lon) * S[0] + cl * Math.sin(lon) * S[1] + sl * S[2];
        }
        const e = Math.max(0, Math.min(1, (mu + NIGHT_SOFT) / (2 * NIGHT_SOFT))), a = 1 - e * e * (3 - 2 * e);
        d[o] = n[0]; d[o + 1] = n[1]; d[o + 2] = n[2]; d[o + 3] = 255 * NIGHT_ALPHA * a;
      }
    }
    c.getContext('2d').putImageData(img, 0, 0);
    return { c, x: b[0], y: b[1], w: w * step, h: h * step };
  }
  // Darkening toward the night colour, never lightening: where the ground is the backdrop already (the night
  // palette's sea) it stays, so the night side never reads as the lit one.
  _drawVeil(ctx, veil) {
    if (!veil) return;
    ctx.save();
    ctx.beginPath();
    if (this.projKind === 'globe') ctx.arc(this.tx, this.ty, this.s, 0, 2 * Math.PI);
    else ctx.rect(this.bbox[0], this.bbox[1], this.bbox[2] - this.bbox[0], this.bbox[3] - this.bbox[1]);
    ctx.clip();
    ctx.globalCompositeOperation = 'darken'; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(veil.c, veil.x, veil.y, veil.w, veil.h);
    ctx.restore();
  }
  /** The night side's colour: the backdrop and one step toward the ink, 0.12 of the way in sRGB (as the solar system's). */
  _nightRgb() {
    const t = this.theme, key = `${t.backdrop}|${t.ink}`;
    if (this._night?.key !== key) {
      const b = rgbOf(t.backdrop).split(',').map(Number), k = rgbOf(t.ink).split(',').map(Number);
      this._night = { key, rgb: b.map((x, i) => Math.round(x + (k[i] - x) * 0.12)) };
    }
    return this._night.rgb;
  }

  /** Shear shading, the hatching where there is no data, and the 80° edge (dashed). */
  _renderOverlay(step) {
    const ctx = this.rasterCtx, { W, H } = this;
    if (!ctx || !this.rpath) return;
    ctx.clearRect(0, 0, W, H);
    const f = this.field;
    if (f && this.mode === 'shear') this._renderShade(step);
    const globe = this.projKind === 'globe';
    if (this.missingGeo && this.showMissing) {
      ctx.beginPath();
      if (globe) trace(ctx, this.packedMissing, this.view); else this.rpath(this.missingGeo);
      ctx.fillStyle = this.missingPattern; ctx.fill('evenodd');
    }
    ctx.beginPath();
    if (globe) trace(ctx, this.packedEdges, this.view); else this.rpath(this.edges);
    if (ctx.setLineDash) ctx.setLineDash([2, 3]);
    ctx.strokeStyle = this.theme.edge; ctx.lineWidth = 1; ctx.stroke();
    if (ctx.setLineDash) ctx.setLineDash([]);
  }

  _renderShade(step) {
    const ctx = this.rasterCtx, { W, H } = this, f = this.field;
    const w = Math.ceil(W / step), h = Math.ceil(H / step);
    const shade = new ImageData(w, h);
    const sd = shade.data, uv = this.uv, col = this.theme.shadeRgb, ll = this.pt, rmax = f.rampMax;
    for (let y = 0; y < h; y++) {
      const py = (y + 0.5) * step;
      for (let x = 0; x < w; x++) {
        const px = (x + 0.5) * step;
        if (!this._inside(px, py) || !this._unproject(px, py, ll)) continue;
        if (!sampleField(f, ll[0], ll[1], uv)) continue;
        const o = (y * w + x) * 4;
        sd[o] = col[0]; sd[o + 1] = col[1]; sd[o + 2] = col[2];
        sd[o + 3] = 140 * Math.min(1, Math.hypot(uv[0], uv[1]) / rmax);
      }
    }
    this.smallShade.width = w; this.smallShade.height = h;
    this.smallShade.getContext('2d').putImageData(shade, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.smallShade, 0, 0, W, H);
  }

  /** The held and hovered points, and at region scale the model's grid points and a few places. */
  _renderMarks() {
    const ctx = this.markCtx, p = this.pt, t = this.theme;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.W, this.H);
    if (!this.proj) return;
    const band = this.projKind === 'globe' ? bandOf(this.zoom) : 'globe';
    this.labels = [];
    if (band === 'region') {
      // the model's grid: every point a faint dot, so the 5° spacing is seen (two fills for all)
      const gx = (this._grid ||= gridUnits()), xy = (this._gridXY ||= new Float32Array(2 * gx.length / 3));
      let n = 0;
      for (let k = 0; k < gx.length; k += 3) {
        if (this._proj3(gx[k], gx[k + 1], gx[k + 2], p) <= 0.02 || p[0] < -4 || p[1] < -4 || p[0] > this.W + 4 || p[1] > this.H + 4) continue;
        xy[n++] = p[0]; xy[n++] = p[1];
      }
      for (const [half, color] of [[2.5, t.backdrop], [1.5, t.mark]]) {
        ctx.beginPath();
        for (let k = 0; k < n; k += 2) ctx.rect(xy[k] - half, xy[k + 1] - half, 2 * half, 2 * half);
        ctx.fillStyle = color; ctx.fill();
      }
      // at most six places, by rank, none overlapping another
      const fs = Math.round(12 * (this.rootScale || 1));
      const boxes = [];
      for (const [name, lon, lat] of PLACES) {
        if (boxes.length >= 6) break;
        if (!this.project(lon, lat, p)) continue;
        const sp = this._labelSprite(name, fs);
        if (!sp) { this._marksDirty = true; continue; } // set one name a frame; this one comes next frame
        const w = sp.textWidth, x = p[0], y = p[1];
        let bx = x + 8;
        if (bx + w > this.W - 24) bx = x - 8 - w;
        const box = [Math.min(x - 3, bx) - 4, y - fs / 2 - 4, Math.max(x + 3, bx + w) + 4, y + fs / 2 + 4];
        if (box[0] < 24 || box[2] > this.W - 24 || box[1] < 24 || box[3] > this.H - 112) continue; // clear of the caption and the corner
        if (boxes.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
        boxes.push(box);
        ctx.fillStyle = t.ink; ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        ctx.drawImage(sp, bx - 8, y - fs / 2 - 8, w + 16, fs + 16);
        this.labels.push(name);
      }
    }
    if (this.projKind === 'globe') this._renderAids(ctx);
    const ring = (ll, color, r, w) => {
      if (!ll || !this.project(ll[0], ll[1], p)) return;
      ctx.strokeStyle = color; ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI); ctx.stroke();
      ctx.fillStyle = color; ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
    };
    if (this.hoverLL && !sameLL(this.hoverLL, this.heldLL)) ring(this.hoverLL, t.mark, 6, 1);
    ring(this.heldLL, t.ink, 7, 1.5);
    if (this.focusCross) { // keyboard: the centre is the point Enter holds
      ctx.strokeStyle = t.ink; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(this.tx - 12, this.ty); ctx.lineTo(this.tx - 4, this.ty); ctx.moveTo(this.tx + 4, this.ty); ctx.lineTo(this.tx + 12, this.ty);
      ctx.moveTo(this.tx, this.ty - 12); ctx.lineTo(this.tx, this.ty - 4); ctx.moveTo(this.tx, this.ty + 4); ctx.lineTo(this.tx, this.ty + 12); ctx.stroke();
    }
  }

  /**
   * The aids of a hemisphere (§9.3), labelled once: the 50 m/s line round the jet's core, and the
   * jet's name at its fastest point in view.
   */
  _renderAids(ctx) {
    const t = this.theme, p = this.pt, fs = Math.round(12 * (this.rootScale || 1));
    const label = (text, x, y, alpha) => {
      const sp = this._labelSprite(text, fs);
      if (!sp) { this._marksDirty = true; return; }
      ctx.globalAlpha = alpha; ctx.drawImage(sp, x - 8, y - fs / 2 - 8, sp.textWidth + 16, fs + 16); ctx.globalAlpha = 1;
    };
    const onStage = (x, y, w) => x > 24 && x + w < this.W - 24 && y > 24 && y < this.H - 112;
    // the hemisphere: the 50 m/s line round the jet's core, and the jet's name
    const h = inBand(this.zoom, COAST_50M, 3.5);
    if (!this.aids || h <= 0 || this.stale) return;
    if (this.packedOutline) {
      ctx.beginPath(); trace(ctx, this.packedOutline, this.view);
      ctx.globalAlpha = 0.75 * h; ctx.strokeStyle = t.ink; ctx.lineWidth = 1; ctx.setLineDash?.([4, 3]); ctx.stroke(); ctx.setLineDash?.([]); ctx.globalAlpha = 1;
    }
    const jet = this.aids.jets.find((J) => this._proj3(...J.u, p) > 0.2 && onStage(p[0], p[1], 120));
    if (!jet) return;
    this._proj3(...jet.u, p);
    ctx.globalAlpha = h; ctx.fillStyle = t.ink; ctx.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3); ctx.globalAlpha = 1;
    const name = `${jetName(jet.lat)[0].toUpperCase()}${jetName(jet.lat).slice(1)} · dashes at 50 m/s`;
    label(name, p[0] + 14, p[1], h); // clear of a held ring
  }

  /** A place's name on its halo, set once (a font, a measure and a blur every frame are costly), at the device's pixels. */
  _labelSprite(name, fs) {
    const t = this.theme, key = `${name}|${fs}|${t.font}|${t.ink}|${t.backdrop}|${this.dpr}`;
    const cache = (this._sprites ||= new Map());
    let c = cache.get(key);
    if (c) return c;
    if (this._spriteMade === this._frameNo) return null;
    this._spriteMade = this._frameNo;
    c = document.createElement('canvas');
    const d = this.dpr || 1, font = `500 ${fs}px ${t.font}`;
    let x = c.getContext('2d');
    x.font = font;
    const w = c.textWidth = x.measureText(name).width;
    c.width = Math.ceil((w + 16) * d); c.height = Math.ceil((fs + 16) * d); // resizing resets the context
    x = c.getContext('2d');
    x.setTransform(d, 0, 0, d, 0, 0);
    x.font = font; x.textBaseline = 'middle'; x.fillStyle = t.ink;
    x.shadowColor = t.backdrop; x.shadowBlur = 6 * d; x.fillText(name, 8, 8 + fs / 2);
    x.shadowBlur = 2 * d; x.fillText(name, 8, 8 + fs / 2);
    if (cache.size > 200) cache.clear();
    cache.set(key, c);
    return c;
  }

  // ---------------------------------------------------------------- parcels
  _visibleArea() {
    const b = this.bbox;
    let area = (b[2] - b[0]) * (b[3] - b[1]);
    if (this.projKind === 'globe') area = Math.min(area, Math.PI * this.radius * this.radius);
    return area;
  }
  // Parcels live on a cap a little wider than what is seen, so a turn brings
  // threads that are already grown into view.
  // When the whole globe is in view they live everywhere: any turn finds them grown.
  _capAngle() { return this.projKind !== 'globe' || this.visAngle > 80 * RAD ? Math.PI : this.visAngle + Math.min(40 * RAD, this.visAngle * 0.5); }

  _retarget() {
    if (!this.proj) return;
    const density = (this.field?.density ?? 1) * (this.reduced ? 0.5 : 1);
    const cap = this._capAngle(), vis = this.projKind === 'globe' ? this.visAngle : Math.PI;
    const ratio = (1 - Math.cos(cap)) / (1 - Math.cos(vis));
    // closer in, each thread is longer on screen (√zoom), so fewer of them keep the same weave
    const zf = this.projKind === 'globe' ? Math.max(1, this.zoom) : 1;
    const onScreen = Math.min(11000, (this._visibleArea() * density) / (AREA_PER_PARTICLE * zf));
    const target = Math.round(Math.max(MIN_PARTICLES * density, Math.min(MAX_PARTICLES, onScreen * ratio)));
    this.cap = cap;
    if (this.active && Math.abs(target - this.target) < 0.05 * this.target) return; // small changes wait: no churn while zooming
    this.target = target;
    // new parcels start as spent ones, and the frame loop brings them in a few hundred at a time
    if (this.field && this.active < this.target) for (let i = this.active; i < this.target; i++) { this.hn[i] = 0; this.age[i] = this.maxAge[i] + 1; }
    if (this.field) this.active = this.target;
  }

  _seed() {
    if (!this.proj || !this.field) return;
    this.active = this.target;
    for (let i = 0; i < this.active; i++) {
      this._spawn(i);
      this.age[i] = Math.random() * this.maxAge[i];
    }
  }

  _spawn(i) {
    const f = this.field, uv = this.uv;
    this.hn[i] = 0; this.hh[i] = 0; this.age[i] = 0; this.axisSpeed[i] = 0;
    if (!f) return false;
    const cap = this.cap ?? Math.PI, c = this.cx3;
    // an orthonormal frame round the view's centre
    const ax = Math.abs(c[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let ux = ax[1] * c[2] - ax[2] * c[1], uy = ax[2] * c[0] - ax[0] * c[2], uz = ax[0] * c[1] - ax[1] * c[0];
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = c[1] * uz - c[2] * uy, vy = c[2] * ux - c[0] * uz, vz = c[0] * uy - c[1] * ux;
    const cmin = Math.cos(cap);
    for (let tries = 0; tries < 8; tries++) {
      const ct = 1 - Math.random() * (1 - cmin), st = Math.sqrt(1 - ct * ct), ph = Math.random() * 2 * Math.PI;
      const a = st * Math.cos(ph), b = st * Math.sin(ph);
      const x = ct * c[0] + a * ux + b * vx, y = ct * c[1] + a * uy + b * vy, z = ct * c[2] + a * uz + b * vz;
      const lat = Math.asin(Math.max(-1, Math.min(1, z))) / RAD, lon = Math.atan2(y, x) / RAD;
      if (Math.abs(lat) >= LAT_LIMIT) continue;
      if (!sampleField(f, lon, lat, uv)) continue;
      this.lon[i] = lon; this.lat[i] = lat;
      return true;
    }
    this.age[i] = this.maxAge[i] + 1; // try again next frame
    return false;
  }

  // ---------------------------------------------------------------- the frame
  _frame(ts) {
    requestAnimationFrame(this._frame);
    this._frameNo = (this._frameNo || 0) + 1;
    const dt = this._lastTs ? Math.max(1, Math.min(50, ts - this._lastTs)) : 16.7;
    this._lastTs = ts;
    const cam = this.cam;

    const before = [cam.state.yaw, cam.state.pitch, cam.state.logD]; // before the idle turn or the tour moves it
    // the wall's tour goes on after two quiet minutes
    if (this.wall && !this.spin && !this.reduced && !cam.held && ts - (this._lastInput || 0) > REST_MS) this.spin = true;
    // the idle turn: rest, then 20° over 6 s, until the first touch; on the wall, the tour
    if (this.spin && this.projKind === 'globe' && !cam.held && this.wall) this._tourStep(dt);
    else if (this.spin && this.projKind === 'globe' && !cam.held) {
      const t0 = this._spinT, t1 = (this._spinT = (t0 + dt) % (REST_MS + GLIDE_MS));
      const at = (t) => easeBoth(Math.max(0, Math.min(1, (t - REST_MS) / GLIDE_MS)));
      const d = GLIDE_DEG * RAD * ((t1 < t0 ? 1 : at(t1)) - at(t0));
      if (d > 0) { cam.state.yaw += d; cam.goal.yaw += d; }
    }

    // the camera
    cam.step(dt, ts);
    if (this.projKind !== 'globe') { cam.state.pitch = cam.goal.pitch = 0; cam.state.logD = cam.goal.logD = 0; }
    this.zoom = 10 ** -cam.state.logD;
    this.rot[0] = wrap180(cam.state.yaw / RAD);
    this.rot[1] = cam.state.pitch / RAD;
    if (this.anchor && this.projKind === 'globe') {
      // zoom toward the pointer: the place under it stays there
      const sol = this._solve(this.anchor.ll, this.anchor.x, this.anchor.y, this.baseRadius * this.zoom);
      if (sol) {
        cam.state.yaw = cam.goal.yaw = this._near(sol.yaw, cam.state.yaw);
        cam.state.pitch = cam.goal.pitch = Math.max(-85 * RAD, Math.min(85 * RAD, sol.pitch));
        this.rot[0] = wrap180(cam.state.yaw / RAD); this.rot[1] = cam.state.pitch / RAD;
      }
      if (Math.abs(cam.goal.logD - cam.state.logD) < 1e-4) this.anchor = null;
    }
    const moved = Math.abs(cam.state.yaw - before[0]) + Math.abs(cam.state.pitch - before[1]) + Math.abs(cam.state.logD - before[2]) > 1e-7;
    const moving = cam.held || Boolean(cam.velocity) || Boolean(cam.flight) || Math.abs(cam.goal.logD - cam.state.logD) > 2e-3
      || Math.abs(cam.goal.yaw - cam.state.yaw) + Math.abs(cam.goal.pitch - cam.state.pitch) > 2e-3;
    // fewer, shorter threads while it moves; back over --d-move once settled
    this.motion = moving ? 1 - (1 - this.motion) * Math.pow(2, -dt / 40) : this.motion * Math.pow(2, -dt / 100);
    if (this.motion < 0.01) this.motion = 0;

    if (moved || this._dirty) {
      const zoomChanged = Math.abs(cam.state.logD - before[2]) > 1e-7 || this._insetMoved;
      this._insetMoved = false;
      this._makeProjection();
      if (zoomChanged) this._retarget();
      this._renderBase();
      this._renderOverlay(this.motion > 0.05 ? 8 : 3);
      this._marksDirty = true;
      this._dirty = false;
      this._fine = this.motion <= 0.05;
      this.onView(this.viewInfo());
    } else {
      if (this._fade) this._renderBase(); // a coast still crossfading after the camera has stopped
      if (!this._fine && this.motion <= 0.05) { this._renderOverlay(3); this._fine = true; this._marksDirty = true; this.onView(this.viewInfo()); }
    }
    if (this._marksDirty) { this._marksDirty = false; this._renderMarks(); }

    const t0 = performance.now();
    this._threads(dt);
    // keep it smooth: on a slow device draw fewer threads rather than drop frames
    this.ema = 0.9 * this.ema + 0.1 * (performance.now() - t0);
    if (++this._adapt >= 30) {
      this._adapt = 0;
      if (this.ema > 9 && this.budget > 0.3) this.budget *= 0.85;
      else if (this.ema < 5 && this.budget < 1) this.budget = Math.min(1, this.budget * 1.1);
    }
  }

  viewInfo() {
    return { zoom: this.zoom, band: this.projKind === 'globe' ? bandOf(this.zoom) : 'globe', centre: [wrap180(-this.rot[0]), -this.rot[1]], moving: this.motion > 0, labels: this.labels || [] };
  }

  _threads(dt) {
    const ctx = this.trailCtx, { W, H } = this;
    ctx.clearRect(0, 0, W, H);
    this.drawnSegments = 0;
    const f = this.field;
    if (!f || !this.active || !(f.coverage > 0)) return;
    const uv = this.uv, rmax = f.rampMax, tmp = this.uv2 ||= new Float64Array(2);
    const jet = this.mode === 'wind' && !this.stale && this.core, core = this.core;
    const kpx = VEL * (this.baseRadius / 400) * Math.sqrt(this.projKind === 'globe' ? this.zoom : 1) * (dt / 16.7);
    const kDeg = kpx / (this.s * RAD);
    const globe = this.projKind === 'globe';
    const cap = Math.cos(this.cap ?? Math.PI), c3 = this.cx3;
    const { hx, hy, hz, hlon, hlat, hb, hn, hh } = this;

    // 1) move every parcel; every SAMPLE_MS each one adds its place to its history
    this.sampleAcc += dt;
    const push = this.sampleAcc >= SAMPLE_MS;
    if (push) this.sampleAcc %= SAMPLE_MS;
    let spawns = SPAWNS_PER_FRAME; // a turn or a zoom can spend thousands at once: they come back over frames
    for (let i = 0; i < this.active; i++) {
      this.age[i] += dt;
      if (this.age[i] > this.maxAge[i]) { if (spawns-- > 0) this._spawn(i); continue; }
      const lon = this.lon[i], lat = this.lat[i];
      if (!sampleField(f, lon, lat, uv)) { this._spawn(i); continue; }
      const speed = Math.sqrt(uv[0] * uv[0] + uv[1] * uv[1]);
      if (speed < CALM_MS) { this.calm[i] = 1; hn[i] = 0; continue; }
      this.calm[i] = 0;
      const nlat = lat + uv[1] * kDeg;
      let nlon = lon + (uv[0] * kDeg) / Math.max(0.2, Math.cos(lat * RAD));
      if (nlat > 89 || nlat < -89) { this._spawn(i); continue; }
      if (nlon > 180) nlon -= 360; else if (nlon < -180) nlon += 360;
      this.lon[i] = nlon; this.lat[i] = nlat;
      let axis = false;
      if (jet && speed >= JET_CORE_MS && onCore(core, nlon, nlat)) {
        if (onSpine(f, lon, lat, uv[0], uv[1], tmp)) { axis = true; this.axisSpeed[i] = Math.max(this.axisSpeed[i], speed); }
        else axis = this.axisSpeed[i] > 0 && speed >= this.axisSpeed[i] - AXIS_TOL_MS;
      }
      if (!axis) this.axisSpeed[i] = 0;
      this.bucket[i] = axis ? ACCENT : Math.min(N_BUCKETS - 1, (speed / rmax * N_BUCKETS) | 0);
      if (push) {
        const k = i * HIST + hh[i], cp = Math.cos(nlat * RAD);
        hx[k] = cp * Math.cos(nlon * RAD); hy[k] = cp * Math.sin(nlon * RAD); hz[k] = Math.sin(nlat * RAD);
        hlon[k] = nlon; hlat[k] = nlat; hb[k] = this.bucket[i];
        hh[i] = (hh[i] + 1) % HIST;
        if (hn[i] < HIST) hn[i]++;
        // a parcel the camera has left far behind starts again where the view is
        if (globe && hx[k] * c3[0] + hy[k] * c3[1] + hz[k] * c3[2] < cap) this.age[i] = this.maxAge[i] + 1;
      }
    }

    // 2) project every history as the camera is now, batched by lightness and alpha
    const m = this.motion;
    const drawN = Math.round(this.active * (1 - 0.6 * m) * this.budget);
    const L = HIST * (1 - 0.5 * m);
    const frac = this.sampleAcc / SAMPLE_MS;
    const batches = this.batches;
    for (const b of batches) { b.n = 0; b.last = -1; }
    this.nDots = 0;
    const p = this.pt, seam = W / 3, cx = this.tx, cy = this.ty;
    const r2 = this.radius * this.radius || 1;
    const edgeA = (x, y) => {
      if (!globe) return 1;
      const dx = x - cx, dy = y - cy, z = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / r2));
      return z >= 0.8 ? 1 : Math.pow(z / 0.8, 1.6);
    };
    let segs = 0;
    for (let i = 0; i < drawN; i++) {
      const age = this.age[i];
      if (age > this.maxAge[i]) continue;
      const life = Math.min(1, (this.maxAge[i] - age) / 1000, age / 300);
      let x0, y0;
      if (globe) {
        const cp = Math.cos(this.lat[i] * RAD), lo = this.lon[i] * RAD;
        if (this._proj3(cp * Math.cos(lo), cp * Math.sin(lo), Math.sin(this.lat[i] * RAD), p) <= 0.02) continue;
      } else this._projMap(this.lon[i], this.lat[i], p);
      x0 = p[0]; y0 = p[1];
      if (x0 < -50 || y0 < -50 || x0 > W + 50 || y0 > H + 50) continue;
      if (this.calm[i]) { this.dots[this.nDots++] = x0; this.dots[this.nDots++] = y0; continue; }
      let bk = this.bucket[i];
      const n = Math.min(hn[i], Math.ceil(L));
      const baseI = i * HIST;
      for (let k = 0; k < n; k++) {
        const j = baseI + ((hh[i] - 1 - k + 2 * HIST) % HIST);
        let x1, y1;
        if (globe) {
          if (this._proj3(hx[j], hy[j], hz[j], p) <= 0.02) break;
          x1 = p[0]; y1 = p[1];
        } else {
          this._projMap(hlon[j], hlat[j], p);
          x1 = p[0]; y1 = p[1];
          if (Math.abs(x1 - x0) > seam) break;
        }
        const tail = 1 - (k + frac) / L;
        if (tail <= 0) break;
        const a = life * tail * edgeA(x0, y0);
        const lvl = Math.min(N_ALPHA - 1, (a * N_ALPHA) | 0);
        if (a * N_ALPHA >= 0.5) {
          const B = batches[bk * N_ALPHA + lvl];
          const key = i * HIST + k;
          if (B.n + 6 > B.buf.length) { const nb = new Float32Array(B.buf.length * 2); nb.set(B.buf); B.buf = nb; }
          if (B.last !== key - 1) { B.buf[B.n++] = NaN; B.buf[B.n++] = x0; B.buf[B.n++] = y0; }
          B.buf[B.n++] = x1; B.buf[B.n++] = y1;
          B.last = key;
          segs++;
        }
        x0 = x1; y0 = y1; bk = hb[j];
      }
    }
    this.drawnSegments = segs;

    // 3) draw: dim first, the accent last (on top)
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let bi = 0; bi < batches.length; bi++) {
      const B = batches[bi];
      if (!B.n) continue;
      const st = this.styles[(bi / N_ALPHA) | 0];
      ctx.strokeStyle = this.batchStyle[bi];
      ctx.lineWidth = st.width * Math.sqrt(Math.min(2, this.rootScale || 1)); // a little heavier at wall sizes
      ctx.beginPath();
      const buf = B.buf;
      for (let q = 0; q < B.n;) {
        if (buf[q] !== buf[q]) { ctx.moveTo(buf[q + 1], buf[q + 2]); q += 3; } else { ctx.lineTo(buf[q], buf[q + 1]); q += 2; }
      }
      ctx.stroke();
    }
    if (this.nDots) {
      ctx.fillStyle = this.stale ? `rgba(${this.theme.staleRgb},0.25)` : this.theme.calm;
      for (let k = 0; k < this.nDots; k += 2) ctx.fillRect(this.dots[k] - 0.6, this.dots[k + 1] - 0.6, 1.2, 1.2);
    }
  }

  // ---------------------------------------------------------------- hands
  _bindPointer() {
    const el = this.el, cam = this.cam;
    const pointers = new Map();
    let grab = null, moved = 0, lastTap = 0;
    const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const [x, y] = local(e);
      pointers.set(e.pointerId, { x, y });
      this.stopSpin();
      this.anchor = null;
      cam.hold();
      moved = 0;
      grab = pointers.size === 1 ? { ll: this.invert(x, y), x, y } : null;
    });
    el.addEventListener('pointermove', (e) => {
      const [x, y] = local(e);
      const p = pointers.get(e.pointerId);
      if (!p) { this.onHover(this.invert(x, y), x, y, e.pointerType); return; }
      if (pointers.size === 2) { // pinch: the distance ratio maps 1:1 to the zoom
        const [a, b] = [...pointers.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = x; p.y = y;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y);
        if (d0 > 0 && d1 > 0 && this.projKind === 'globe') {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, ll = this.invert(mx, my);
          this.anchor = ll ? { ll, x: mx, y: my } : null;
          cam.zoomBy(d0 / d1);
        }
        moved += 10;
        return;
      }
      moved += Math.abs(x - p.x) + Math.abs(y - p.y);
      const dx = x - p.x, dy = y - p.y;
      p.x = x; p.y = y;
      if (moved < 4) return;
      this.onHover(null, x, y, e.pointerType);
      // the grabbed place stays under the pointer side to side (exactly) and up and down (at the
      // globe's scale); an exact two-way grab without roll would tip the globe over on a long drag
      const k = 1 / this.radius;
      if (this.projKind === 'globe') cam.goal.pitch = Math.max(-85 * RAD, Math.min(85 * RAD, cam.goal.pitch - dy * k));
      const yaw = this.projKind === 'globe' && grab?.ll ? this._solveX(grab.ll, x, cam.goal.pitch, this.baseRadius * 10 ** -cam.goal.logD) : null;
      if (yaw != null) cam.goal.yaw = this._near(yaw, cam.goal.yaw);
      else { cam.goal.yaw += dx * k; if (grab) grab.ll = null; }
      cam.track(performance.now());
    });
    const end = (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      pointers.delete(e.pointerId);
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (pointers.size) { grab = null; return; }
      cam.release(performance.now(), 1 / this.radius);
      if (e.type === 'pointercancel' || moved >= 4) return;
      const [x, y] = local(e);
      const t = performance.now();
      if (t - lastTap < 320) { this.zoomBy(e.shiftKey ? 1 / 0.4 : 0.4, [x, y]); lastTap = 0; return; } // double: a step toward the point
      lastTap = t;
      this.onHold(this.invert(x, y), x, y, e.pointerType);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', (e) => { if (!pointers.size && e.pointerType === 'mouse') this.onHover(null); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = local(e);
      this.zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), [x, y]);
    }, { passive: false });
  }
}

const unit = (lon, lat) => { const cp = Math.cos(lat * RAD); return [cp * Math.cos(lon * RAD), cp * Math.sin(lon * RAD), Math.sin(lat * RAD)]; };
/** The model's grid points as unit vectors. */
function gridUnits() {
  const g = gridPoints(), u = new Float32Array(3 * g.length);
  g.forEach(({ lon, lat }, k) => { const cp = Math.cos(lat * RAD); u[3 * k] = cp * Math.cos(lon * RAD); u[3 * k + 1] = cp * Math.sin(lon * RAD); u[3 * k + 2] = Math.sin(lat * RAD); });
  return u;
}
const sameLL = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
