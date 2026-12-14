// dish.js: one dish in three dimensions, and its beam. Pure functions, no drawing.
//
// x is east, y is up, z is north, in metres. The view is from the south, 12°
// above the horizon, orthographic: on screen x is east, y is up, and depth
// runs away from the viewer (north, a little down).

const DEG = Math.PI / 180;
export const CAM = 12 * DEG;
export const TO_CAMERA = [0, Math.sin(CAM), -Math.cos(CAM)];
const LIGHT = norm([-0.75, 0.55, -0.35]); // from the upper west, a little in front

function norm(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const axpy = (p, a, s) => [p[0] + a[0] * s, p[1] + a[1] * s, p[2] + a[2] * s];

/** A point in the world to the screen: [x right, y up, depth away]. */
export const project = (p) => [p[0], p[1] * Math.cos(CAM) + p[2] * Math.sin(CAM), -p[1] * Math.sin(CAM) + p[2] * Math.cos(CAM)];

/** The unit vector a dish points along, at azimuth az and elevation el (radians). */
export const boresight = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];

/** The height of the elevation axis above the ground, for a dish of diameter D. */
export const axisHeight = (D) => 0.56 * D;

/**
 * The dish at azimuth az and elevation el: its bowl, ribs, feed legs, feed and
 * mount, projected and in the order they are painted; and its vertex and
 * focus on the boresight, from which the beam leaves.
 *
 * Bowl or back, never both at once (art direction §9.3.2): when the bowl
 * faces the viewer the mount is painted first, wholly behind it, and the lit
 * inside carries its ribs, feed legs and feed in front; when the back faces
 * the viewer the dark back is painted first and the mount wholly in front.
 * The bowl's own faces, ribs and legs are sorted far to near among themselves.
 */
export function dishShape(D, az, el) {
  const R = D / 2, f = 0.33 * D;
  const a = boresight(az, el);
  const e1 = [Math.cos(az), 0, -Math.sin(az)];
  const e2 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]];
  const vertex = axpy([0, axisHeight(D), 0], a, -0.08 * D);
  const at = (r, t) => {
    const radial = [0, 1, 2].map((k) => Math.cos(t) * e1[k] + Math.sin(t) * e2[k]);
    return { p: axpy(axpy(vertex, a, (r * r) / (4 * f)), radial, r), n: norm(axpy(a, radial, -r / (2 * f))) };
  };
  const RINGS = 6, SEGS = 32, RIBS = 8, bowl = [];
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const r0 = (R * i) / RINGS, r1 = (R * (i + 1)) / RINGS, t0 = (2 * Math.PI * j) / SEGS, t1 = (2 * Math.PI * (j + 1)) / SEGS;
      const corners = [at(r0, t0), at(r1, t0), at(r1, t1), at(r0, t1)];
      const mid = at((r0 + r1) / 2, (t0 + t1) / 2);
      const inside = dot(mid.n, TO_CAMERA) > 0; // the bowl's inner face is towards us
      const normal = inside ? mid.n : mid.n.map((x) => -x);
      const shade = Math.max(0, dot(normal, LIGHT));
      bowl.push({ kind: inside ? 'inside' : 'back', pts: corners.map((c) => project(c.p)), depth: project(mid.p)[2], shade, rim: i === RINGS - 1 });
    }
    // the ribs: radial lines on the inner face, drawn only where that face is seen
    for (let k = 0; k < RIBS; k++) {
      const t = (2 * Math.PI * (k + 0.5)) / RIBS;
      const p = at((R * i) / RINGS, t), q = at((R * (i + 1)) / RINGS, t), mid = at((R * (i + 0.5)) / RINGS, t);
      if (dot(mid.n, TO_CAMERA) > 0) bowl.push({ kind: 'rib', pts: [project(p.p), project(q.p)], depth: project(mid.p)[2] - 0.005 * D });
    }
  }
  const focus = axpy(vertex, a, f);
  for (const k of [0.25, 0.75, 1.25, 1.75]) {
    const foot = at(R * 0.92, k * Math.PI).p;
    // a leg in short pieces, so the bowl hides the part of it behind the bowl
    for (let i = 0; i < 6; i++) {
      const p = axpy(foot, [focus[0] - foot[0], focus[1] - foot[1], focus[2] - foot[2]], i / 6);
      const q = axpy(foot, [focus[0] - foot[0], focus[1] - foot[1], focus[2] - foot[2]], (i + 1) / 6);
      bowl.push({ kind: 'leg', pts: [project(p), project(q)], depth: (project(p)[2] + project(q)[2]) / 2 - 0.01 * D });
    }
  }
  bowl.push({ kind: 'feed', pts: [project(focus)], depth: project(focus)[2] - 0.01 * D });
  bowl.sort((p, q) => q.depth - p.depth);
  const facing = dot(a, TO_CAMERA) > 0;
  const base = { kind: 'mount', pts: mount(D) };
  const items = facing ? [base, ...bowl] : [...bowl, base];
  return { items, axis: a, vertex, focus, facing };
}

/** The mount: an alidade from the ground to the elevation axis, in the plane through the axis. */
export const mount = (D) => [[-0.21 * D, 0, 0], [-0.11 * D, axisHeight(D), 0], [0.11 * D, axisHeight(D), 0], [0.21 * D, 0, 0]].map(project);

/**
 * A dish whose pointing is not reported, at rest: its mount, and over it the
 * bowl's silhouette as it would stand pointing straight up, with its rim. The
 * page draws the silhouette as a dashed ghost filled with the ground, so the
 * mount is wholly behind it (bowl or back, §9.3.2) and never shows through.
 */
export function restingShape(D) {
  const rest = dishShape(D, 0, 90 * Math.PI / 180);
  const faces = rest.items.filter((i) => i.kind === 'inside' || i.kind === 'back');
  const outline = hull(faces.flatMap((f) => f.pts));
  const edge = faces.filter((f) => f.rim).map((f) => f.pts[1]); // painted far to near, so put back in order round the ring
  const mid = [0, 1].map((k) => edge.reduce((t, p) => t + p[k], 0) / edge.length);
  const rim = edge.sort((p, q) => Math.atan2(p[1] - mid[1], p[0] - mid[0]) - Math.atan2(q[1] - mid[1], q[0] - mid[0]));
  return { items: [{ kind: 'mount', pts: mount(D) }, { kind: 'ghost', pts: outline }, { kind: 'ghost-rim', pts: rim }] };
}

/** The convex hull of points on screen, anticlockwise (the bowl is convex, so this is its silhouette). */
export function hull(points) {
  const p = points.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half([...p].reverse())];
}

// ------------------------------------------------------------------ the beam's width
const C = 299792458; // m/s
export const BAND_GHZ = { S: 2.3, X: 8.4, Ka: 32 };
/** The half-power beamwidth in degrees, about 70 λ / D, for a dish of D metres in a band; null if the band is not known. */
export function beamwidth(D, band) {
  const ghz = BAND_GHZ[band];
  return ghz && D ? (70 * (C / (ghz * 1e9))) / D : null;
}
