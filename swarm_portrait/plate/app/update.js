// Plate I — the instrument, update: the live state, read by the page itself from the public data.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ update
// The update control asks the two public sources a browser can read, head.json with the export files it names
// (data.pequalnp.com) and the board (pequalnp.com/desk/board), and rebuilds from them, by plate/live.js, the
// lemma states, the leases, the open gaps and the counters. What is measured on the proofs repository stays as the
// last full build of tools/swarm.py left it, and that build's next data replaces all of this through refresh().
// The courtesy is the fetcher's: head.json and the board at most once in 300 seconds, counted from the attempt
// (kept in the browser, so a reload does not reset it); the export's files are immutable, read through the
// reader's gate and kept in the browser like a lemma file. No GitHub address is asked.
const LIVE_GAP = 300, LIVE_KEY = 'plate-live-asked';
const elL = $('#clock .live');
let liveMsg = '', liveFor = null, liveBusy = false, liveAskedMem = 0;     // a message belongs to the data it was said over
function liveLine() {
  const m = D.meta, l = m.live;
  let s = `full data from ${fmtUTC(m.built)}`;
  const mh = Object.keys(D.live_measured || {}).length;
  if (l) s += `; live state refreshed ${fmtHM(l.at)} UTC · ${num(l.new_hairs)} new hair${l.new_hairs === 1 ? '' : 's'} drawn pale${mh ? `, ${num(mh)} measured here` : ''}`;
  elL.textContent = s + (liveMsg && liveFor === D ? ` · ${liveMsg}` : '');
}
function liveSay(s) { liveMsg = s; liveFor = D; liveLine(); }
// the last attempt: the browser's copy, which survives a reload, or this page's own, which holds when the browser keeps nothing
function askedAt() { let s = 0; try { s = +localStorage.getItem(LIVE_KEY) || 0; } catch (e) { /* storage refused: the page's own copy below */ } return Math.max(s, liveAskedMem); }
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
// On opening, the page draws the full data at once and then reads the live state by itself, and again every five
// minutes, while the page is visible: a hidden tab asks nothing, and reads on its return once the gap has passed.
// Every read keeps the same 300 s gap as the update control, so a reload inside it asks nothing: it draws at once the
// last live answer the browser kept, and reads anew when the gap has passed; the line says which.
let liveTimer = 0, liveKeptTried = false;
function liveStart() {
  clearTimeout(liveTimer);
  if (document.visibilityState === 'visible') {
    const due = askedAt() + LIVE_GAP;
    if (Date.now() / 1000 >= due) liveUpdate();
    else if (!D.meta.live && !liveBusy) {
      liveSay(`live state to be read at ${fmtHM(due)} UTC, 5 minutes after the last ask`);
      if (!liveKeptTried) { liveKeptTried = true; liveKept(); }
    }
  }
  liveTimer = setTimeout(liveStart, 15000);
}
// The last live answer, kept in the browser beside the export files it names (which the reader keeps by their address):
// head.json and the board as they were read, and when. Nothing is asked to draw it; a copy older than the build, or one
// whose files the browser no longer holds, is passed over and the build stands until the next read.
const LIVE_LAST = 'plate-live:last';
async function liveKept() {
  const base = D;
  try {
    const t = await shelved(LIVE_LAST); if (!t) return;
    const s = liveJSON(t), head = liveJSON(JSON.stringify(s.head));
    if (!head.generated_at || PLATE_LIVE.ep(head.generated_at) <= (base.meta.export_at || 0)) return;
    const f0 = PLATE_LIVE.files(head, null, base.fams), ovT = await shelved(EXPORT + f0.map); if (!ovT) return;
    const ov = liveJSON(ovT), fs = PLATE_LIVE.files(head, ov, base.fams), maps = {};
    for (const k of Object.keys(fs.programs)) { const m = await shelved(EXPORT + fs.programs[k]); if (!m) return; maps[k] = liveJSON(m); }
    if (D !== base || D.meta.live || liveBusy) return;
    const next = PLATE_LIVE.merge(base, head, ov, maps, s.board && typeof s.board === 'object' ? s.board : null, base);
    next.full = base; next.meta.live.at = Math.floor(+s.at) || 0;
    liveFor = next; liveMsg = `kept from the read at ${fmtHM(next.meta.live.at)} UTC, nothing asked; read again from ${fmtHM(askedAt() + LIVE_GAP)}`;
    adopt(next);
  } catch (e) { /* a spoiled copy: the build stands until the next read */ }
}
document.addEventListener('visibilitychange', () => { if (!DRIVEN && document.visibilityState === 'visible') liveStart(); });
const liveJSON = t => { const j = JSON.parse(t); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not an object'); return j; };
async function liveUpdate() {
  if (liveBusy) return;
  const now = Date.now() / 1000, last = askedAt();
  if (now - last < LIVE_GAP) { liveSay(`last asked ${fmtHM(last)} UTC; asked again at most once in 5 minutes, next from ${fmtHM(last + LIVE_GAP)}`); return; }
  liveAskedMem = Math.floor(now);
  try { localStorage.setItem(LIVE_KEY, String(liveAskedMem)); } catch (e) { /* not kept across a reload; liveAskedMem holds the gap for this page */ }
  liveBusy = true; liveSay('reading the live state: head.json…');
  const base = D, got = [];
  try {
    const head = await liveRead(EXPORT + 'head.json', { fresh: true, parse: liveJSON }, 'head.json'); got.push('head.json');
    const f0 = PLATE_LIVE.files(head, null, base.fams);
    liveSay('reading the export…');
    const ov = await liveRead(EXPORT + f0.map, { keep: true, parse: liveJSON }, 'the export overview'); got.push('overview');
    const fs = PLATE_LIVE.files(head, ov, base.fams), maps = {};
    for (const k of Object.keys(fs.programs)) { liveSay(`reading the ${k} map…`); maps[k] = await liveRead(EXPORT + fs.programs[k], { keep: true, parse: liveJSON }, `the ${k} map`); }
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
    shelve(LIVE_LAST, JSON.stringify({ at: next.meta.live.at, head, board }));
  } catch (e) {
    liveSay(`update failed after ${got.length ? got.join(', ') : 'nothing read'}: ${e.message}`);
  } finally { liveBusy = false; }
}
