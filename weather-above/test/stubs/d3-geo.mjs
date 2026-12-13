// Minimal stand-in for d3-geo used ONLY by test/render.test.mjs (Node can't
// fetch the CDN module offline). Implements orthographic/equirectangular
// point projection + invert with d3's rotate convention (centre = -rotate).
const R = Math.PI / 180;
const wrap = (l) => ((((l + 180) % 360) + 360) % 360) - 180;

function make(kind) {
  let s = 150, t = [480, 250], rot = [0, 0];
  const p = (pt) => {
    const l0 = -rot[0], f0 = kind === 'ortho' ? -rot[1] * R : 0;
    const lam = wrap(pt[0] - l0) * R, phi = pt[1] * R;
    if (kind === 'equi') return [t[0] + s * lam, t[1] - s * phi];
    const x = Math.cos(phi) * Math.sin(lam);
    const y = Math.cos(f0) * Math.sin(phi) - Math.sin(f0) * Math.cos(phi) * Math.cos(lam);
    return [t[0] + s * x, t[1] - s * y];
  };
  p.invert = (xy) => {
    const x = (xy[0] - t[0]) / s, y = -(xy[1] - t[1]) / s;
    const l0 = -rot[0];
    if (kind === 'equi') return [wrap(x / R + l0), y / R];
    const f0 = -rot[1] * R, rho = Math.hypot(x, y);
    if (rho > 1) return [NaN, NaN];
    const c = Math.asin(rho);
    if (rho === 0) return [l0, f0 / R];
    const phi = Math.asin(Math.cos(c) * Math.sin(f0) + (y * Math.sin(c) * Math.cos(f0)) / rho);
    const lam = Math.atan2(x * Math.sin(c), rho * Math.cos(c) * Math.cos(f0) - y * Math.sin(c) * Math.sin(f0));
    return [wrap(l0 + lam / R), phi / R];
  };
  p.scale = (v) => (v === undefined ? s : ((s = v), p));
  p.translate = (v) => (v === undefined ? t : ((t = v), p));
  p.rotate = (v) => (v === undefined ? rot : ((rot = v), p));
  p.clipAngle = () => p;
  p.precision = () => p;
  return p;
}
export const geoOrthographic = () => make('ortho');
export const geoEquirectangular = () => make('equi');
export const geoPath = () => () => {};
export const geoGraticule10 = () => ({ type: 'MultiLineString', coordinates: [] });
