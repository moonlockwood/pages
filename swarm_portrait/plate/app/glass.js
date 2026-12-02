// Plate I — the instrument, glass: the glass: turning, moving and zooming, home and centre, the captions shown or hidden, the window's size.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ the glass
// viewAt: when the glass last moved. hintsAt: when the hints under it were last chosen. refreshes: how many times.
const key = { whole: [], glass: [], level: 'whole', on: null, emGoal: 0, leaving: [], byLetter: false, glassSig: '', viewAt: 0, hintsAt: -1, hintsT: NaN, hintsF: NaN, refreshes: 0 };
const controls = new T3.OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.085, zoomToCursor: true, rotateSpeed: 0.55, panSpeed: 0.9, zoomSpeed: 0.85,
  minDistance: 0.12, maxDistance: 70, screenSpacePanning: true, autoRotate: false });
const held = new T3.Vector3();
function keepPlate() {
  const t = controls.target; held.set(Math.min(BOX.max[0], Math.max(BOX.min[0], t.x)), Math.min(BOX.max[1], Math.max(BOX.min[1], t.y)), Math.min(BOX.max[2], Math.max(BOX.min[2], t.z)));
  if (held.distanceToSquared(t) > 1e-12) { camera.position.add(held.clone().sub(t)); t.copy(held); dirty = true; }
}
let dirty = true, fly = null;
// true while the view is the whole plate as reset leaves it: a hand on the glass, a flight to a mark or a centring ends it
let atHome = false;
controls.addEventListener('change', () => { dirty = true; key.viewAt = performance.now(); });
controls.addEventListener('start', () => { atHome = false; });
function setView(target, az, el, dist) {
  controls.target.set(target[0], target[1], target[2]);
  camera.position.set(target[0] + Math.sin(az) * Math.cos(el) * dist, target[1] + Math.sin(el) * dist, target[2] + Math.cos(az) * Math.cos(el) * dist);
  camera.lookAt(controls.target); controls.update(); keepPlate(); dirty = true;
}
function flyTo(target, dist, ms) {
  const off = camera.position.clone().sub(controls.target); const d0 = off.length(); off.normalize(); atHome = false;
  fly = { t0: performance.now(), ms: ms || 700, a: controls.target.clone(), b: new T3.Vector3(...target), d0, d1: dist || d0, dir: off };
}
function homeView(animate) {
  const H = home(); atHome = true;
  if (!animate) return setView(H.target, H.az, H.el, H.dist);
  const dir = new T3.Vector3(Math.sin(H.az) * Math.cos(H.el), Math.sin(H.el), Math.cos(H.az) * Math.cos(H.el));
  fly = { t0: performance.now(), ms: 800, a: controls.target.clone(), b: new T3.Vector3(...H.target), d0: camera.position.distanceTo(controls.target), d1: H.dist, dir0: camera.position.clone().sub(controls.target).normalize(), dir };
}
// Centre: what is selected, or else the plate, comes to the middle of the view. The zoom and the angle are kept.
function centreView() {
  let t = home().target;
  if (selKey >= 0) { const pk = A.pk, kd = pk.kind[selKey], i = selKey * 3, s = kd === 0 || kd === 4 ? pk.b : pk.a; t = [s[i], s[i + 1], s[i + 2]]; }
  flyTo(t, null, 800);
}
// Captions: shown or hidden, and remembered by this browser.
let bare = false;
try { bare = window.localStorage.getItem('plate-i.captions') === 'hidden'; } catch (e) { /* a browser that keeps nothing: shown */ }
function captions(show) {
  bare = !show; dirty = true; document.body.classList.toggle('bare', bare); $('#peek').textContent = bare ? 'show captions' : 'hide captions';
  try { window.localStorage.setItem('plate-i.captions', bare ? 'hidden' : 'shown'); } catch (e) { /* not kept */ }
}
$('#peek').addEventListener('click', () => captions(bare));
captions(!bare);
const easeIO = u => u < 0 ? 0 : u > 1 ? 1 : u * u * u * (u * (6 * u - 15) + 10);

function resize() {
  const w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
  // the page's unit, and how much the foot must give up in a window too narrow for all of it
  const u = Math.max(Math.min(h / 100, w * 0.5625 / 100), 8.6);   // never smaller than this many pixels: below it, the foot gives things up instead
  document.documentElement.style.setProperty('--u', u + 'px');
  document.body.classList.toggle('narrow', w / u < 168); document.body.classList.toggle('tight', w / u < 128);
  controls.maxDistance = home().dist * 1.6;
  // a window that changes shape while it shows the whole plate goes on showing the whole plate; any other view is left alone
  if (atHome) { fly = null; const H = home(); setView(H.target, H.az, H.el, H.dist); }
  // supersample up to a 3840-wide backing store: a 1080p window is drawn at 4K and scaled down
  const ss = qs.has('ss') ? parseFloat(qs.get('ss')) : Math.min(2, Math.max(1, 3840 / (w * dpr)));
  renderer.setPixelRatio(dpr * ss); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const bw = renderer.domElement.width, bh = renderer.domElement.height;
  U.uRes.value.set(bw, bh); U.uPx.value = bh / 1080;
  U.uPpu1.value = bh * 0.5 / Math.tan(FOV * Math.PI / 360); U.uPpuRef.value = U.uPpu1.value / home().dist;
  drawScale(); dirty = true;
}
window.addEventListener('resize', resize);
