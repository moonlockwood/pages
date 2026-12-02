// Plate I — the instrument, frame: the frame: drawing, and the loop that moves the clock, the glass, the focus and the key.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ frame
let lastRender = 0, frames = 0;
function render() {
  U.uT.value = clock.T - A.T0; U.uGrow.value = 0.55 * (clock.live ? 1 : Math.max(1, clock.rate));
  document.body.classList.toggle('near', camera.position.distanceTo(controls.target) < 11);
  placeKey(); renderer.render(scene, camera); placeLabels(); frames++; lastRender = performance.now(); dirty = false;
}
function tick() {
  requestAnimationFrame(tick);
  const now = performance.now(), dt = Math.min(0.1, (now - clock.lastWall) / 1000); clock.lastWall = now;
  if (fly) {
    const u = easeIO((now - fly.t0) / fly.ms); controls.target.lerpVectors(fly.a, fly.b, u);
    const dirv = fly.dir0 ? fly.dir0.clone().lerp(fly.dir, u).normalize() : fly.dir, d = fly.d0 * Math.pow(fly.d1 / fly.d0, u);
    camera.position.copy(controls.target).addScaledVector(dirv, d); dirty = true; if (u >= 1) fly = null;
  }
  controls.update(); keepPlate();
  if (clock.live) { const T = Math.min(Date.now() / 1000 - LAG, A.Tend); if (T !== clock.T) { clock.T = T; if (now - lastRender > 66) dirty = true; } }
  else if (clock.playing) { clock.T += clock.rate * dt; if (clock.T >= scaleEnd()) { clock.T = scaleEnd(); clock.playing = false; clock.live = Date.now() / 1000 - LAG <= A.Tend + 600; } dirty = true; }
  // The hints under the glass are chosen from what is near the focus, and the focus follows the pointer. So a focus that
  // goes somewhere else is a movement of the glass as much as a turn of it is: it restarts the hints' rest. A redraw that
  // leaves the focus where it was restarts nothing.
  if (dirty || mouse.moved) { if (now - focusAt > 90) { focusAt = now; focusGoal = findFocus(); } }
  const fd = focusGoal - U.uFocus.value; if (Math.abs(fd) > 1e-4 * focusGoal) { U.uFocus.value += fd * Math.min(1, dt * 7); dirty = true; }
  if (easeKey(dt, false)) dirty = true;
  if (mouse.inside && !mouse.down && (mouse.moved || dirty)) {
    mouse.moved = false;
    const L = letterAt(mouse.x, mouse.y);                             // a key letter is nearer the eye than any mark
    if (L) { key.byLetter = true; hover(-9); canvas.style.cursor = 'pointer'; emphasise(L); }
    else { if (key.byLetter) { key.byLetter = false; emphasise(null); } hover(pickAt(mouse.x, mouse.y)); }
  }
  // the key's emphasis eases in and out; the hints under the glass are chosen once the glass has come to rest
  const eg = key.emGoal - U.uEmM.value.y; if (Math.abs(eg) > 0.004) { U.uEmM.value.y += eg * Math.min(1, dt * 9); dirty = true; } else if (U.uEmM.value.y !== key.emGoal) { U.uEmM.value.y = key.emGoal; dirty = true; }
  // Under the glass, the hints are chosen once the glass itself has been still for 220 ms, whatever the clock is doing,
  // and chosen again whenever the plate's moment has changed since (at most once a second while the clock runs), since a
  // lease may begin, end or change hands under a still glass.
  if (fly) key.viewAt = now;
  // They are chosen for as long as the lower-case level is the one shown (it stays until the glass is back out past 2.2),
  // not only above the magnification that brings it in. And a focus is compared with the focus the present hints were
  // chosen at, so a slow drift adds up: once the settled focus stands more than 2% from that, they are chosen again.
  if (key.level === 'glass' && now - key.viewAt > 220 && Math.abs(focusGoal - U.uFocus.value) <= 0.02 * focusGoal) {
    const F = U.uFocus.value, moved = !(Math.abs(F - key.hintsF) <= 0.02 * key.hintsF) && now - key.hintsAt > 300;
    if (key.hintsAt < key.viewAt || moved || (clock.T !== key.hintsT && now - key.hintsAt > (clock.live || clock.playing ? 1000 : 220))) { key.hintsAt = now; key.hintsT = clock.T; key.hintsF = F; glassHints(); dirty = true; }
  }
  if (dirty) render();
  clockText(false);
}
