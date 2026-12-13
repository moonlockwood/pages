// Projectors: how a place (lon, lat in degrees) becomes a point in the
// ground's world space. Everything drawn on the map, the ground's surface,
// the coast and every future layer's marks, is built from lon/lat through
// the current projector, never from screen coordinates. That is the seam a
// slowly turning globe goes through later: a projector whose project()
// returns points on a sphere (z no longer 0) and whose fit() frames it, and
// ground.setProjector(globe()) rebuilds everything. Only the flat map exists
// in this step.

import { geoEqualEarth, geoPath } from 'd3-geo';

/**
 * The flat Equal Earth map (Šavrič, Patterson and Jenny, 2018), at unit
 * scale, centred on 0°, north up. World units: the planet is about 5.4 wide.
 */
export function equalEarth() {
  const projection = geoEqualEarth().scale(1).translate([0, 0]).rotate([0, 0]);
  const [[x0, y0], [x1, y1]] = geoPath(projection).bounds({ type: 'Sphere' });
  return Object.freeze({
    kind: 'flat',
    name: 'Equal Earth',
    // d3's y grows downward; world y grows upward.
    project(lon, lat, out = [0, 0, 0]) {
      const p = projection([lon, lat]);
      out[0] = p[0];
      out[1] = -p[1];
      out[2] = 0;
      return out;
    },
    invert(x, y) {
      return projection.invert([x, -y]);
    },
    bounds: Object.freeze({ minX: x0, maxX: x1, minY: -y1, maxY: -y0 }),
    /** A line from lonA to lonB crosses the map's edge (the antimeridian). */
    breaks(lonA, lonB) {
      return Math.abs(lonA - lonB) > 180;
    },
    /** Is a projected point out of sight? Never, on a flat map; a globe would hide its far side. */
    hidden(point) {
      return false;
    },
  });
}
