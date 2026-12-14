// The drawn bowl and the beam are one line, the boresight from DSN Now's
// azimuth and elevation.   node --test tests/   (in dsn/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { dishShape, boresight, project, beamwidth, CAM } from '../dish.js';

const DEG = Math.PI / 180;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
const unit2 = (v) => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };

// three dishes from the bench sample, pointing three ways
const DISHES = [
  { name: 'DSS26, Lucy', D: 34, az: 162, el: 32 }, // south and up: towards the viewer, short
  { name: 'DSS63, Voyager 1', D: 70, az: 264, el: 26 }, // west: long, to the left
  { name: 'DSS43, MRO', D: 70, az: 47, el: 29 }, // north-east: away from the viewer
];

for (const d of DISHES) {
  test(`${d.name}: the boresight is (sin az cos el, sin el, cos az cos el)`, () => {
    const a = boresight(d.az * DEG, d.el * DEG);
    close(a[0], Math.sin(d.az * DEG) * Math.cos(d.el * DEG));
    close(a[1], Math.sin(d.el * DEG));
    close(a[2], Math.cos(d.az * DEG) * Math.cos(d.el * DEG));
    const p = project(a); // seen from the south, 12° up
    close(p[0], a[0]);
    close(p[1], a[1] * Math.cos(CAM) + a[2] * Math.sin(CAM));
  });

  test(`${d.name}: the bowl's axis, its feed and the beam are one line on screen`, () => {
    const shape = dishShape(d.D, d.az * DEG, d.el * DEG);
    const v = project(shape.vertex);
    const beam = unit2(project(shape.axis));
    const feed = unit2(sub(project(shape.focus), v));
    close(cross2(beam, feed), 0);
    assert.ok(beam[0] * feed[0] + beam[1] * feed[1] > 0, 'the feed is in front of the bowl');
    // the rim's centre, from the drawn rim faces themselves
    const rim = shape.items.filter((i) => i.rim).flatMap((i) => [i.pts[1], i.pts[2]]);
    const centre = [0, 1].map((k) => rim.reduce((s, p) => s + p[k], 0) / rim.length);
    const bowl = unit2(sub(centre, v));
    close(cross2(beam, bowl), 0, 1e-6);
  });
}

test('the half-power beamwidth, about 70 λ / D', () => {
  close(beamwidth(70, 'X'), 70 * (299792458 / 8.4e9) / 70);
  assert.ok(beamwidth(34, 'X') < 0.08 && beamwidth(34, 'X') > 0.07);
  assert.ok(beamwidth(34, 'S') > 0.26 && beamwidth(34, 'S') < 0.27);
  assert.equal(beamwidth(34, 'K'), null);
});

// Bowl or back (art direction §9.3.2): the mount never shows through the bowl.
// Before this, the mount was sorted among the bowl's faces at depth 0, so a
// notch of it was painted over the far faces of a dish tipped away.
test('the mount is painted wholly behind a bowl that faces you, wholly in front of a back that faces you', () => {
  for (let az = 0; az < 360; az += 15) {
    for (const el of [6, 15, 30, 45, 60, 75, 90]) {
      const shape = dishShape(34, az * DEG, el * DEG);
      const at = shape.items.findIndex((i) => i.kind === 'mount');
      assert.equal(at, shape.facing ? 0 : shape.items.length - 1, `az ${az} el ${el}`);
      if (!shape.facing) assert.ok(!shape.items.some((i) => i.kind === 'rib' && i.depth < -1e9));
    }
  }
});

test('a bowl that faces you shows its inside and ribs; a back that faces you shows no ribs at its centre', () => {
  const toward = dishShape(34, 180 * DEG, 20 * DEG); // south and low: straight at the viewer
  const away = dishShape(34, 0, 20 * DEG); // north and low: its back to the viewer
  assert.ok(toward.facing && !away.facing);
  assert.ok(toward.items.filter((i) => i.kind === 'rib').length > 30);
  assert.ok(toward.items.filter((i) => i.kind === 'inside').length > away.items.filter((i) => i.kind === 'inside').length);
  assert.ok(away.items.filter((i) => i.kind === 'back').length > toward.items.filter((i) => i.kind === 'back').length);
});
