// Geometry for the ground, built from lon/lat through a projector. Pure (no
// three.js), so it is tested offline in tests/geometry.test.js; ground.js
// wraps these arrays in buffers.

/** A lon/lat grid: positions through the projector, lon/lat kept for the shader, triangle indices. */
export function surfaceGrid(projector, step = 1) {
  const cols = Math.round(360 / step) + 1;
  const rows = Math.round(180 / step) + 1;
  const position = new Float32Array(cols * rows * 3);
  const lonlat = new Float32Array(cols * rows * 2);
  const p = [0, 0, 0];
  for (let r = 0; r < rows; r++) {
    const lat = Math.min(90, -90 + r * step);
    for (let c = 0; c < cols; c++) {
      const lon = Math.min(180, -180 + c * step);
      const i = r * cols + c;
      projector.project(lon, lat, p);
      position[i * 3] = p[0];
      position[i * 3 + 1] = p[1];
      position[i * 3 + 2] = p[2];
      lonlat[i * 2] = lon;
      lonlat[i * 2 + 1] = lat;
    }
  }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      index[k++] = a;
      index[k++] = b;
      index[k++] = e;
      index[k++] = a;
      index[k++] = e;
      index[k++] = d;
    }
  }
  return { position, lonlat, index, cols, rows };
}

/** Natural Earth cuts land at the antimeridian and closes Antarctica along the pole: those edges are not coast. */
export function isCutEdge(p, q) {
  return (Math.abs(p[0]) >= 179.999 && Math.abs(q[0]) >= 179.999) || (p[1] <= -89.999 && q[1] <= -89.999);
}

/**
 * Coast line segments (pairs of points, xyz each) from lon/lat lines.
 * Cut edges and segments that cross the projector's edge are left out;
 * segments longer than `densify` degrees are subdivided so they follow the
 * projection's curves.
 */
export function coastSegments(lines, projector, densify = 1) {
  const out = [];
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1];
      const q = line[i];
      if (isCutEdge(p, q) || projector.breaks(p[0], q[0])) continue;
      const span = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]));
      const steps = Math.max(1, Math.ceil(span / densify));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        projector.project(p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0, a);
        projector.project(p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1, b);
        if (projector.hidden(a) && projector.hidden(b)) continue;
        out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      }
    }
  }
  return new Float32Array(out);
}
