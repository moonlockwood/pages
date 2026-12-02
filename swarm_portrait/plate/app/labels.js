// Plate I — the instrument, labels: the programmes' names on the plate.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ labels
let labelEls = [];
function buildLabels() {
  const host = $('#labels'); host.innerHTML = '';
  labelEls = A.labels.map(l => { const e = document.createElement('div'); e.className = 'lab'; e.textContent = l.name; host.appendChild(e); return { l, e }; });
}
const pv = new T3.Vector3();
function placeLabels() {
  const w = window.innerWidth, h = window.innerHeight, placed = [];
  for (const { l, e } of labelEls) {
    pv.set(l.pos[0], l.pos[1], l.pos[2]).project(camera);
    let x = (pv.x * 0.5 + 0.5) * w, y = (-pv.y * 0.5 + 0.5) * h;
    for (const o of placed) if (Math.abs(o[0] - x) < 0.11 * h && Math.abs(o[1] - y) < 0.024 * h) y = o[1] + 0.026 * h;
    placed.push([x, y]);
    e.style.left = x + 'px'; e.style.top = y + 'px';
    e.style.opacity = (pv.z < 1 && pv.z > -1 && (l.from === undefined || clock.T >= l.from)) ? 1 : 0;
  }
}
