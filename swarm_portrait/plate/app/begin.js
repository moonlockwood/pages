// Plate I — the instrument, begin: the beginning, and what a script may drive (tools/render.mjs and the checks do).
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ begin
resize(); homeView(false); mount(window.PLATE_DATA);
clock.T = Math.min(Date.now() / 1000 - LAG, A.Tend);
if (qs.has('T')) setClock({ T: parseFloat(qs.get('T')), playing: false });
U.uFocus.value = focusGoal = findFocus(); clockText(true); render();
if (!DRIVEN) { requestAnimationFrame(tick); liveUpdate(); }    // the full data drawn, the live state read next

// what a script may drive (tools/render.mjs, check-browser.mjs and check-requests.mjs do): everything a hand can do, and nothing more
window.plate = {
  get A() { return A; }, clock, controls, camera, U, act, setClock, select, openSide, closeSide, pickAt, flyToKey, refresh, adopt,
  get selection() { return { key: selKey, id: selRef, open: side.classList.contains('open'), head: (document.querySelector('#sidebody .k') || {}).textContent || '' }; },
  key: (fam, n) => A.keyOf.get(D.fams.indexOf(fam) * 1e6 + n),
  view: (target, az, el, dist) => { atHome = false; setView(target, az, el, dist); },
  get atHome() { return atHome; },
  pointer(x, y) { mouse.x = x; mouse.y = y; mouse.inside = x >= 0; hover(x >= 0 ? pickAt(x, y) : -9); return hoverKey; },
  screenOf(k) { const pk = A.pk, kd = pk.kind[k], i = k * 3, s = kd === 0 || kd === 4 ? pk.b : pk.a; pv.set(s[i], s[i + 1], s[i + 2]).project(camera); return [(pv.x * 0.5 + 0.5) * window.innerWidth, (-pv.y * 0.5 + 0.5) * window.innerHeight]; },
  frame(o) { if (o) setClock(o); camera.updateMatrixWorld(); U.uFocus.value = focusGoal = findFocus(); U.uEmM.value.y = key.emGoal; easeKey(0, true); if (key.level === 'glass') { key.hintsF = U.uFocus.value; glassHints(); easeKey(0, true); } render(); clockText(true); },
  letterScreen, letterAt, scene,
  key, emphasise, zoomRatio,
  captions, centreView, home, get bare() { return bare; },
  settle() { if (!fly) return false; controls.target.copy(fly.b); camera.position.copy(fly.b).addScaledVector(fly.dir, fly.d1); fly = null; controls.update(); keepPlate(); return true; },
  async bench(n) {                                   // slow orbit, every frame drawn and finished; returns milliseconds
    const gl = renderer.getContext(), px = new Uint8Array(4), ts = []; const t0 = performance.now();
    for (let i = 0; i < n; i++) { const a = performance.now(); setView(home().target, HOME.az + i * 0.004, HOME.el, home().dist); render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ts.push(performance.now() - a); await new Promise(r => requestAnimationFrame(r)); }
    ts.sort((x, y) => x - y); const wall = (performance.now() - t0) / n;
    return { frames: n, drawMsMedian: ts[n >> 1], drawMsP95: ts[Math.floor(n * 0.95)], wallMsPerFrame: wall, buffer: [renderer.domElement.width, renderer.domElement.height], segments: A.nSeg, points: A.nPts };
  },
  ready: true,
};
