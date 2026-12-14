// A dish whose pointing is not reported is drawn at rest as a dashed ghost of
// its bowl over its mount, never as a bare mount.   node --test tests/   (in dsn/)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as dish from '../dish.js';

// inside a convex polygon, or on its edge
const within = (poly, q) => poly.every((a, i) => {
  const b = poly[(i + 1) % poly.length];
  return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= -1e-9;
});

for (const D of [34, 70]) {
  test(`a ${D} m dish with no pointing: its bowl is drawn at rest, and its mount is wholly behind it`, () => {
    assert.equal(typeof dish.restingShape, 'function', 'there is no resting bowl: the dish is drawn as a bare mount');
    const { items } = dish.restingShape(D);
    assert.deepEqual(items.map((i) => i.kind), ['mount', 'ghost', 'ghost-rim'], 'the mount is painted first, the ghost over it');
    const [base, ghost, rim] = items;
    assert.ok(ghost.pts.length >= 8 && rim.pts.length >= 16);
    // the mount's top reaches into the bowl's silhouette, so the filled ghost hides it: no mount shows through
    const top = base.pts.filter((p) => p[1] > 0.5 * D);
    assert.equal(top.length, 2);
    for (const p of top) assert.ok(within(ghost.pts, p), `the mount's top ${p} is under the ghost`);
    // the bowl stands above the mount's foot: the ghost is the dish, not a mark on the ground
    assert.ok(Math.min(...ghost.pts.map((p) => p[1])) > 0.3 * D);
    for (const p of rim.pts) assert.ok(within(ghost.pts, p));
  });
}
