// sky.js: the arithmetic of one frame. Pure functions, no drawing.
//
// The frame is Horizons' own: heliocentric, ecliptic and mean equinox of
// J2000, in km. Earth's surface is carried into it by the Earth's rotation
// (GMST, IAU 1982), precession (IAU 1976) and the J2000 obliquity. Nutation
// (under 20 arcseconds) and UT1 - UTC (under a second) are left out: together
// they move a point on the ground by under a kilometre.

export const C = 299792.458; // km/s
export const AU = 149597870.7; // km
const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;
const OBLIQUITY = 84381.448 * ARCSEC; // J2000, as Horizons uses
const TT_MINUS_UTC = 69.184; // s
const WGS84_A = 6378.137;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);

// ------------------------------------------------------------ 3x3 matrices, row-major arrays of 9
export const mul = (a, b) => {
  const m = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  return m;
};
export const transpose = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const apply = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
// rotations of a vector by angle a (counter-clockwise looking down the axis)
const rx = (a) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const ry = (a) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rz = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const length = (a) => Math.hypot(a[0], a[1], a[2]);

// ------------------------------------------------------------ time and the Earth's orientation
const julian = (unix) => unix / 86400 + 2440587.5;

/** Greenwich mean sidereal time, radians (IAU 1982, UT1 taken as UTC). */
export function gmst(unix) {
  const d = julian(unix) - 2451545.0;
  const T = d / 36525;
  const deg = 280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - (T * T * T) / 38710000;
  return (((deg % 360) + 360) % 360) * DEG;
}

/** Precession from J2000 to the mean equator and equinox of date (IAU 1976). */
function precession(unix) {
  const T = (julian(unix + TT_MINUS_UTC) - 2451545.0) / 36525;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * ARCSEC;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * ARCSEC;
  const theta = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * ARCSEC;
  return mul(rz(z), mul(ry(-theta), rz(zeta)));
}

/** The matrix carrying an Earth-fixed vector (x to Greenwich, z to the north pole) into the ecliptic frame of J2000. */
export function earthMatrix(unix) {
  return mul(rx(-OBLIQUITY), mul(transpose(precession(unix)), rz(gmst(unix))));
}

/** A point on the WGS84 ellipsoid (height 0), Earth-fixed, km. */
export function geodetic(latDeg, lonDeg, h = 0) {
  const p = latDeg * DEG, l = lonDeg * DEG;
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(p) ** 2);
  return [(n + h) * Math.cos(p) * Math.cos(l), (n + h) * Math.cos(p) * Math.sin(l), (n * (1 - WGS84_E2) + h) * Math.sin(p)];
}
export const EARTH_RADII = [WGS84_A, WGS84_A * (1 - WGS84_F)];

/** The Earth-fixed unit vector a dish at (lat, lon) points along at azimuth az, elevation el (degrees). */
export function pointing(latDeg, lonDeg, azDeg, elDeg) {
  const p = latDeg * DEG, l = lonDeg * DEG, az = azDeg * DEG, el = elDeg * DEG;
  const east = [-Math.sin(l), Math.cos(l), 0];
  const north = [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)];
  const up = [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  const e = Math.cos(el) * Math.sin(az), n = Math.cos(el) * Math.cos(az), u = Math.sin(el);
  return [east[0] * e + north[0] * n + up[0] * u, east[1] * e + north[1] * n + up[1] * u, east[2] * e + north[2] * n + up[2] * u];
}

// ------------------------------------------------------------ Horizons states
/**
 * A body's position at unix time t, from its rows [t, x, y, z, vx, vy, vz]
 * (hourly), by cubic Hermite interpolation on position and velocity. Outside
 * the rows: null, because nothing is extrapolated.
 */
export function positionAt(states, t) {
  if (!states || !states.length || t < states[0][0] || t > states[states.length - 1][0]) return null;
  let i = 0;
  while (i < states.length - 2 && states[i + 1][0] <= t) i++;
  const a = states[i], b = states[i + 1] || a;
  const h = b[0] - a[0];
  if (h <= 0) return [a[1], a[2], a[3]];
  const s = (t - a[0]) / h, s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return [1, 2, 3].map((k) => h00 * a[k] + h10 * h * a[k + 3] + h01 * b[k] + h11 * h * b[k + 3]);
}

// ------------------------------------------------------------ words
/**
 * A light-time in words. With pad, the leading number is padded with figure spaces (U+2007, the width of a
 * tabular digit), so a value that ticks in place never changes width: " 9 min 35 s" then "10 min 00 s".
 */
export function lightTime(seconds, pad = false) {
  if (seconds == null || !isFinite(seconds)) return '—';
  const p = (n, w) => (pad ? String(n).padStart(w, ' ') : String(n));
  if (seconds < 1) return seconds < 0.1 ? `${(seconds * 1000).toFixed(1)} ms` : `${pad ? ' ' : ''}${(seconds * 1000).toFixed(0)} ms`;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
  if (seconds < 3600) return `${p(Math.floor(seconds / 60), 2)} min ${String(Math.floor(seconds % 60)).padStart(2, '0')} s`;
  return `${p(Math.floor(seconds / 3600), 2)} h ${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')} min`;
}

export function distance(km) {
  if (km == null || !isFinite(km)) return '—';
  if (km < 1e6) return `${Math.round(km).toLocaleString('en-GB')} km`;
  if (km < 0.1 * AU) return `${(km / 1e6).toFixed(km < 1e7 ? 2 : 1)} million km`;
  return `${(km / AU).toFixed(km < 10 * AU ? 3 : 2)} AU`;
}

export function rate(bitsPerSecond) {
  if (!bitsPerSecond) return 'rate not given';
  const units = [[1e6, 'Mb/s'], [1e3, 'kb/s'], [1, 'b/s']];
  const [d, u] = units.find(([d]) => bitsPerSecond >= d) || units[2];
  const v = bitsPerSecond / d;
  return `${v >= 100 ? v.toFixed(0) : +v.toPrecision(3)} ${u}`;
}

export function age(seconds) {
  if (seconds == null || !isFinite(seconds)) return '—';
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 172800) return `${(seconds / 3600).toFixed(1)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

/** The scale bar: the longest round length (1, 2 or 5 times a power of ten, in km or AU) that fits in maxPx. */
export function scaleBar(kmPerPx, maxPx) {
  const want = kmPerPx * maxPx;
  const useAU = want >= 0.2 * AU;
  const unit = useAU ? AU : 1;
  const raw = want / unit;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = [5, 2, 1].map((m) => m * p).find((v) => v <= raw) || p;
  const km = n * unit;
  const text = useAU ? `${+n.toPrecision(3)} AU` : n >= 1e6 ? `${+(n / 1e6).toPrecision(3)} million km` : `${n.toLocaleString('en-GB')} km`;
  return { px: km / kmPerPx, text, light: lightTime(km / C) };
}

// ------------------------------------------------------------ orbits: two-body arithmetic from one Horizons state
export const GM_SUN = 1.32712440018e11; // km^3/s^2
export const GM_EARTH_MOON = 403503.2;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A body's state [x, y, z, vx, vy, vz] at unix time t, interpolated like positionAt. */
export function stateAt(states, t) {
  const p = positionAt(states, t);
  if (!p) return null;
  const dt = 1;
  const q = positionAt(states, Math.min(t + dt, states[states.length - 1][0])) || p;
  const r = positionAt(states, Math.max(t - dt, states[0][0])) || p;
  const span = (Math.min(t + dt, states[states.length - 1][0]) - Math.max(t - dt, states[0][0])) || 1;
  return [...p, (q[0] - r[0]) / span, (q[1] - r[1]) / span, (q[2] - r[2]) / span];
}

/** The osculating ellipse of a state about a primary of gravity mu: n points, relative to the primary; null if not bound. */
export function ellipse(state, mu, n = 192) {
  const r = state.slice(0, 3), v = state.slice(3, 6), R = length(r);
  const a = 1 / (2 / R - dot(v, v) / mu);
  if (!(a > 0)) return null;
  const h = cross(r, v);
  const ev = sub(scale(cross(v, h), 1 / mu), scale(r, 1 / R));
  const e = length(ev);
  const P = e > 1e-8 ? scale(ev, 1 / e) : scale(r, 1 / R);
  const Q = scale(cross(h, P), 1 / length(h));
  const b = a * Math.sqrt(1 - e * e);
  const points = [];
  for (let i = 0; i <= n; i++) {
    const E = (2 * Math.PI * i) / n;
    points.push(add(scale(P, a * (Math.cos(E) - e)), scale(Q, b * Math.sin(E))));
  }
  return { points, a, e };
}

const stumpS = (z) => (z > 1e-8 ? (Math.sqrt(z) - Math.sin(Math.sqrt(z))) / Math.sqrt(z) ** 3 : z < -1e-8 ? (Math.sinh(Math.sqrt(-z)) - Math.sqrt(-z)) / Math.sqrt(-z) ** 3 : 1 / 6);
const stumpC = (z) => (z > 1e-8 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-8 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 1 / 2);

/** Where a state is dt seconds later (or earlier) on its two-body conic (universal variables, Curtis 3.3). */
export function propagate(state, mu, dt) {
  const r0 = state.slice(0, 3), v0 = state.slice(3, 6), R0 = length(r0);
  const vr0 = dot(r0, v0) / R0, alpha = 2 / R0 - dot(v0, v0) / mu, sm = Math.sqrt(mu);
  let x = sm * Math.abs(alpha) * dt;
  for (let i = 0; i < 60; i++) {
    const z = alpha * x * x, C = stumpC(z), S = stumpS(z);
    const F = (R0 * vr0 / sm) * x * x * C + (1 - alpha * R0) * x ** 3 * S + R0 * x - sm * dt;
    const dF = (R0 * vr0 / sm) * x * (1 - alpha * x * x * S) + (1 - alpha * R0) * x * x * C + R0;
    const step = F / dF;
    x -= step;
    if (Math.abs(step) < 1e-10 * Math.max(1, Math.abs(x))) break;
  }
  const z = alpha * x * x;
  const f = 1 - (x * x / R0) * stumpC(z), g = dt - (x ** 3 / sm) * stumpS(z);
  return add(scale(r0, f), scale(v0, g));
}

/** A unit vector in the frame (ecliptic J2000) from right ascension and declination (J2000), degrees. */
export function radec(raDeg, decDeg) {
  const a = raDeg * DEG, d = decDeg * DEG;
  const q = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  return apply(rx(-OBLIQUITY), q);
}
