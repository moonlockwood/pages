import { test } from 'node:test';
import assert from 'node:assert/strict';
import { surfaceGrid, coastSegments, isCutEdge } from '../geometry.js';

// A stand-in projector (plate carrée), so the geometry is tested without d3 or three.
const plate = {
  project(lon, lat, out = [0, 0, 0]) {
    out[0] = lon;
    out[1] = lat;
    out[2] = 0;
    return out;
  },
  breaks: (a, b) => Math.abs(a - b) > 180,
  hidden: () => false,
};

test('the surface grid covers the whole sphere, edge to edge', () => {
  const g = surfaceGrid(plate, 10);
  assert.equal(g.cols, 37);
  assert.equal(g.rows, 19);
  assert.equal(g.position.length, 37 * 19 * 3);
  assert.equal(g.index.length, 36 * 18 * 6);
  assert.deepEqual([g.lonlat[0], g.lonlat[1]], [-180, -90]);
  const last = g.lonlat.length - 2;
  assert.deepEqual([g.lonlat[last], g.lonlat[last + 1]], [180, 90]);
  assert.ok(Math.max(...g.index) === 37 * 19 - 1);
});

test('cut edges along the antimeridian and the pole are not coast', () => {
  assert.equal(isCutEdge([180, 60], [180, 70]), true);
  assert.equal(isCutEdge([-180, -70], [-180, -80]), true);
  assert.equal(isCutEdge([-170, -90], [-160, -90]), true);
  assert.equal(isCutEdge([170, 60], [180, 60]), false);
});

test('coast segments skip cuts and seam crossings, and densify long spans', () => {
  const lines = [
    [
      [0, 0],
      [3, 0], // 3 degrees: three segments
    ],
    [
      [180, 65],
      [180, 70], // cut edge
    ],
    [
      [179.5, 66],
      [-179.5, 66], // crosses the seam
    ],
  ];
  const segs = coastSegments(lines, plate, 1);
  assert.equal(segs.length, 3 * 6);
  assert.deepEqual([...segs.slice(0, 6)], [0, 0, 0, 1, 0, 0]);
});
