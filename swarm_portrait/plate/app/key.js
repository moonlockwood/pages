// Plate I — the instrument, key: the key: its letters, leaders and sentences, and the hints under the glass.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ the key
// The plate explains itself as an atlas plate does: a letter at the end of a fine leader, and a key. At the whole-plate
// distance the letters name the structures the build found in the data (D.notes); nearer, they name what is under the
// glass, chosen from the marks actually in view. Every sentence is filled from the data. Pointing at a letter or its
// sentence lightly strengthens what it describes and dims the rest.
// The letters and their leaders are in the scene: a letter is a glyph of the plate's italic standing at a point of the
// plate, a leader is an ink ribbon from the structure to it. They turn, recede, thicken under the glass and go soft out
// of focus with everything else. They come and go with a slow ease, one after another.
const zoomRatio = () => home().dist / Math.max(1e-6, camera.position.distanceTo(controls.target));
const FADE = 0.8, STAGGER = 0.075, MAXK = 40;
const smoother = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (6 * u - 15) + 10);
const glyphTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const g = cv.getContext('2d');
  g.clearRect(0, 0, 1024, 1024); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = "italic 92px 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif";
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  for (let i = 0; i < chars.length; i++) g.fillText(chars[i], (i % 8) * 128 + 64, Math.floor(i / 8) * 128 + 94);
  const t = new T3.CanvasTexture(cv); t.generateMipmaps = true; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
})();
const cellOf = ch => { const c = ch.charCodeAt(0); return c >= 97 ? 26 + c - 97 : c - 65; };
const letterBuf = new Float32Array(MAXK * 7), leaderBuf = new Float32Array(MAXK * 16);
const letterGeo = new T3.InstancedBufferGeometry();
letterGeo.setAttribute('position', new T3.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); letterGeo.setIndex([0, 1, 2, 2, 1, 3]);
const letterIB = new T3.InstancedInterleavedBuffer(letterBuf, 7); letterIB.setUsage(T3.DynamicDrawUsage);
letterGeo.setAttribute('iP', new T3.InterleavedBufferAttribute(letterIB, 3, 0)); letterGeo.setAttribute('iG', new T3.InterleavedBufferAttribute(letterIB, 4, 3)); letterGeo.instanceCount = 0;
const letters = new T3.Mesh(letterGeo, new T3.ShaderMaterial({ uniforms: { ...U, tGlyph: { value: glyphTex } }, ...multiply, side: T3.DoubleSide, vertexShader: P.shaders.glyph.vertex, fragmentShader: P.shaders.glyph.fragment }));
letters.frustumCulled = false; letters.renderOrder = 5; scene.add(letters);
const leaderGeo = new T3.InstancedBufferGeometry();
leaderGeo.setAttribute('position', new T3.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3)); leaderGeo.setIndex([0, 1, 2, 2, 1, 3]);
const leaderIB = new T3.InstancedInterleavedBuffer(leaderBuf, 16); leaderIB.setUsage(T3.DynamicDrawUsage);
leaderGeo.setAttribute('iA', new T3.InterleavedBufferAttribute(leaderIB, 3, 0)); leaderGeo.setAttribute('iB', new T3.InterleavedBufferAttribute(leaderIB, 3, 3));
leaderGeo.setAttribute('iW', new T3.InterleavedBufferAttribute(leaderIB, 2, 6)); leaderGeo.setAttribute('iT', new T3.InterleavedBufferAttribute(leaderIB, 3, 8));
leaderGeo.setAttribute('iC', new T3.InterleavedBufferAttribute(leaderIB, 3, 11)); leaderGeo.setAttribute('iK', new T3.InterleavedBufferAttribute(leaderIB, 2, 14)); leaderGeo.instanceCount = 0;
const leaders = new T3.Mesh(leaderGeo, ribbonMat); leaders.frustumCulled = false; leaders.renderOrder = 4; scene.add(leaders);

// the table of a callout's members: one byte for each mark's key
let memTex = null;
function setMembers(list) {
  const H = Math.max(1, Math.ceil(A.pk.n / 512));
  if (!memTex || memTex.image.height !== H) { if (memTex) memTex.dispose(); memTex = new T3.DataTexture(new Uint8Array(512 * H), 512, H, T3.RedFormat, T3.UnsignedByteType); memTex.minFilter = memTex.magFilter = T3.NearestFilter; U.tMem.value = memTex; U.uMemH.value = H; }
  const d = memTex.image.data; d.fill(0); for (const k of list) d[k] = 255; memTex.needsUpdate = true; key.members = list;
}
const mkMark = (c, size) => Object.assign(c, { f: 0, goal: 0, delay: 0, alpha: 0, size });
let swapTimer = 0;
function keyRows(now) {
  const host = $('#key'), fill = () => {
    const list = key.level === 'whole' ? key.whole : key.glass;
    host.innerHTML = list.length ? `<div class="h">${key.level === 'whole' ? 'Key' : 'Under the glass'}</div>` : '';
    for (const c of list) { const r = document.createElement('div'); r.className = 'row' + (key.on === c ? ' on' : ''); r.innerHTML = `<b>${esc(c.letter)}</b><span class="n">${esc(c.name)}</span><span class="s">${esc(c.text)}</span>`; host.appendChild(r); c.row = r;
      r.addEventListener('pointerenter', () => { key.byLetter = false; emphasise(c); }); r.addEventListener('pointerleave', () => emphasise(null)); }
    host.classList.remove('swap');
  };
  clearTimeout(swapTimer);
  if (now || DRIVEN || !host.children.length) fill(); else { host.classList.add('swap'); swapTimer = setTimeout(fill, 340); }   // the old list fades, then the new one comes
}
function buildKey() {
  key.on = null; key.emGoal = 0; U.uEmM.value.set(0, 0, 0); U.uHiKey.value = hoverKey; setMembers([]);
  key.whole = A.callouts.map(c => mkMark({ ...c }, 25)); key.glass = []; key.leaving = []; key.glassSig = ''; keyRows(true);
}
function emphasise(c) {
  if (key.on === c) return;
  if (key.on && key.on.row) key.on.row.classList.remove('on');
  key.on = c;
  if (!c) { key.emGoal = 0; if (hoverKey < 0) U.uHiKey.value = -9; dirty = true; return; }
  if (c.row) c.row.classList.add('on');
  if (c.em) { setMembers(c.em.members); U.uEmM.value.x = c.em.mode; U.uEmM.value.z = c.em.tag || 0; key.emGoal = 1; }
  else if (c.key !== undefined) U.uHiKey.value = c.key;             // a hint under the glass points at one mark
  dirty = true;
}
// nearer than about a third of the whole-plate distance, name what is in front of the glass
function glassHints() {
  const w = window.innerWidth, h = window.innerHeight, pk = A.pk, relT = clock.T - A.T0, T = clock.T;
  camera.updateMatrixWorld(); pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const best = P.chooseHints(A, { e: pm.elements, w, h, F: U.uFocus.value, near: camera.near, relT, T, homeDist: home().dist });
  const out = [], id = k => A.idOf(pk.fam[k], pk.num[k]);
  const NAMES = { pappus: 'a pappus', held: 'a lease', twin: 'a statement and its negation', stub: 'a refuted lemma', fibre: 'an import fibre', rests: 'a dependence', barb: 'a barb', ring: 'an open ring' };
  const add = (name, text) => { if (best[name] && out.length < 6 && !out.some(o => o.key === best[name].k)) out.push({ key: best[name].k, text, name: NAMES[name] }); };
  if (best.pappus) { const p = D.proofs[pk.file[best.pappus.k]], m = Math.min(p[10], D.meta.maxdecl) - 1; add('pappus', `The pappus of ${id(best.pappus.k)}: ${num(m)} bristles, one for each declaration before the theorem in its proof` + (p[10] > D.meta.maxdecl ? ` (the last ${m} of ${num(p[10] - 1)}).` : '.') + ` A bristle is as long as the square root of its lines.`); }
  if (best.held) { const L = D.leases[best.held.li]; add('held', `${id(best.held.k)} is held under lease by ${D.handles[L[1]]}, since ${fmtHM(L[2])} UTC.`); }
  if (best.twin) { const g = D.gaps[pk.gap[best.twin.k]]; add('twin', `${g[0]} is the negation of ${g[6]}, and rides just outside it. Whichever is proved, the other is refuted.`); }
  if (best.stub) { const li = lemIdx[pk.fam[best.stub.k]].get(pk.num[best.stub.k]); add('stub', `A crossed stub: ${id(best.stub.k)}, refuted` + (li !== undefined ? ` on ${fmtUTC(D.lem[pk.fam[best.stub.k]].t[li])}.` : '.')); }
  if (best.fibre) { const p = D.proofs[pk.file[best.fibre.k]]; add('fibre', `${id(best.fibre.k)} also imports ${D.inner[best.fibre.mod].n}: its sepia fibre runs from the hair's foot down the stalk to that file.`); }
  if (best.rests) { const ro = best.rests.on; add('rests', `${id(best.rests.k)} rests on ${ro.length === 1 ? A.idOf(Math.floor(ro[0] / 1e6), ro[0] % 1e6) : ro.length + ' lemmas'}: a black chord, or a fibre in the stalk, joins them.`); }
  if (best.barb) { const p = D.proofs[pk.file[best.barb.k]]; add('barb', `A barb: ${p[0] === 'R' ? 'reduction ' + p[3] : 'a variant'} of ${id(best.barb.k)}, a file of ${fmtBytes(p[4])}.`); }
  if (best.ring) { const gi = pk.gap[best.ring.k], g = gi >= 0 ? D.gaps[gi] : null; add('ring', `An open ring: ${id(best.ring.k)}` + (g ? `, ${D.levels[g[3]]}, ${g[5]} points on the board.` : ', open in the record and not offered on the board.')); }
  key.refreshes++;
  const sig = out.map(o => o.key + '\u0001' + o.text).join('\u0002');        // the marks and what is said of them
  if (sig === key.glassSig) return;
  key.glassSig = sig;
  // the hints that were there go out as the new ones come in. A letter stands off its mark, outward from the head and a
  // little aside, by a tenth of the glass's distance: a place in the scene, fixed until the hints are chosen again.
  for (const c of key.glass) { c.goal = 0; c.gone = true; key.leaving.push(c); }
  const dcam = camera.position.distanceTo(controls.target), cp = camera.position;
  const anchors = out.map(o => { const kd = pk.kind[o.key], j = o.key * 3, s = kd === 0 || kd === 4 ? pk.b : pk.a; return [s[j], s[j + 1], s[j + 2]]; });
  const mid = [0, 1, 2].map(q => anchors.reduce((t, a) => t + a[q], 0) / Math.max(1, anchors.length));
  // two directions across the line of sight, at the middle of the hinted marks
  const see = [mid[0] - cp.x, mid[1] - cp.y, mid[2] - cp.z], sl = Math.hypot(see[0], see[1], see[2]) || 1, sx = see.map(x => x / sl);
  let r = [-sx[2], 0, sx[0]]; const rl = Math.hypot(r[0], r[1], r[2]) || 1; r = r.map(x => x / rl);
  const up = [r[1] * sx[2] - r[2] * sx[1], r[2] * sx[0] - r[0] * sx[2], r[0] * sx[1] - r[1] * sx[0]];
  key.glass = out.map((o, i) => {
    const an = anchors[i];
    // each letter stands off its own mark on the side away from the others, so the short leaders fan outward and do not
    // cross; a mark at the very middle takes the golden angle
    let dx = 0, dy = 0; for (let q = 0; q < 3; q++) { dx += (an[q] - mid[q]) * r[q]; dy += (an[q] - mid[q]) * up[q]; }
    let dl = Math.hypot(dx, dy); if (dl < 0.004 * dcam) { dx = Math.cos(0.6 + i * 2.39996); dy = Math.sin(0.6 + i * 2.39996); dl = 1; }
    const L = 0.05 * dcam, label = [0, 1, 2].map(q => an[q] + (r[q] * dx / dl + up[q] * dy / dl - sx[q] * 0.25) * L);
    return mkMark({ letter: String.fromCharCode(97 + i), text: o.text, name: o.name, key: o.key, anchor: an, label }, 10);
  });
  if (key.level === 'glass') keyRows();
}
const kv = new T3.Vector3(), kv2 = new T3.Vector3();
// Which letters should be there, and how far each has come. Returns true while anything is still moving.
function easeKey(dt, jump) {
  const zr = zoomRatio(), was = key.level;
  if (key.level === 'whole' && zr > 2.6) key.level = 'glass'; else if (key.level === 'glass' && zr < 2.2) key.level = 'whole';   // two thresholds, so it does not flutter between
  if (key.level !== was) { emphasise(null); keyRows(jump); }
  let moving = false;
  const step = (list, want) => list.forEach((c, i) => {
    const goal = want && !c.gone ? 1 : 0;
    if (goal !== c.goal) { c.goal = goal; c.delay = goal ? i * STAGGER : 0; }
    if (jump) { c.f = c.goal; c.delay = 0; }
    else if (c.f !== c.goal) { if (c.delay > 0) c.delay -= dt; else c.f = c.goal > c.f ? Math.min(1, c.f + dt / FADE) : Math.max(0, c.f - dt / (FADE * 0.7)); moving = true; }
    c.alpha = smoother(c.f);
  });
  step(key.whole, key.level === 'whole' && !bare); step(key.glass, key.level === 'glass' && !bare); step(key.leaving, false);
  key.leaving = key.leaving.filter(c => c.f > 0);
  return moving;
}
// Write the letters and leaders that are there into the scene's two small buffers.
function placeKey() {
  camera.updateMatrixWorld(); let n = 0;
  for (const c of key.whole.concat(key.glass, key.leaving)) {
    if (c.alpha <= 0.002 || n >= MAXK) continue;
    const on = key.on === c ? 1 : 0, L = c.label, a = c.anchor;
    letterBuf.set([L[0], L[1], L[2], cellOf(c.letter), c.size, c.alpha, on], n * 7);
    // the leader stops short of its letter by a little more than half the letter's size, as measured where the letter stands
    kv.set(L[0], L[1], L[2]).applyMatrix4(camera.matrixWorldInverse); const vz = Math.max(1e-4, -kv.z), ppu = U.uPpu1.value / vz;
    const sizePx = c.size * U.uPx.value * Math.sqrt(Math.max(0.05, ppu / U.uPpuRef.value)), gap = sizePx * 0.66 / ppu;
    const dx = L[0] - a[0], dy = L[1] - a[1], dz = L[2] - a[2], dl = Math.hypot(dx, dy, dz) || 1, k = Math.max(0, 1 - gap / dl);
    // a leader draws itself out from its structure as it comes in (the first two thirds of the fade)
    const grown = Math.min(1, c.alpha / 0.66), kk = k * (c.goal ? grown : 1);
    leaderBuf.set([a[0], a[1], a[2], a[0] + dx * kk, a[1] + dy * kk, a[2] + dz * kk, 0.5, 0.42, -1e9, 0, 1, (0.78 + 0.2 * on) * c.alpha, 0, 0, -100 - n, -1], n * 16);
    n++;
  }
  letterGeo.instanceCount = n; leaderGeo.instanceCount = n; letterIB.needsUpdate = true; leaderIB.needsUpdate = true;
}
// the letter under the pointer, if any: within its own size of where it stands on the screen
function letterAt(mx, my) {
  const w = window.innerWidth, h = window.innerHeight; let best = null, bd = 1e9;
  for (const c of key.whole.concat(key.glass)) {
    if (c.alpha < 0.5) continue; const xy = letterScreen(c); if (!xy) continue;
    const d = Math.hypot(xy[0] - mx, xy[1] - my); if (d < xy[2] * 0.75 && d < bd) { bd = d; best = c; }
  }
  return best;
}
function letterScreen(c) {
  const w = window.innerWidth, h = window.innerHeight, L = c.label;
  kv.set(L[0], L[1], L[2]).applyMatrix4(camera.matrixWorldInverse); const vz = -kv.z; if (vz < camera.near) return null;
  const ppu = U.uPpu1.value / vz, sizeCss = c.size * U.uPx.value * Math.sqrt(Math.max(0.05, ppu / U.uPpuRef.value)) * h / renderer.domElement.height;
  kv2.set(L[0], L[1], L[2]).project(camera); return [(kv2.x * 0.5 + 0.5) * w, (-kv2.y * 0.5 + 0.5) * h, Math.max(12, sizeCss)];
}
