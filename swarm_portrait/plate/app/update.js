// Plate I — the instrument, update: the live state, read by the page itself from the public data.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ update
// The update control asks the two public sources a browser can read, head.json with the export files it names
// (data.pequalnp.com) and the board (pequalnp.com/desk/board), and rebuilds from them, by plate/live.js, the
// lemma states, the leases, the open gaps and the counters. What is measured on the proofs repository stays as the
// last full build of tools/swarm.py left it, and that build's next data replaces all of this through refresh().
// The page asks on opening, every 60 seconds while it is visible, and when update is pressed; the browser's HTTP
// cache keeps each answer as long as their headers allow (head.json 30 s, the export's files for a year, as they are
// immutable). A failed ask is asked again at the next minute. No GitHub address is asked.
const LIVE_EVERY = 60;
const elL = $('#clock .live');
let liveMsg = '', liveFor = null, liveBusy = false;     // a message belongs to the data it was said over
function liveLine() {
  const m = D.meta, l = m.live;
  let s = `full data from ${fmtUTC(m.built)}`;
  const mh = Object.keys(D.live_measured || {}).length;
  if (l) s += `; live state refreshed ${fmtHM(l.at)} UTC · ${num(l.new_hairs)} new hair${l.new_hairs === 1 ? '' : 's'} drawn pale${mh ? `, ${num(mh)} measured here` : ''}`;
  elL.textContent = s + (liveMsg && liveFor === D ? ` · ${liveMsg}` : '');
}
function liveSay(s) { liveMsg = s; liveFor = D; liveLine(); }
async function liveRead(u, opts, what) {
  for (let i = 0; i < 6; i++) {                     // a click on a mark may take the reader's place; ask again
    const r = await read(u, Object.assign({ click: true }, opts));
    if (r === SKIPPED) continue;
    if (r === RESTING) throw new Error(`${what}: not asked, ${new URL(u).host} failed less than 30 s ago`);
    if (!r.ok) throw new Error(`${what}: ${r.status === 0 ? noAnswer(new URL(u).host) : r.why}`);
    return r.value;
  }
  throw new Error(`${what}: not asked, the reader stayed busy`);
}
function liveStart() {
  liveUpdate();
  setInterval(() => { if (document.visibilityState === 'visible') liveUpdate(); }, LIVE_EVERY * 1000);
}
const liveJSON = t => { const j = JSON.parse(t); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not an object'); return j; };
async function liveUpdate() {
  if (liveBusy) return;
  liveBusy = true; liveSay('reading the live state: head.json…');
  const base = D, got = [];
  try {
    const head = await liveRead(EXPORT + 'head.json', { fresh: true, parse: liveJSON }, 'head.json'); got.push('head.json');
    const f0 = PLATE_LIVE.files(head, null, base.fams);
    liveSay('reading the export…');
    const ov = await liveRead(EXPORT + f0.map, { fresh: true, parse: liveJSON }, 'the export overview'); got.push('overview');
    const fs = PLATE_LIVE.files(head, ov, base.fams), maps = {};
    for (const k of Object.keys(fs.programs)) { liveSay(`reading the ${k} map…`); maps[k] = await liveRead(EXPORT + fs.programs[k], { fresh: true, parse: liveJSON }, `the ${k} map`); }
    got.push(`${Object.keys(maps).length} maps`);
    liveSay('reading the board…');
    let board = null, boardWhy = '';
    try { board = await liveRead('https://pequalnp.com/desk/board', { fresh: true, parse: liveJSON }, 'the board'); got.push('board'); }
    catch (e) { boardWhy = e.message; }
    if (D !== base) throw new Error('new full data arrived while reading; nothing replaced');
    const full = base.meta.live ? base.full : base;  // the last full build: what is new is counted against it
    const next = PLATE_LIVE.merge(base, head, ov, maps, board, full);
    next.full = full;
    next.meta.live.at = Math.floor(Date.now() / 1000);
    liveFor = next; liveMsg = boardWhy ? `the board was not read (${boardWhy}); leases and gaps as before` : `read ${got.join(', ')}`;
    adopt(next);
  } catch (e) {
    liveSay(`update failed after ${got.length ? got.join(', ') : 'nothing read'}: ${e.message}`);
  } finally { liveBusy = false; }
}
