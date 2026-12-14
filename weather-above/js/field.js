// field.js — the vector field currently on screen (wind at a level, or the
// vertical shear vector between two levels) and bilinear sampling of it on
// the reduced grid (rows of constant latitude, each with its own spacing).
// NaN anywhere among the four surrounding points => "no data" (never zero).

import { LAT_LIMIT, MAX_ROW_GAP } from './data.js';

export const RAMP_MAX = { 850: 30, 700: 40, 500: 50, 250: 75, 100: 60, shear: 60 };
// Threads per area, relative to the rest. At 100 hPa the flow is brisk almost
// everywhere, so every thread is long and they merge into a sheet; fewer
// threads let the shape of the flow show.
export const DENSITY = { 100: 0.5 };
export const JET_CORE_MS = 50; // the jet's core: wind over 50 m/s gets the accent colour...
export const CORE_MIN_KM = 2000; // ...but only along a connected stretch at least this long
const CORE_W = 360, CORE_H = 2 * LAT_LIMIT; // 1° lattice over 80°S–80°N

/**
 * Rows that can be used for sampling, given which points have been fetched:
 * a fully fetched row is used at full resolution; a row whose skeleton points
 * are fetched is used at the skeleton's coarser spacing; otherwise it's skipped.
 */
export function usableRows(grid, fetched) {
  const out = [];
  for (const row of grid.rows) {
    let all = true, skel = row.skel > 0;
    for (let j = 0; j < row.n; j++) {
      if (fetched[row.off + j] !== 1) {
        all = false;
        if (row.skel === 1 || (row.skel === 2 && j % 2 === 0)) skel = false;
      }
    }
    const stride = all ? 1 : skel ? row.skel : 0;
    if (!stride) continue;
    const nEff = row.n / stride;
    out.push({ lat: row.lat, off: row.off, stride, nEff, dEff: 360 / nEff });
  }
  return out;
}

const LUT_N = 720; // 0.25° latitude bins from 90°S to 90°N

function buildLut(rows) {
  const lut = new Int16Array(LUT_N).fill(-1);
  for (let k = 0; k < LUT_N; k++) {
    const lat = -90 + (k + 0.5) / 4;
    for (let i = 0; i + 1 < rows.length; i++) {
      if (rows[i].lat <= lat && lat < rows[i + 1].lat) {
        if (rows[i + 1].lat - rows[i].lat <= MAX_ROW_GAP) lut[k] = i;
        break;
      }
    }
  }
  return lut;
}

/**
 * sel = { mode: 'wind' | 'shear', level, lower, upper }
 * Shear vector = V(upper) - V(lower), in m/s.
 */
export function buildField(ds, tIndex, sel) {
  const g = ds.grid, n = g.nCells, off = tIndex * n;
  const u = new Float32Array(n), v = new Float32Array(n);
  if (sel.mode === 'shear') {
    const uA = ds.u[sel.lower], vA = ds.v[sel.lower], uB = ds.u[sel.upper], vB = ds.v[sel.upper];
    for (let c = 0; c < n; c++) {
      u[c] = uB[off + c] - uA[off + c]; // NaN propagates
      v[c] = vB[off + c] - vA[off + c];
    }
  } else {
    u.set(ds.u[sel.level].subarray(off, off + n));
    v.set(ds.v[sel.level].subarray(off, off + n));
  }
  return makeField(g, u, v, ds.fetched, sel);
}

export function makeField(grid, u, v, fetched, sel) {
  const rows = usableRows(grid, fetched);
  const f = {
    grid, u, v, rows, lut: buildLut(rows),
    kind: sel.mode,
    rampMax: sel.mode === 'shear' ? RAMP_MAX.shear : RAMP_MAX[sel.level] || 60,
    density: (sel.mode === 'wind' && DENSITY[sel.level]) || 1,
    refined: rows.length === grid.rows.length && rows.every((r) => r.stride === 1),
  };
  f.coverage = beltCoverage(f);
  return f;
}

/** Area-weighted share of the 80°S–80°N belt where the field has data. */
export function beltCoverage(f) {
  const out = [0, 0];
  let ok = 0, all = 0;
  for (let lat = -LAT_LIMIT + 1.25; lat < LAT_LIMIT; lat += 2.5) {
    const w = Math.cos((lat * Math.PI) / 180);
    for (let lon = -177.5; lon < 180; lon += 5) {
      all += w;
      if (sampleField(f, lon, lat, out)) ok += w;
    }
  }
  return all ? ok / all : 0;
}

/** Bilinear sample at (lon, lat) degrees into out[0]=u, out[1]=v. Returns false if no data. */
export function sampleField(f, lon, lat, out) {
  const k = ((lat + 90) * 4) | 0;
  if (!(k >= 0 && k < LUT_N)) return false;
  const i = f.lut[k];
  if (i < 0) return false;
  const A = f.rows[i], B = f.rows[i + 1];
  const t = (lat - A.lat) / (B.lat - A.lat);
  const U = f.u, V = f.v;

  let x = (lon + 180) / A.dEff;
  x -= Math.floor(x / A.nEff) * A.nEff;
  let j0 = x | 0;
  if (j0 >= A.nEff) j0 = 0;
  const fa = x - j0;
  const ka0 = A.off + j0 * A.stride, ka1 = A.off + (j0 + 1 === A.nEff ? 0 : j0 + 1) * A.stride;

  x = (lon + 180) / B.dEff;
  x -= Math.floor(x / B.nEff) * B.nEff;
  j0 = x | 0;
  if (j0 >= B.nEff) j0 = 0;
  const fb = x - j0;
  const kb0 = B.off + j0 * B.stride, kb1 = B.off + (j0 + 1 === B.nEff ? 0 : j0 + 1) * B.stride;

  const ua0 = U[ka0], ua1 = U[ka1], ub0 = U[kb0], ub1 = U[kb1];
  const va0 = V[ka0], va1 = V[ka1], vb0 = V[kb0], vb1 = V[kb1];
  // NaN check (x !== x is true only for NaN)
  if (ua0 !== ua0 || ua1 !== ua1 || ub0 !== ub0 || ub1 !== ub1 ||
      va0 !== va0 || va1 !== va1 || vb0 !== vb0 || vb1 !== vb1) return false;
  const ua = ua0 + (ua1 - ua0) * fa, va = va0 + (va1 - va0) * fa;
  const ub = ub0 + (ub1 - ub0) * fb, vb = vb0 + (vb1 - vb0) * fb;
  out[0] = ua + (ub - ua) * t;
  out[1] = va + (vb - va) * t;
  return true;
}

/**
 * Where the jet core is continuous: cells of a 1° lattice with wind over
 * JET_CORE_MS that belong to a connected region (8-neighbour, wrapping in
 * longitude) stretching at least CORE_MIN_KM east–west or north–south.
 * Isolated fast patches are left out. Cached on the field.
 */
export function coreMask(f) {
  if (f._core) return f._core;
  const W = CORE_W, H = CORE_H, n = W * H;
  const fast = new Uint8Array(n), out = new Uint8Array(n), speed = (f._speed = new Float32Array(n).fill(NaN));
  const uv = [0, 0];
  if (f.kind === 'wind') {
    for (let i = 0; i < H; i++) {
      const lat = -LAT_LIMIT + i + 0.5;
      for (let j = 0; j < W; j++) {
        if (!sampleField(f, -180 + j + 0.5, lat, uv)) continue;
        const s2 = uv[0] * uv[0] + uv[1] * uv[1];
        speed[i * W + j] = Math.sqrt(s2);
        if (s2 >= JET_CORE_MS * JET_CORE_MS) fast[i * W + j] = 1;
      }
    }
  }
  const seen = new Uint8Array(n), stack = new Int32Array(n), cells = new Int32Array(n), cols = new Uint8Array(W);
  let regions = 0, kept = 0;
  for (let start = 0; start < n; start++) {
    if (!fast[start] || seen[start]) continue;
    let sp = 0, nc = 0, latMin = H, latMax = -1, cosSum = 0;
    cols.fill(0);
    stack[sp++] = start; seen[start] = 1;
    while (sp) {
      const c = stack[--sp];
      cells[nc++] = c;
      const i = (c / W) | 0, j = c - i * W;
      cols[j] = 1;
      if (i < latMin) latMin = i;
      if (i > latMax) latMax = i;
      cosSum += Math.cos(((-LAT_LIMIT + i + 0.5) * Math.PI) / 180);
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        if (ii < 0 || ii >= H) continue;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = (j + dj + W) % W, k = ii * W + jj;
          if (fast[k] && !seen[k]) { seen[k] = 1; stack[sp++] = k; }
        }
      }
    }
    regions++;
    // east–west extent = 360° minus the largest run of empty columns (with wrap)
    let gap = 0, run = 0, occupied = 0;
    for (let j = 0; j < 2 * W; j++) {
      if (cols[j % W]) { occupied++; run = 0; } else { run++; if (run > gap) gap = run; }
    }
    const ewDeg = occupied === 2 * W ? 360 : W - Math.min(W, gap);
    const ewKm = ewDeg * 111.2 * (cosSum / nc);
    const nsKm = (latMax - latMin + 1) * 111.2;
    if (Math.max(ewKm, nsKm) >= CORE_MIN_KM) {
      kept++;
      for (let k = 0; k < nc; k++) out[cells[k]] = 1;
    }
  }
  f._core = out;
  f.coreRegions = { regions, kept };
  return out;
}

/** Is (lon, lat) on the continuous jet core? */
export function onCore(mask, lon, lat) {
  const i = (lat + LAT_LIMIT) | 0;
  if (i < 0 || i >= CORE_H) return false;
  let j = (lon + 180) | 0;
  if (j >= CORE_W) j = CORE_W - 1; else if (j < 0) j = 0;
  return mask[i * CORE_W + j] === 1;
}

/**
 * The hemisphere's aids (art direction §9.3): the 50 m/s line round each jet
 * core, by marching squares on the core's 1° lattice (segments of [lon, lat]
 * pairs, only in squares that touch the core), and the jets themselves, the
 * fastest core points at least 30° apart: [{ lon, lat, speed }], fastest first.
 */
export function coreAids(f) {
  if (f._aids) return f._aids;
  const W = CORE_W, H = CORE_H, core = coreMask(f), sp = f._speed; // the core's own samples
  const T = JET_CORE_MS, segs = [];
  const lerp = (a, b) => (T - a) / (b - a);
  for (let i = 0; i + 1 < H; i++) for (let j = 0; j < W; j++) {
    const j1 = (j + 1) % W, k00 = i * W + j, k01 = i * W + j1, k10 = k00 + W, k11 = k01 + W;
    if (!(core[k00] | core[k01] | core[k10] | core[k11])) continue;
    const a = sp[k00], b = sp[k01], c = sp[k11], d = sp[k10]; // corners anticlockwise from the south-west
    if (!(a === a && b === b && c === c && d === d)) continue;
    const idx = (a >= T) | ((b >= T) << 1) | ((c >= T) << 2) | ((d >= T) << 3);
    if (idx === 0 || idx === 15) continue;
    const x = -180 + j + 0.5, y = -LAT_LIMIT + i + 0.5;
    const S = [x + lerp(a, b), y], E = [x + 1, y + lerp(b, c)], N = [x + lerp(d, c), y + 1], Wp = [x, y + lerp(a, d)];
    const mid = (a + b + c + d) / 4 >= T;
    const cases = { 1: [[Wp, S]], 2: [[S, E]], 3: [[Wp, E]], 4: [[E, N]], 5: mid ? [[Wp, N], [S, E]] : [[Wp, S], [E, N]], 6: [[S, N]], 7: [[Wp, N]],
      8: [[N, Wp]], 9: [[N, S]], 10: mid ? [[S, Wp], [N, E]] : [[S, E], [N, Wp]], 11: [[N, E]], 12: [[E, Wp]], 13: [[E, S]], 14: [[S, Wp]] };
    for (const sg of cases[idx]) segs.push(sg);
  }
  const cells = [];
  for (let k = 0; k < W * H; k++) if (core[k] && sp[k] === sp[k]) cells.push(k);
  cells.sort((p, q) => sp[q] - sp[p]);
  const jets = [], unit = (lon, lat) => { const r = Math.PI / 180, cp = Math.cos(lat * r); return [cp * Math.cos(lon * r), cp * Math.sin(lon * r), Math.sin(lat * r)]; };
  const apart = Math.cos(30 * Math.PI / 180);
  for (const k of cells) {
    const lon = -180 + (k % W) + 0.5, lat = -LAT_LIMIT + ((k / W) | 0) + 0.5, u = unit(lon, lat);
    if (jets.some((J) => J.u[0] * u[0] + J.u[1] * u[1] + J.u[2] * u[2] > apart)) continue;
    jets.push({ lon, lat, speed: sp[k], u });
    if (jets.length >= 8) break;
  }
  return (f._aids = { segs, jets });
}

/** A jet's name by where it runs: the subtropical jet near 30°, the polar jet poleward. */
export const jetName = (lat) => (Math.abs(lat) <= 35 ? 'subtropical jet' : 'polar jet');

/**
 * Is (lon, lat), where the wind is (u, v), on the jet's spine? True where the
 * speed is a maximum across the flow: no lower than the field 1° to either
 * side, perpendicular to the wind. That marks a strip about 1° wide along
 * the jet's axis. `tmp` is a scratch [u, v].
 */
export function onSpine(f, lon, lat, u, v, tmp) {
  const s2 = u * u + v * v, s = Math.sqrt(s2);
  const nN = u / s, nE = -v / s / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  for (const k of [1, -1]) {
    if (sampleField(f, lon + k * nE, lat + k * nN, tmp) && tmp[0] * tmp[0] + tmp[1] * tmp[1] > s2) return false;
  }
  return true;
}

/** Meteorological direction (degrees the wind blows FROM) of vector (u, v). */
export function fromDirection(u, v) {
  const d = (Math.atan2(-u, -v) * 180) / Math.PI;
  return (d + 360) % 360;
}

/** Direction the vector points TO (used for shear, which has no "from"). */
export function toDirection(u, v) {
  const d = (Math.atan2(u, v) * 180) / Math.PI;
  return (d + 360) % 360;
}
