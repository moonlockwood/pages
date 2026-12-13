// render.js — globe/map in OpenBridge's simple chart colours, shear shading, a
// quiet "no data" texture, and earth.nullschool-style particle threads: every
// frame the trail canvas is dimmed a little and each particle adds only its
// newest segment, so old positions fade into long threads along each
// particle's real path through the field. Faster wind = longer, brighter
// thread; threads dim toward the globe's edge. The jet core's spine (its axis)
// gets OpenBridge's "enhanced" colour. Every colour is a palette token, read
// from CSS (retheme() re-reads them when the palette changes).
import { geoOrthographic, geoEquirectangular, geoPath, geoGraticule10 } from '../../vendor/d3-geo@3.1.1/d3-geo.js';
import { sampleField, coreMask, onCore, onSpine, JET_CORE_MS } from './field.js';
import { LAT_LIMIT } from './data.js';

const RAD = Math.PI / 180;
export const N_BUCKETS = 8;          // brightness steps below the jet core
const ACCENT = N_BUCKETS;            // index of the jet-core bucket
const VEL = 0.042;                   // screen px per frame for 1 m/s on a 400 px globe (60 fps)
// Trail persistence. Every frame all rows are multiplied by FADE and one row
// in KICK_EVERY (cycling) also by KICK. With 8-bit alpha a plain FADE only
// dims the brightest pixels; the cycling kick dims everything and is what
// makes faint pixels reach zero. Net: a thread fades to 10% in about 7 s.
const FADE = 0.996;
const KICK = 0.94;
const KICK_EVERY = 12;
const CALM_MS = 1.0;                 // below this a particle is a still dot, not a trail
// Idle turning: rest, then glide a little, and rest again. While it rests the
// threads are exact; while it glides they fade out fast (GLIDE_FADE per
// frame), because drawn pixels cannot follow a turning sphere. They take about
// five seconds to grow back, so it rests two minutes: rich nearly all the time.
export const REST_MS = 120000, GLIDE_MS = 3000, GLIDE_DEG = 20, GLIDE_FADE = 0.86;
// Threads dim toward the globe's edge, where the view is foreshortened: alpha
// by band of z = cos(angle from the centre of the disc).
const EDGE_Z = [0.8, 0.6, 0.4, 0.2], EDGE_ALPHA = [1, 0.6, 0.3, 0.15, 0.05], BANDS = EDGE_ALPHA.length;
// The jet's axis pieces are joined only along real paths: a thread that
// crossed the axis keeps the accent while it follows the flow inside the core
// no more than this much slower than it was on the axis.
const AXIS_TOL_MS = 1;
const MAX_PARTICLES = 7000;
const MIN_PARTICLES = 2000;
const AREA_PER_PARTICLE = 110;       // px² of globe per particle: few enough that threads stay apart

function cssVar(el, name, fallback) {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}
/** "rgb(1, 2, 3)" or "rgba(...)" -> "1,2,3" (for building rgba() with our own alpha). */
export function rgbOf(c) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(c);
  return m ? `${Math.round(m[1])},${Math.round(m[2])},${Math.round(m[3])}` : '128,128,128';
}

/**
 * Trail styles: N_BUCKETS steps of the palette's element colour (faint and
 * thin -> stronger and slightly thicker) plus the jet axis in the accent.
 * Stale data: everything in the palette's "disabled" colour, no accent.
 */
export function trailStyles(stale, theme) {
  const out = [];
  for (let b = 0; b < N_BUCKETS; b++) {
    const t = (b + 0.5) / N_BUCKETS;
    // long persistence stacks many frames, so each segment is drawn faint
    const a = 0.06 + 0.5 * Math.pow(t, 1.3);
    out.push({ color: `rgba(${stale ? theme.staleRgb : theme.trailRgb},${(stale ? Math.max(0.3, a) : a).toFixed(2)})`, width: 0.6 + 0.5 * t });
  }
  // the accent: a thin thread at part strength, findable but not shouting
  out.push(stale ? { color: `rgba(${theme.staleRgb},0.6)`, width: 1.0 } : { color: theme.accent, width: 1.0, alpha: 0.7 });
  return out;
}

// A lon/lat rectangle as a d3 polygon ring (clockwise, edges along parallels).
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

export class Stage {
  constructor(container, { onHover = () => {}, onStatus = () => {}, onInteract = () => {} } = {}) {
    this.el = container;
    this.onHover = onHover;
    this.onStatus = onStatus;
    this.onInteract = onInteract;
    this.base = this._canvas('layer-base');
    this.raster = this._canvas('layer-raster');
    this.trails = this._canvas('layer-trails');
    this.markLayer = this._canvas('layer-mark'); // where the instrument is reading
    this.mark = null;
    this.smallShade = document.createElement('canvas');
    this.projKind = 'globe';
    this.rot = [35, -38];   // start over the North Atlantic jet (35W, 38N)
    this.zoom = 1;
    this.field = null;
    this.stale = false;
    this.mode = 'wind';
    this.land = null;
    this.graticule = geoGraticule10();
    this.edges = { type: 'MultiLineString', coordinates: [parallel(LAT_LIMIT), parallel(-LAT_LIMIT)] };
    this.missingGeo = { type: 'Sphere' };
    this.uv = new Float64Array(2);
    this.pt = new Float64Array(2);
    this.dragging = false;
    this.version = 0;
    this.frameNo = 0;
    this.active = 0;
    this.target = 0;
    this.ema = 8;
    this._adapt = 0;
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.spin = !reduce;
    this.spinStoppedBy = reduce ? 'reduced-motion setting' : null;
    this._alloc();
    this._readTheme();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(container);
    this._bindPointer();
    this._loadLand();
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
    const n = MAX_PARTICLES;
    this.lon = new Float64Array(n); this.lat = new Float64Array(n);
    this.px = new Float32Array(n); this.py = new Float32Array(n);
    this.pv = new Int32Array(n).fill(-1);
    this.age = new Float32Array(n); this.maxAge = new Float32Array(n);
    for (let i = 0; i < n; i++) this.maxAge[i] = 400 + Math.random() * 500; // ~7–15 s: one long thread each
    this.axisSpeed = new Float32Array(n); // 0 = not on the axis
    this.segs = Array.from({ length: (N_BUCKETS + 1) * BANDS }, () => []);
    this.dots = [];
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
      trailRgb: rgbOf(cssVar(el, '--w-trail', 'rgb(234, 167, 94)')),
      staleRgb: rgbOf(cssVar(el, '--w-stale', 'rgb(72, 52, 31)')),
      shadeRgb: rgbOf(cssVar(el, '--w-shade', 'rgb(56, 167, 132)')).split(',').map(Number),
    };
    t.calm = `rgba(${rgbOf(cssVar(el, '--w-calm', 'rgb(156, 106, 52)'))},0.12)`;
    t.edge = `rgba(${rgbOf(cssVar(el, '--w-edge', 'rgb(156, 106, 52)'))},0.5)`;
    t.missingFill = `rgba(${rgbOf(cssVar(el, '--w-missing-fill', 'rgb(0, 0, 0)'))},0.35)`;
    t.missingLine = `rgba(${rgbOf(cssVar(el, '--w-missing-line', 'rgb(72, 52, 31)'))},0.6)`;
    this.styles = trailStyles(this.stale, t);
    // quiet "no data" texture: a slight darkening and faint diagonal hairlines
    const m = document.createElement('canvas');
    m.width = m.height = 7;
    const mc = m.getContext('2d');
    mc.fillStyle = this.theme.missingFill; mc.fillRect(0, 0, 7, 7);
    mc.strokeStyle = this.theme.missingLine; mc.lineWidth = 0.8;
    mc.beginPath(); mc.moveTo(0, 7); mc.lineTo(7, 0); mc.stroke();
    this.missingTile = m;
    // trail fade tiles: all rows FADE, one row in KICK_EVERY at FADE*KICK
    this.fadeTiles = [];
    for (let k = 0; k < KICK_EVERY; k++) {
      const t = document.createElement('canvas');
      t.width = 1; t.height = KICK_EVERY;
      const tc = t.getContext('2d');
      for (let r = 0; r < KICK_EVERY; r++) {
        tc.fillStyle = `rgba(0,0,0,${r === k ? FADE * KICK : FADE})`;
        tc.fillRect(0, r, 1, 1);
      }
      this.fadeTiles.push(t);
    }
  }

  /** The palette changed: read the colours again and redraw everything. */
  retheme() {
    this._readTheme();
    this.resize();
  }

  async _loadLand() {
    this.onStatus('coastlines', 'loading', 'Natural Earth 1:110m via world-atlas');
    try {
      const [{ feature }, topo] = await Promise.all([
        import('../../vendor/topojson-client@3.1.0/topojson-client.js'),
        fetch(new URL('../../vendor/world-atlas@2.0.2/land-110m.json', import.meta.url)).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        }),
      ]);
      this.land = feature(topo, topo.objects.land);
      this.onStatus('coastlines', 'ok', 'Natural Earth 1:110m (world-atlas)');
      this._renderBase();
    } catch (e) {
      this.onStatus('coastlines', 'error', `coastlines unavailable: ${e.message}`);
    }
  }

  // ---------------------------------------------------------------- view
  setProjection(kind) {
    if (kind === this.projKind) return;
    this.projKind = kind;
    this._viewChanged('proj');
  }

  stopSpin(by = 'you moved the globe') {
    if (!this.spin) return;
    this.spin = false;
    this.spinStoppedBy = by;
    this._makeProjection();
    this._renderBase();
    this._renderOverlay(3);
    this.onInteract(by);
  }

  resize() {
    const W = Math.max(1, this.el.clientWidth), H = Math.max(1, this.el.clientHeight);
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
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
    this.fadePatterns = this.fadeTiles.map((t) => this.trailCtx.createPattern(t, 'repeat'));
    this._viewChanged('resize');
  }

  _makeProjection() {
    const { W, H } = this;
    const moving = this.dragging || this.gliding;
    this.baseRadius = Math.min(W, H) * 0.44;
    let p;
    if (this.projKind === 'globe') {
      const r = this.baseRadius * this.zoom;
      p = geoOrthographic().scale(r).translate([W / 2, H / 2]).rotate([this.rot[0], this.rot[1]]).clipAngle(90).precision(moving ? 0.8 : 0.4);
      this.radius = r;
      this.bbox = [Math.max(0, W / 2 - r), Math.max(0, H / 2 - r), Math.min(W, W / 2 + r), Math.min(H, H / 2 + r)];
    } else {
      const s = Math.min(W / (2 * Math.PI), H / Math.PI) * 0.98;
      p = geoEquirectangular().scale(s).translate([W / 2, H / 2]).rotate([this.rot[0], 0]).precision(0.4);
      this.bbox = [Math.max(0, W / 2 - Math.PI * s), Math.max(0, H / 2 - (Math.PI / 2) * s),
        Math.min(W, W / 2 + Math.PI * s), Math.min(H, H / 2 + (Math.PI / 2) * s)];
    }
    this.proj = p;
    this.s = p.scale();
    this.tx = W / 2; this.ty = H / 2;
    this.path = geoPath(p, this.baseCtx);
    this.rpath = geoPath(p, this.rasterCtx);
    const lam0 = -this.rot[0] * RAD, phi0 = (this.projKind === 'globe' ? -this.rot[1] : 0) * RAD;
    this.lam0 = lam0; this.sinPhi0 = Math.sin(phi0); this.cosPhi0 = Math.cos(phi0);
    this.version++;
  }

  // Fast inline projection (same maths as d3's rotated orthographic /
  // equirectangular). Returns false if the point is on the far side.
  _project(lon, lat, out) {
    if (this.projKind === 'globe') {
      const phi = lat * RAD, dl = lon * RAD - this.lam0;
      const cp = Math.cos(phi), sp = Math.sin(phi), cd = Math.cos(dl);
      if (this.sinPhi0 * sp + this.cosPhi0 * cp * cd <= 0.02) return false;
      out[0] = this.tx + this.s * cp * Math.sin(dl);
      out[1] = this.ty - this.s * (this.cosPhi0 * sp - this.sinPhi0 * cp * cd);
      return true;
    }
    let l = lon + this.rot[0];
    l -= 360 * Math.floor((l + 180) / 360);
    out[0] = this.tx + this.s * l * RAD;
    out[1] = this.ty - this.s * lat * RAD;
    return true;
  }

  _unproject(x, y, out) {
    const X = (x - this.tx) / this.s, Y = -(y - this.ty) / this.s;
    if (this.projKind === 'globe') {
      const rho = Math.hypot(X, Y);
      if (rho >= 0.995) return false;
      const c = Math.asin(rho), sc = Math.sin(c), cc = Math.cos(c);
      const sp0 = this.sinPhi0, cp0 = this.cosPhi0;
      const phi = rho === 0 ? Math.asin(sp0) : Math.asin(cc * sp0 + (Y * sc * cp0) / rho);
      const lam = Math.atan2(X * sc, rho * cc * cp0 - Y * sc * sp0);
      let lon = (this.lam0 + lam) / RAD;
      lon -= 360 * Math.floor((lon + 180) / 360);
      out[0] = lon; out[1] = phi / RAD;
      return true;
    }
    const lat = Y / RAD, lam = X / RAD;
    if (lat > 90 || lat < -90 || lam > 180 || lam < -180) return false;
    let lon = lam - this.rot[0];
    lon -= 360 * Math.floor((lon + 180) / 360);
    out[0] = lon; out[1] = lat;
    return true;
  }

  _inside(x, y) {
    if (this.projKind === 'globe') {
      const dx = x - this.W / 2, dy = y - this.H / 2;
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

  /** A quiet ring where the instrument is reading ([lon, lat], or null for none). */
  setMark(ll) {
    this.mark = ll;
    this._renderMark();
  }

  _renderMark() {
    const ctx = this.markCtx, p = this.pt;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.W, this.H);
    if (!this.mark || !this.proj || !this._project(this.mark[0], this.mark[1], p)) return;
    ctx.strokeStyle = this.theme.mark; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = this.theme.mark;
    ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
  }

  _viewChanged(kind) {
    this._makeProjection();
    this._renderBase();
    this._renderMark();
    this.trailCtx.clearRect(0, 0, this.W, this.H);
    this._renderOverlay(kind === 'drag' ? 7 : 3);
    if (kind === 'resize' || kind === 'proj') this._seed();
  }

  // ---------------------------------------------------------------- data
  // soft: same layer, more data arrived (keep the trails already drawn)
  setField(field, { stale = false, soft = false } = {}) {
    const first = !this.field, reseed = first || !this.active || this.field.density !== field.density;
    soft = soft && !first && this.field.kind === field.kind && this.stale === stale;
    this.field = field;
    this.mode = field.kind;
    this.stale = stale;
    this.styles = trailStyles(stale, this.theme);
    this.missingGeo = this._missingGeometry(field);
    this.core = field.kind === 'wind' ? coreMask(field) : null;
    if (!soft) this.trailCtx.clearRect(0, 0, this.W, this.H);
    this._renderOverlay(3);
    if (reseed) this._seed();
  }

  setStale(stale) {
    if (stale === this.stale) return;
    this.stale = stale;
    this.styles = trailStyles(stale, this.theme);
  }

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
          // split long runs so no single polygon is wider than 90°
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

  // ---------------------------------------------------------------- drawing
  _renderBase() {
    const ctx = this.baseCtx, path = this.path, t = this.theme;
    if (!path) return;
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = t.sphere; ctx.fill();
    ctx.beginPath(); path(this.graticule); ctx.strokeStyle = t.grat; ctx.lineWidth = 0.5; ctx.stroke();
    if (this.land) {
      ctx.beginPath(); path(this.land);
      ctx.fillStyle = t.land; ctx.fill();
      ctx.strokeStyle = t.coast; ctx.lineWidth = 0.7; ctx.stroke();
    }
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.strokeStyle = t.rim; ctx.lineWidth = 1; ctx.stroke();
  }

  /** Shear shading (raster) + the quiet no-data texture and the 80° data edge. */
  _renderOverlay(step) {
    const ctx = this.rasterCtx, { W, H } = this;
    if (!ctx || !this.rpath) return;
    ctx.clearRect(0, 0, W, H);
    const f = this.field;
    if (f && this.mode === 'shear') this._renderShade(step);
    if (this.missingGeo) {
      ctx.beginPath(); this.rpath(this.missingGeo);
      ctx.fillStyle = this.missingPattern; ctx.fill();
    }
    ctx.beginPath(); this.rpath(this.edges);
    if (ctx.setLineDash) ctx.setLineDash([2, 3]);
    ctx.strokeStyle = this.theme.edge; ctx.lineWidth = 0.8; ctx.stroke();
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
        sd[o + 3] = 140 * Math.min(1, Math.hypot(uv[0], uv[1]) / rmax); // the palette's shade colour, more opaque = more shear
      }
    }
    this.smallShade.width = w; this.smallShade.height = h;
    this.smallShade.getContext('2d').putImageData(shade, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.smallShade, 0, 0, W, H);
  }

  // ---------------------------------------------------------------- particles
  _seed() {
    if (!this.proj) { this.active = 0; return; }
    const b = this.bbox;
    let area = (b[2] - b[0]) * (b[3] - b[1]);
    if (this.projKind === 'globe') area = Math.min(area, Math.PI * this.radius * this.radius);
    const density = this.field?.density ?? 1;
    this.target = Math.max(MIN_PARTICLES * density, Math.min(MAX_PARTICLES * density, Math.round((area * density) / AREA_PER_PARTICLE)));
    this.active = Math.round(this.target * 0.8);
    if (!this.field) return;
    for (let i = 0; i < this.active; i++) {
      this._spawn(i);
      this.age[i] = Math.random() * this.maxAge[i];
    }
  }

  _spawn(i) {
    const b = this.bbox, f = this.field, ll = this.pt;
    if (f) {
      for (let tries = 0; tries < 8; tries++) {
        const x = b[0] + Math.random() * (b[2] - b[0]);
        const y = b[1] + Math.random() * (b[3] - b[1]);
        if (!this._inside(x, y) || !this._unproject(x, y, ll)) continue;
        if (!sampleField(f, ll[0], ll[1], this.uv)) continue;
        this.lon[i] = ll[0]; this.lat[i] = ll[1];
        this.px[i] = x; this.py[i] = y; this.pv[i] = this.version;
        this.age[i] = 0; this.axisSpeed[i] = 0;
        return true;
      }
    }
    this.age[i] = this.maxAge[i] + 1; // try again next frame
    this.pv[i] = -1;
    return false;
  }

  _frame(ts) {
    requestAnimationFrame(this._frame);
    const dt = this._lastTs ? Math.max(1, Math.min(50, ts - this._lastTs)) : 16.7;
    this._lastTs = ts;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

    // idle turning (rest, glide, rest...), until the viewer touches the globe
    this.gliding = false;
    if (this.spin && this.projKind === 'globe' && !this.dragging) {
      const cycle = REST_MS + GLIDE_MS, t0s = this._spinT || 0, t1s = (this._spinT = (t0s + dt) % cycle);
      const at = (t) => { const x = Math.max(0, Math.min(1, (t - REST_MS) / GLIDE_MS)); return x * x * (3 - 2 * x); };
      const dLam = GLIDE_DEG * ((t1s < t0s ? 1 : at(t1s)) - at(t0s));
      if (dLam > 0) {
        this.gliding = true;
        this.rot[0] += dLam;
        if (this.rot[0] > 180) this.rot[0] -= 360;
        this._makeProjection();
        this._renderBase();
        this._renderMark();
        if (this.mode !== 'shear' || this.frameNo % 6 === 0) this._renderOverlay(6);
      } else if (t0s > REST_MS && t1s < t0s) { this._makeProjection(); this._renderOverlay(3); } // glide ended: full detail
    }

    if (!this.field || this.dragging || !this.active) return;
    const ctx = this.trailCtx, { W, H } = this;
    if (!(this.field.coverage > 0)) { ctx.clearRect(0, 0, W, H); return; } // nothing to advect: no data

    // 1) dim what is already drawn
    ctx.globalCompositeOperation = 'destination-in';
    const nFade = dt > 25 ? 2 : 1;
    for (let k = 0; k < nFade; k++) {
      ctx.fillStyle = this.fadePatterns[this.frameNo++ % KICK_EVERY];
      ctx.fillRect(0, 0, W, H);
    }
    if (this.gliding) { ctx.fillStyle = `rgba(0,0,0,${GLIDE_FADE})`; ctx.fillRect(0, 0, W, H); }
    ctx.globalCompositeOperation = 'source-over';

    // 2) move every particle and collect its newest segment by speed bucket
    const f = this.field, uv = this.uv, p = this.pt, rmax = f.rampMax;
    const jet = this.mode === 'wind' && !this.stale && this.core;
    const core = this.core, tmp = this.uv2 ||= new Float64Array(2);
    const kpx = VEL * (this.baseRadius / 400) * Math.sqrt(this.zoom) * (dt / 16.7);
    const kDeg = kpx / (this.s * RAD);
    const segs = this.segs, dots = this.dots;
    for (const s of segs) s.length = 0;
    dots.length = 0;
    const ver = this.version, seam = W / 3, globe = this.projKind === 'globe';
    const cx = W / 2, cy = H / 2, r2 = this.radius * this.radius || 1;

    for (let i = 0; i < this.active; i++) {
      if (++this.age[i] > this.maxAge[i]) { this._spawn(i); continue; }
      const lon = this.lon[i], lat = this.lat[i];
      if (!sampleField(f, lon, lat, uv)) { this._spawn(i); continue; } // drifted into no-data
      if (this.pv[i] !== ver) {
        if (!this._project(lon, lat, p)) { this._spawn(i); continue; }
        this.px[i] = p[0]; this.py[i] = p[1]; this.pv[i] = ver;
      }
      const x0 = this.px[i], y0 = this.py[i];
      const speed = Math.sqrt(uv[0] * uv[0] + uv[1] * uv[1]);
      if (speed < CALM_MS) { if (dots.length < 8000) dots.push(x0, y0); continue; }
      const nlat = lat + uv[1] * kDeg;
      let nlon = lon + (uv[0] * kDeg) / Math.max(0.2, Math.cos(lat * RAD));
      if (nlat > 89 || nlat < -89) { this._spawn(i); continue; }
      if (nlon > 180) nlon -= 360; else if (nlon < -180) nlon += 360;
      this.lon[i] = nlon; this.lat[i] = nlat;
      if (!this._project(nlon, nlat, p)) { this._spawn(i); continue; }
      const x1 = p[0], y1 = p[1];
      this.px[i] = x1; this.py[i] = y1;
      if (Math.abs(x1 - x0) > seam) continue; // map seam
      let axis = false;
      if (jet && speed >= JET_CORE_MS && onCore(core, nlon, nlat)) {
        if (onSpine(f, lon, lat, uv[0], uv[1], tmp)) { axis = true; this.axisSpeed[i] = Math.max(this.axisSpeed[i], speed); }
        else axis = this.axisSpeed[i] > 0 && speed >= this.axisSpeed[i] - AXIS_TOL_MS;
      }
      if (!axis) this.axisSpeed[i] = 0;
      const b = axis ? ACCENT : Math.min(N_BUCKETS - 1, (speed / rmax * N_BUCKETS) | 0);
      let band = 0;
      if (globe) {
        const dx = x1 - cx, dy = y1 - cy, z2 = 1 - (dx * dx + dy * dy) / r2;
        while (band < BANDS - 1 && z2 < EDGE_Z[band] * EDGE_Z[band]) band++;
      }
      segs[b * BANDS + band].push(x0, y0, x1, y1);
    }

    // 3) draw: dim buckets first, the accent last (on top)
    ctx.lineCap = 'round';
    for (let b = 0; b <= N_BUCKETS; b++) {
      for (let band = 0; band < BANDS; band++) {
        const s = segs[b * BANDS + band];
        if (!s.length) continue;
        ctx.strokeStyle = this.styles[b].color;
        ctx.lineWidth = this.styles[b].width;
        ctx.globalAlpha = (this.styles[b].alpha ?? 1) * EDGE_ALPHA[band];
        ctx.beginPath();
        for (let k = 0; k < s.length; k += 4) { ctx.moveTo(s[k], s[k + 1]); ctx.lineTo(s[k + 2], s[k + 3]); }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (dots.length) {
      ctx.fillStyle = this.stale ? `rgba(${this.theme.staleRgb},0.12)` : this.theme.calm;
      for (let k = 0; k < dots.length; k += 2) ctx.fillRect(dots[k] - 0.6, dots[k + 1] - 0.6, 1.2, 1.2);
    }

    // 4) keep it smooth: fewer particles if frames get expensive
    if (t0) {
      this.ema = this.ema * 0.95 + (performance.now() - t0) * 0.05;
      if (++this._adapt >= 60) {
        this._adapt = 0;
        if (this.ema > 12 && this.active > MIN_PARTICLES) this.active = Math.max(MIN_PARTICLES, Math.round(this.active * 0.85));
        else if (this.ema < 6 && this.active < this.target) {
          const from = this.active;
          this.active = Math.min(this.target, Math.round(this.active * 1.1) + 1);
          for (let i = from; i < this.active; i++) this._spawn(i);
        }
      }
    }
  }

  // ---------------------------------------------------------------- input
  _bindPointer() {
    const el = this.el;
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.stopSpin();
      const r = el.getBoundingClientRect();
      this.onHover(this.invert(e.clientX - r.left, e.clientY - r.top)); // a touch reads the wind there too
      start = { x: e.clientX, y: e.clientY, rot: this.rot.slice(), moved: false };
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      if (start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!start.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        start.moved = true;
        this.dragging = true;
        const k = 180 / (Math.PI * this.s);
        this.rot[0] = start.rot[0] + dx * k;
        if (this.projKind === 'globe') this.rot[1] = Math.max(-90, Math.min(90, start.rot[1] - dy * k));
        this._viewChanged('drag');
        return;
      }
      this.onHover(this.invert(e.clientX - r.left, e.clientY - r.top));
    });
    const end = (e) => {
      if (!start) return;
      const moved = start.moved;
      start = null;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (moved) { this.dragging = false; this._viewChanged('settle'); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    let wheelTimer = 0;
    el.addEventListener('wheel', (e) => {
      if (this.projKind !== 'globe') return;
      e.preventDefault();
      this.stopSpin();
      this.zoom = Math.max(0.6, Math.min(6, this.zoom * Math.exp(-e.deltaY * 0.0012)));
      this.dragging = true;
      this._viewChanged('drag');
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => { this.dragging = false; this._viewChanged('settle'); }, 180);
    }, { passive: false });
  }
}
