// Plate I — the instrument, pointing: where the glass focuses, which mark is under the pointer, and the pointer's own events.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ focus
// The glass focuses on what is in front of it: the near surface of whatever lies round the pointer (or the middle of
// the view). The focus is pulled there smoothly, as a hand turns a fine-focus wheel.
let focusGoal = HOME.dist, focusAt = 0;
function findFocus() {
  const w = window.innerWidth, h = window.innerHeight, pk = A.pk, relT = clock.T - A.T0;
  const cx = mouse.inside ? mouse.x : w / 2, cy = mouse.inside ? mouse.y : h / 2, R = 0.11 * h, R2 = R * R;
  camera.updateMatrixWorld(); pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = pm.elements, b = pk.b, t0 = pk.t0, ds = [];
  for (let k = 0; k < pk.n; k += 2) {
    if (t0[k] > relT) continue;
    const i = k * 3, x = b[i], y = b[i + 1], z = b[i + 2], ww = e[3] * x + e[7] * y + e[11] * z + e[15]; if (ww <= 0.01) continue;
    const dx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / ww * 0.5 + 0.5) * w - cx, dy = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / ww * 0.5) * h - cy;
    if (dx * dx + dy * dy < R2) ds.push(ww);
  }
  if (ds.length < 4) return camera.position.distanceTo(controls.target);
  ds.sort((p, q) => p - q); return ds[Math.floor(ds.length * 0.22)];
}

// ------------------------------------------------------------------ pointing
const pm = new T3.Matrix4();
function pickAt(cx, cy) {
  const w = window.innerWidth, h = window.innerHeight, pk = A.pk, relT = clock.T - A.T0;
  camera.updateMatrixWorld(); pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = pm.elements, a = pk.a, b = pk.b, kind = pk.kind, t0 = pk.t0;
  let best = -1, bd = 1e9, bw = 1e9;
  for (let k = 0; k < pk.n; k++) {
    if (t0[k] > relT) continue;
    const i = k * 3, ax = a[i], ay = a[i + 1], az = a[i + 2];
    let w1 = e[3] * ax + e[7] * ay + e[11] * az + e[15]; if (w1 <= 0.01) continue;
    let x1 = ((e[0] * ax + e[4] * ay + e[8] * az + e[12]) / w1 * 0.5 + 0.5) * w, y1 = (0.5 - (e[1] * ax + e[5] * ay + e[9] * az + e[13]) / w1 * 0.5) * h;
    let d, ww = w1;
    const kd = kind[k];
    if (kd === 0 || kd === 1 || kd === 4) {
      const bx = b[i], by = b[i + 1], bz = b[i + 2];
      const w2 = e[3] * bx + e[7] * by + e[11] * bz + e[15]; if (w2 <= 0.01) continue;
      const x2 = ((e[0] * bx + e[4] * by + e[8] * bz + e[12]) / w2 * 0.5 + 0.5) * w, y2 = (0.5 - (e[1] * bx + e[5] * by + e[9] * bz + e[13]) / w2 * 0.5) * h;
      // quick reject on the segment's box
      if ((cx < x1 - 9 && cx < x2 - 9) || (cx > x1 + 9 && cx > x2 + 9) || (cy < y1 - 9 && cy < y2 - 9) || (cy > y1 + 9 && cy > y2 + 9)) continue;
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
      let u = L2 > 1e-6 ? ((cx - x1) * dx + (cy - y1) * dy) / L2 : 0; u = u < 0.12 ? 0.12 : u > 1 ? 1 : u;   // not the crowded foot
      const px = x1 + dx * u - cx, py = y1 + dy * u - cy; d = Math.sqrt(px * px + py * py) + (1 - u) * 2.0; ww = w1 + (w2 - w1) * u;
      if (d > 7) continue;
    } else {
      const px = x1 - cx, py = y1 - cy; d = Math.sqrt(px * px + py * py);
      if (d > (kd === 3 ? 8 : 6)) continue;
      if (kd === 3) d -= 2.5;                                         // a ring is easier to mean than a hair behind it
    }
    if (d < bd - 1.5 || (d < bd + 1.5 && ww < bw)) { best = k; bd = d; bw = ww; }
  }
  return best;
}
const mouse = { x: -1, y: -1, moved: false, down: null, inside: false };
let hoverKey = -9, selKey = -9, selRef = null;
const card = $('#card');
canvas.addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true; mouse.inside = true; });
canvas.addEventListener('pointerleave', () => { mouse.inside = false; mouse.moved = true; hover(-9); if (key.byLetter) { key.byLetter = false; emphasise(null); } });   // leaving ends a letter's emphasis too, and lets the focus go back to the middle
canvas.addEventListener('pointerdown', e => { mouse.down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', e => {
  const d = mouse.down; mouse.down = null; if (!d) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && performance.now() - d.t < 500 && e.button === 0) { const k = pickAt(e.clientX, e.clientY); select(k >= 0 ? k : -9); if (k >= 0) openSide(k); else closeSide(); }
});
canvas.addEventListener('dblclick', e => { const k = pickAt(e.clientX, e.clientY); if (k >= 0) flyToKey(k); else homeView(true); });   // on a mark: go to it; on bare paper: the whole plate
canvas.addEventListener('contextmenu', e => e.preventDefault());
function flyToKey(k) {
  const pk = A.pk, kd = pk.kind[k], i = k * 3, t = kd === 0 || kd === 4 ? [pk.b[i], pk.b[i + 1], pk.b[i + 2]] : [pk.a[i], pk.a[i + 1], pk.a[i + 2]];
  flyTo(t, Math.min(camera.position.distanceTo(controls.target), 1.1), 900);
}
