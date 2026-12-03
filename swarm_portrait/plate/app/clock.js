// Plate I — the instrument, clock: the clock, its scale, the buttons and the keys.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ the clock
const clock = { T: 0, rate: 21600, playing: false, live: true, lastWall: performance.now() };
const elD = $('#clock .d'), elR = $('#clock .r'), elN = $('#clock .n'), elS = $('#clock .src');
const countLE = (arr, T) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= T) lo = m + 1; else hi = m; } return lo; };
let lastText = 0;
function clockText(force) {
  const now = performance.now(); if (!force && now - lastText < 200) return; lastText = now;
  const T = clock.T, atRest = clock.live && (Date.now() / 1000 - LAG > A.Tend + 1);
  elD.textContent = fmtUTC(T, clock.live || clock.rate < 600);
  elR.textContent = clock.live ? (atRest ? 'at rest · the last reading' : `live · one second to the second · ${Math.round(LAG / 60)} minutes behind`)
    : fmtRate(clock.rate) + (clock.playing ? '' : ' · held');
  let held = 0; const sp = A.spans; for (let i = 0; i < sp.length; i += 3) if (sp[i] <= T && sp[i + 2] > T) held++;
  const first = D.meta.snaps.length ? D.meta.snaps[0][0] : 1e12;
  elN.innerHTML = `${num(countLE(A.hairT, T))} lemmas checked` + (T >= first ? `<br>${num(held)} leases seen held` : '');
  $('#keys [data-act=play]').textContent = clock.playing || clock.live ? 'hold' : 'play';
  $('#keys [data-act=live]').classList.toggle('on', clock.live);
  const th = $('#thumb'); th.style.left = (100 * (T - A.T0) / (scaleEnd() - A.T0)) + '%';
}
function srcLine() {
  const m = D.meta;
  // a time that is not today's says its day, so an old reading is not taken for this morning's
  const today = Math.floor(Date.now() / 86400000), when = T => (Math.floor(T / 86400) === today ? '' : `${new Date(T * 1000).getUTCDate()} ${MON[new Date(T * 1000).getUTCMonth()]} `) + fmtHM(T);
  elS.innerHTML = `board read ${when(m.board_t)} · export ${when(m.export_at)} · repository ${when(m.head_t)} UTC<br>${num(A.counts.hairs)} hairs · ${num(A.counts.stubs)} stubs · ${num(A.counts.rings)} rings · ${num(A.counts.bristles)} bristles`;
  liveLine();
}
const scaleEnd = () => Math.max(A.Tend, A.T0 + 3600);
function setClock(o) {
  if (o.live !== undefined) clock.live = o.live;
  if (o.T !== undefined) { clock.T = Math.max(A.T0 - 1800, Math.min(scaleEnd(), o.T)); if (o.live === undefined) clock.live = false; }
  if (o.rate !== undefined) clock.rate = o.rate;
  if (o.playing !== undefined) clock.playing = o.playing;
  dirty = true; clockText(true);
}

// ------------------------------------------------------------------ the scale
// The bars are the hairs inked in each hour, from the same times as the plate, so a live update moves them too.
// The part of a bar that is pale hairs (checked since the full build, read live) is drawn in pale ink, as they are.
function hourBars() {
  const h0 = Math.floor(A.T0 / 3600), n = Math.max(1, Math.floor(scaleEnd() / 3600) - h0 + 1), hrs = new Array(n).fill(0), pale = new Array(n).fill(0);
  const bin = (ts, into) => { for (const t of ts) { const i = Math.floor(t / 3600) - h0; if (t > 0 && i >= 0 && i < n) into[i]++; } };
  bin(A.hairT, hrs); bin(A.paleT, pale);
  return { h0, hrs, pale };
}
function drawScale() {
  if (!A) return;
  const cv = $('#spark'), r = cv.getBoundingClientRect(), k = Math.max(1, Math.min(3, (window.devicePixelRatio || 1) * 2));
  cv.width = Math.max(2, Math.round(r.width * k)); cv.height = Math.max(2, Math.round(r.height * k));
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  const b = hourBars(), hrs = b.hrs, h0 = b.h0 * 3600, span = scaleEnd() - A.T0, mx = Math.max(1, ...hrs);
  const bw = Math.max(1, cv.width * 3600 / span - 0.6 * k), H = cv.height - 1, ink = 'rgba(42,33,25,.78)', paleInk = 'rgba(42,33,25,.3)';
  for (let i = 0; i < hrs.length; i++) {
    if (!hrs[i]) continue;
    const x = (h0 + i * 3600 - A.T0) / span * cv.width, hh = Math.sqrt(hrs[i] / mx) * H, hd = Math.sqrt((hrs[i] - b.pale[i]) / mx) * H;
    if (hh > hd) { g.fillStyle = paleInk; g.fillRect(x, cv.height - hh, bw, hh - hd); }
    if (hd > 0) { g.fillStyle = ink; g.fillRect(x, cv.height - hd, bw, hd); }
  }
  const ticks = $('#ticks'); ticks.innerHTML = '';
  const d0 = Math.ceil(A.T0 / 86400) * 86400, days = Math.floor((scaleEnd() - d0) / 86400) + 1, marks = [];
  for (let i = 0; i < days; i++) { const T = d0 + i * 86400, s = document.createElement('span'); s.style.left = (100 * (T - A.T0) / span) + '%'; const d = new Date(T * 1000); s.textContent = `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; ticks.appendChild(s); marks.push(s); }
  // a date on every day that has room for one: the widest date and a little air, against a day's width on the rule
  const dayPx = ticks.getBoundingClientRect().width * 86400 / span, wide = Math.max(0, ...marks.map(s => s.getBoundingClientRect().width));
  const every = Math.max(1, Math.ceil(wide * 1.25 / Math.max(1, dayPx)));
  marks.forEach((s, i) => { if (i % every) s.textContent = ''; });
}
{
  const rule = $('#rule'); let drag = false, ruleW = 0;
  // the foot is laid out by its text, so the scale narrows when the clock's lines grow: draw it again at its new width
  new ResizeObserver(() => { const w = rule.getBoundingClientRect().width; if (w !== ruleW) { ruleW = w; drawScale(); } }).observe(rule);
  const at = e => { const r = rule.getBoundingClientRect(); setClock({ T: A.T0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (scaleEnd() - A.T0), playing: false }); };
  rule.addEventListener('pointerdown', e => { drag = true; rule.setPointerCapture(e.pointerId); at(e); });
  rule.addEventListener('pointermove', e => { if (drag) at(e); });
  rule.addEventListener('pointerup', e => { drag = false; });
  $('#keys').addEventListener('click', e => { const a = e.target.dataset && e.target.dataset.act; if (a) act(a); });
}
function act(a) {
  if (a === 'restart') setClock({ T: A.T0 - 1800, playing: true, live: false, rate: clock.rate < 600 ? 21600 : clock.rate });
  else if (a === 'play') { if (clock.live) setClock({ live: false, playing: false }); else setClock({ playing: !clock.playing, T: clock.T >= scaleEnd() - 1 ? A.T0 - 1800 : clock.T }); }
  else if (a === 'slower' || a === 'faster') { let i = SPEEDS.indexOf(clock.rate); if (i < 0) i = 4; i = Math.max(0, Math.min(SPEEDS.length - 1, i + (a === 'faster' ? 1 : -1))); setClock({ rate: SPEEDS[i], live: false }); }
  else if (a === 'live') setClock({ live: true, playing: false });
  else if (a === 'view') homeView(true);
  else if (a === 'centre') centreView();
  else if (a === 'captions') captions(bare);
  else if (a === 'update') liveUpdate();
}
window.addEventListener('keydown', e => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key;
  if (k === ' ') { act('play'); e.preventDefault(); } else if (k === 'Home') act('restart'); else if (k === 'End') act('live');
  else if (k === '[') act('slower'); else if (k === ']') act('faster'); else if (k === 'f' || k === 'F' || k === 'r' || k === 'R') act('view');
  else if (k === 'c' || k === 'C') act('centre'); else if (k === 'i' || k === 'I') act('captions'); else if (k === 'u' || k === 'U') act('update');
  else if (k === 'Escape') { closeSide(); select(-9); }
  else if (k === 'ArrowLeft' || k === 'ArrowRight') setClock({ T: clock.T + (k === 'ArrowRight' ? 1 : -1) * Math.max(60, clock.rate) * (e.shiftKey ? 10 : 1), playing: false });
});
