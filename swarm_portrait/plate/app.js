// Plate I — the instrument: renderer, clock and scale, the glass (rotate, pan, zoom), pointing, the caption card,
// the side plate with a lemma's words and its Lean source, and the reading of new data as the fetcher writes it.
// This file begins it. With no data yet it says how to make some. Otherwise it loads the instrument's parts from
// plate/app/, in this order, as classic scripts that share one scope (the page runs from the file itself, where modules
// cannot be loaded), so each part uses what the parts before it declared:
//   settings  what the instrument is set to: the page's query, the home view, the bounds of the glass, the speeds, the sites
//   words     how it writes times, rates, sizes and counts, and escapes text
//   renderer  the renderer, the scene, the camera, the shaders' uniforms, and mounting a generation of data
//   glass     the glass: turning, moving and zooming, home and centre, the captions shown or hidden, the window's size
//   clock     the clock, its scale, the buttons and the keys
//   labels    the programmes' names on the plate
//   key       the key: its letters, leaders and sentences, and the hints under the glass
//   pointing  where the glass focuses, which mark is under the pointer, and the pointer's own events
//   reader    asking another site, politely, and keeping what was read
//   card      what is known of a mark, its caption card, and the selection
//   side      the side plate: a mark's words, its statement and its Lean source
//   refresh   new data taken in, the live state's or a build's
//   frame     the frame: drawing, and the loop that moves the clock, the glass, the focus and the key
//   begin     the beginning, and what a script may drive (the tools and the checks do)
// The state they share is declared where it is first needed: the data (A, D) in renderer, the view (dirty, fly, atHome) and
// the key's state (key) in glass, the clock in clock, the pointer (mouse, hoverKey, selKey) in pointing.
(function () {
  'use strict';
  if (!window.PLATE_DATA) {
    const n = document.querySelector('#notice'); n.style.display = 'block';
    n.textContent = 'The plate could not find its data file.';
    return;
  }
  for (const part of ['settings', 'words', 'renderer', 'glass', 'clock', 'labels', 'key', 'pointing', 'reader', 'card', 'side', 'refresh', 'update', 'frame', 'begin']) {
    const s = document.createElement('script'); s.src = 'plate/app/' + part + '.js'; s.async = false; document.body.appendChild(s);
  }
})();
