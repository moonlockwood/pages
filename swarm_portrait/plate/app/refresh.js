// Plate I — the instrument, refresh: new data, as the fetcher writes it.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ new data, as the fetcher writes it
function loadScript(src) { return new Promise(res => { const s = document.createElement('script'); s.src = src + '?t=' + Date.now(); s.onload = () => { s.remove(); res(true); }; s.onerror = () => { s.remove(); res(false); }; document.head.appendChild(s); }); }
async function refresh() {
  if (!(await loadScript('data/plate-stamp.js'))) return;
  if (!window.PLATE_STAMP || window.PLATE_STAMP === D.meta.built) return;
  if (!(await loadScript('data/plate-data.js')) || !window.PLATE_DATA || window.PLATE_DATA.meta.built === D.meta.built) return;
  adopt(window.PLATE_DATA);
}
function adopt(data) {
  // the selection is carried across by what it is, not by where it stood in the old arrays; the side plate is
  // rebuilt from the new data, and closed if its subject is no longer there
  const keep = selRef, wasOpen = side.classList.contains('open'); hover(-9); key.hintsAt = -1;
  mount(data);
  const k = A.resolve(keep);
  if (k >= 0) { select(k); if (wasOpen) openSide(k); } else { select(-9); closeSide(); }
  clockText(true);
}
if (!DRIVEN) setInterval(refresh, 30000);
