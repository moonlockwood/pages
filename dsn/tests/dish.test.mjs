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
