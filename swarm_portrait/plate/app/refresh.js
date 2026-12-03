// Plate I — the instrument, refresh: new data taken in, the live state's or a build's.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ new data taken in
function adopt(data) {
  // the selection is carried across by what it is, not by where it stood in the old arrays; the side plate is
  // rebuilt from the new data, and closed if its subject is no longer there
  const keep = selRef, wasOpen = side.classList.contains('open'); hover(-9); key.hintsAt = -1;
  mount(data);
  const k = A.resolve(keep);
  if (k >= 0) { select(k); if (wasOpen) openSide(k); } else { select(-9); closeSide(); }
  clockText(true);
}
