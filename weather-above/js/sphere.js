// sphere.js: geometry on the orthographic globe without d3's per-point stream
// (art direction §7.6). Each shape is packed once as unit vectors in chunks of
// up to 64 points, each chunk with a bounding cap. A frame then costs a few
// multiplications a point, only for the chunks the view can reach; points
// under 0.7 px apart are drawn as one.
//
// The horizon: a polygon's points behind it are pushed onto the limb, their
// nearest point of the horizon, which traces the limb arc between where the
// ring leaves and where it comes back. That arc is the right one unless the
// polygon holds the point opposite the view's centre; then the traced region is
// the polygon's complement on the disc, its area turns the other way, and one
// more circle under the even-odd rule turns it back.
//
// Loaded as a worker, it reads a Natural Earth land file, packs it and sends
// it back, so even the 1:10m coast (3 MB, 409,000 points) never holds a frame.

const RAD = Math.PI / 180;
const CHUNK = 64;
const LIMB_STEP = 5 * RAD, LIMB_SKIP = Math.cos(4 * RAD);

/** Pack polygons ([[ring...]...], rings of [lon, lat]) or lines ([[lon, lat]...]). */
export function pack(shapes, { lines = false } = {}) {
  let nPts = 0, nRings = 0;
  const groups = lines ? shapes.map((l) => [l]) : shapes;
  for (const g of groups) for (const r of g) { nPts += r.length; nRings++; }
  const xyz = new Float32Array(3 * nPts);
  const ringStart = new Int32Array(nRings + 1), polyStart = new Int32Array(groups.length + 1);
  const chunkStart = [], chunkCap = [], ringChunk = new Int32Array(nRings + 1), polyCap = new Float32Array(4 * groups.length);
  let p = 0, r = 0;
  groups.forEach((g, gi) => {
    polyStart[gi] = r;
    const p0 = p;
    for (const ring of g) {
      ringStart[r] = p; ringChunk[r] = chunkStart.length;
      for (const [lo, la] of ring) {
        const cp = Math.cos(la * RAD);
        xyz[3 * p] = cp * Math.cos(lo * RAD); xyz[3 * p + 1] = cp * Math.sin(lo * RAD); xyz[3 * p + 2] = Math.sin(la * RAD);
        p++;
      }
      for (let a = ringStart[r]; a < p; a += CHUNK) {
        chunkStart.push(a);
        chunkCap.push(...cap(xyz, a, Math.min(p, a + CHUNK + 1))); // a chunk reaches the next one's first point
      }
      r++;
    }
    polyCap.set(cap(xyz, p0, p), 4 * gi);
  });
  ringStart[r] = p; ringChunk[r] = chunkStart.length; polyStart[groups.length] = r;
  chunkStart.push(p);
  return { lines, xyz, ringStart, polyStart, ringChunk, chunkStart: Int32Array.from(chunkStart), chunkCap: Float32Array.from(chunkCap), polyCap, points: nPts };
}

/** The cap round points [a, b): centre (unit) and angular radius. */
function cap(xyz, a, b) {
  let x = 0, y = 0, z = 0;
  for (let i = a; i < b; i++) { x += xyz[3 * i]; y += xyz[3 * i + 1]; z += xyz[3 * i + 2]; }
  const l = Math.hypot(x, y, z);
  if (l < 1e-9) return [1, 0, 0, Math.PI];
  x /= l; y /= l; z /= l;
  let min = 1;
  for (let i = a; i < b; i++) min = Math.min(min, x * xyz[3 * i] + y * xyz[3 * i + 1] + z * xyz[3 * i + 2]);
  return [x, y, z, Math.acos(Math.max(-1, Math.min(1, min))) + 1e-4];
}

/**
 * Add packed geometry to ctx's current path, as the view v sees it:
 * { cR, sR, cP, sP, tx, ty, s, c: [x, y, z] the view's centre, reach: radians }.
 * Polygons are to be filled with the even-odd rule. Returns the points drawn.
 */
export function trace(ctx, g, v) {
  const { cR, sR, cP, sP, tx, ty, s, c, reach, W = Infinity, H = Infinity } = v;
  const { xyz, ringStart, polyStart, ringChunk, chunkStart, chunkCap, polyCap, lines } = g;
  const nPolys = polyStart.length - 1;
  let drawn = 0;
  // per ring state
  let started = false, lastSX = 0, lastSY = 0, onLimb = false, lx = 0, ly = 0, area = 0, ax0 = 0, ay0 = 0, ax = 0, ay = 0;
  let pX = 0, pY = 0, pZ = 0, havePrev = false;

  const put = (X, Y, force) => { // a point on or inside the disc, in unit coordinates
    const sx = tx + s * X, sy = ty - s * Y;
    if (!started) { ctx.moveTo(sx, sy); started = true; ax0 = ax = X; ay0 = ay = Y; lastSX = sx; lastSY = sy; drawn++; return; }
    if (!force && Math.abs(sx - lastSX) + Math.abs(sy - lastSY) < 0.7) return;
    ctx.lineTo(sx, sy); drawn++;
    area += ax * Y - X * ay; ax = X; ay = Y;
    lastSX = sx; lastSY = sy;
  };
  const limb = (ux, uy, force) => { // a point of the limb, unit direction
    if (onLimb) {
      const d = lx * ux + ly * uy;
      if (!force && d > LIMB_SKIP) return;
      const ang = Math.atan2(lx * uy - ly * ux, d), n = Math.floor(Math.abs(ang) / LIMB_STEP);
      if (n > 0) {
        const st = ang / (n + 1), cs = Math.cos(st), sn = Math.sin(st);
        let x = lx, y = ly;
        for (let k = 0; k < n; k++) { const nx = x * cs - y * sn; y = x * sn + y * cs; x = nx; put(x, y, true); }
      }
    }
    put(ux, uy, true);
    onLimb = true; lx = ux; ly = uy;
  };
  const point = (i) => {
    const x = xyz[3 * i], y = xyz[3 * i + 1], z = xyz[3 * i + 2];
    const px = cR * x - sR * y;
    const X = sR * x + cR * y, Y = cP * z - sP * px, Z = sP * z + cP * px;
    if (havePrev && (Z >= 0) !== (pZ >= 0)) { // the ring crosses the horizon: the exact point
      const t = pZ / (pZ - Z);
      let cx = pX + t * (X - pX), cy = pY + t * (Y - pY);
      const l = Math.hypot(cx, cy) || 1; cx /= l; cy /= l;
      if (lines) { if (Z >= 0) { started = false; put(cx, cy, true); } else put(cx, cy, true); }
      else limb(cx, cy, true);
    }
    pX = X; pY = Y; pZ = Z; havePrev = true;
    if (Z >= 0) { onLimb = false; put(X, Y, false); return; }
    if (lines) { started = false; return; }
    const l = Math.hypot(X, Y);
    if (l > 1e-9) limb(X / l, Y / l, false);
  };

  const cosReach = Math.cos(Math.min(Math.PI, reach));
  let flips = 0;
  for (let gi = 0; gi < nPolys; gi++) {
    // a polygon beyond the reach of the view, and not round the point opposite it, is not drawn
    const q = 4 * gi, dc = polyCap[q] * c[0] + polyCap[q + 1] * c[1] + polyCap[q + 2] * c[2], pr = polyCap[q + 3];
    const dC = Math.acos(Math.max(-1, Math.min(1, dc)));
    if (dC - pr > reach && (lines || Math.PI - dC > pr + 0.02)) continue;
    let polyArea = 0;
    for (let r = polyStart[gi]; r < polyStart[gi + 1]; r++) {
      started = false; onLimb = false; area = 0; havePrev = false;
      const end = ringStart[r + 1];
      for (let k = ringChunk[r]; k < ringChunk[r + 1]; k++) {
        const a = chunkStart[k], b = Math.min(end, a + CHUNK), w = 4 * k;
        const d = chunkCap[w] * c[0] + chunkCap[w + 1] * c[1] + chunkCap[w + 2] * c[2], cr = chunkCap[w + 3];
        const ang = Math.acos(Math.max(-1, Math.min(1, d)));
        const front = ang + cr < Math.PI / 2;
        let far = ang - cr > reach && (front || ang - cr > Math.PI / 2);
        if (!far && front) { // wholly in front but off the stage's rectangle
          const x = chunkCap[w], y = chunkCap[w + 1], z = chunkCap[w + 2], px = cR * x - sR * y;
          const sx = tx + s * (sR * x + cR * y), sy = ty - s * (cP * z - sP * px), m = s * cr + 4;
          far = sx + m < 0 || sy + m < 0 || sx - m > W || sy - m > H;
        }
        const nearAnti = Math.PI - ang < cr + 2 * RAD;
        if (far && !nearAnti) { point(a); if (b - 1 > a) point(b - 1); } // out of view: its ends stand for it
        else for (let i = a; i < b; i++) point(i);
      }
      if (!lines && started) polyArea += area + ax * ay0 - ax0 * ay; // a ring ends on its first point
    }
    // a polygon round the point opposite the view: its area turns the other way
    if (!lines && polyArea > 0.3) flips++;
  }
  for (let k = 0; k < flips; k++) { ctx.moveTo(tx + s, ty); ctx.arc(tx, ty, s, 0, 2 * Math.PI); }
  return drawn;
}

/** Land from a world-atlas file: { packed, geo } (geo, the GeoJSON, for the flat map, only at 1:110m). */
export async function readLand(res) {
  const [{ feature }, topo] = await Promise.all([
    import('../../vendor/topojson-client@3.1.0/topojson-client.js'),
    fetch(new URL(`../../vendor/world-atlas@2.0.2/land-${res}.json`, import.meta.url)).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }),
  ]);
  const geo = feature(topo, topo.objects.land);
  const geoms = geo.type === 'FeatureCollection' ? geo.features.map((x) => x.geometry) : [geo.geometry];
  const polys = [];
  for (const gm of geoms) for (const p of gm.type === 'Polygon' ? [gm.coordinates] : gm.coordinates) polys.push(p);
  return { packed: pack(polys), geo: res === '110m' ? geo : null };
}

export const transfer = (p) => [p.xyz.buffer, p.ringStart.buffer, p.polyStart.buffer, p.ringChunk.buffer, p.chunkStart.buffer, p.chunkCap.buffer, p.polyCap.buffer];

// As a worker: { res } in, { res, packed, geo } or { res, error } out.
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { res } }) => {
    try {
      const out = await readLand(res);
      self.postMessage({ res, ...out }, transfer(out.packed));
    } catch (e) {
      self.postMessage({ res, error: e.message });
    }
  };
}
