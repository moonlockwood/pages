// Plate I — the instrument, card: what is known of a mark, its caption card, and the selection.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
function facts(k) {
  const pk = A.pk, kd = pk.kind[k], f = pk.fam[k], n = pk.num[k], fi = pk.file[k], hi = pk.inner[k], gi = pk.gap[k];
  const o = { k, kind: kd, f, n, rows: [], id: f >= 0 ? A.idOf(f, n) : '', title: '', status: '' };
  const file = fi >= 0 ? D.proofs[fi] : null, house = hi >= 0 ? D.inner[hi] : null, gap = gi >= 0 ? D.gaps[gi] : null;
  const li = f >= 0 ? lemIdx[f].get(n) : undefined, col = f >= 0 ? D.lem[f] : null;
  if (kd === 5) {
    o.head = `house library · ${house.a}`; o.title = house.n.replace(/\./g, ' · '); o.fixedTitle = true;
    o.rows.push(['as it stands', `${fmtBytes(house.b)} · ${num(house.l)} lines`]);
    if (house.t) o.rows.push(['first added', fmtUTC(house.t)]);
    if (house.au >= 0) o.rows.push(['by', D.authors[house.au]]);
    o.rows.push(['imports', `${house.im.length} of the house's modules`]);
    if (house.lem) o.rows.push(['proves', A.idOf(house.lem[0], house.lem[1])]);
    o.path = 'lean/PEqualNP/' + house.n.replace(/\./g, '/') + '.lean';
    return o;
  }
  o.status = kd === 4 ? (file[0] === 'R' ? 'a reduction' : 'a variant') : STATUS[pk.st[k]] || '';
  o.head = `${o.id} · ${D.fams[f]}`;
  if (gap) o.title = gap[9];
  if (file) {
    o.rows.push(['proof, as it stands', `${fmtBytes(file[4])} · ${num(file[9])} lines · ${num(file[10])} declaration${file[10] === 1 ? '' : 's'} by keyword`]);
    o.rows.push(['first merged', fmtUTC(file[5])]);
    const who = li !== undefined && col.who[li] >= 0 ? D.handles[col.who[li]] : null;
    o.rows.push(['by', (who ? who : D.authors[file[6]] || '—') + (file[7] ? ` · pull request ${file[7]}` : '')]);
    if (file[8] && file[8].length) o.rows.push(['also imports', file[8].map(i => D.inner[i].n).join(', ')]);
    o.path = `lean/PEqualNP/Outside/${file[12]}.lean`; o.pr = file[7];
    if (kd === 4) { o.head = `${file[12].replace(/_/g, '-').replace('--', '-')} · ${D.fams[f]}`; o.fixedTitle = true; o.title = file[0] === 'R' ? `Reduction ${file[3]} of ${o.id}: its theorem takes the pieces as hypotheses` : `Variant of ${o.id} at k = ${file[3]}`; }
  } else if (house) {
    o.rows.push(['proof, as it stands', `${fmtBytes(house.b)} · ${num(house.l)} lines · in the house library`]);
    if (li !== undefined) o.rows.push(['checked', fmtUTC(col.t[li])]);
    o.path = 'lean/PEqualNP/' + house.n.replace(/\./g, '/') + '.lean';
  } else if (li !== undefined && kd !== 4) {
    o.rows.push([pk.st[k] === 'c' ? 'checked' : pk.st[k] === 'r' ? 'refuted' : pk.st[k] === 'x' ? 'retired' : 'posted', fmtUTC((gap && gap[7]) || col.t[li])]);
    const mh = pk.st[k] === 'c' ? A.liveMeasured[f * 1e6 + n] : undefined;
    if (mh) o.rows.push(['proof, measured here', `${fmtBytes(mh[0])} · ${num(mh[2])} lines · ${num(mh[3])} declaration${mh[3] === 1 ? '' : 's'} by keyword, from the source the side plate read; first commit and author come with the next full build`]);
    else if (pk.st[k] === 'c') o.rows.push(['proof', A.liveNew.has(f * 1e6 + n) ? 'not yet measured: checked since the last full build, drawn at the public merge time; its length and bristles come with the next one' : 'its file was not found by name; size not drawn']);
  }
  if (li !== undefined && kd !== 4) {
    if (col.seat[li] >= 0 && !file) o.rows.push(['seat', D.seats[col.seat[li]]]);
    if (col.ly[li] > 0) o.rows.push(['layer', String(col.ly[li])]);
  }
  if (gap) {
    o.rows.push(['on the board', `${D.levels[gap[3]]} · ${D.kinds[gap[4]]} · ${gap[5]} points` + (gap[8] ? ` · ${gap[8].replace(/_/g, ' ')}` : '')]);
    if (gap[6]) o.rows.push(['negates', gap[6]]);
  }
  const k6 = f * 1e6 + n, ro = A.restsOn.get(k6), ub = A.usedBy.get(k6);
  const name = q => A.idOf(Math.floor(q / 1e6), q % 1e6);
  if (kd !== 4) { if (ro) { o.rows.push(['rests on', ro.map(name).join(', ')]); o.ro = ro; } if (ub) { o.rows.push(['used by', ub.length > 6 ? `${ub.length} lemmas` : ub.map(name).join(', ')]); o.ub = ub; } }
  const ex = A.extras.get(k6); if (ex && kd !== 4) o.rows.push(['reductions', `${ex.length} file${ex.length === 1 ? '' : 's'}`]);
  const ls = A.leaseOfKey.get(k);
  if (ls) {
    const T = clock.T; let shown = 0;
    for (const li2 of ls) { const L = D.leases[li2], s = A.spans[li2 * 3], e1 = A.spans[li2 * 3 + 2];
      if (s <= T && e1 > T && shown < 3) { o.rows.push(['held by', `${D.handles[L[1]]} since ${fmtHM(L[2])}, lease to ${fmtHM(L[3])} UTC`, 'v']); shown++; } }
    if (!shown) o.rows.push(['leases seen', `${ls.length}, none held at this moment`]);
  }
  return o;
}
function cardHTML(o) {
  const t = o.title ? `<div class="t">${esc(o.title)}</div>` : (o.kind === 5 ? '' : `<div class="t wait">…</div>`);
  return `<div class="k">${esc(o.head)}${o.status ? ` · <i>${esc(o.status)}</i>` : ''}</div>${t}<dl>${o.rows.map(r => `<dt>${esc(r[0])}</dt><dd${r[2] ? ' class="' + r[2] + '"' : ''}>${esc(r[1])}</dd>`).join('')}</dl><div class="hint">click for its ${o.path ? 'Lean source' : 'statement'} · double-click to go to it</div>`;
}
let dwell = 0;
function hover(k) {
  if (k === hoverKey) { if (k >= 0) moveCard(); return; }
  hoverKey = k; U.uHiKey.value = k; dirty = true; clearTimeout(dwell);
  if (k < 0) { card.style.display = 'none'; canvas.style.cursor = 'default'; return; }
  canvas.style.cursor = 'pointer';
  const o = facts(k); card.innerHTML = cardHTML(o); card.style.display = 'block'; moveCard();
  if (!o.title && o.f >= 0) dwell = setTimeout(() => fetchLemma(o.f, o.n, false).then(j => {
    if (hoverKey !== k || j === SKIPPED) return; const t = card.querySelector('.t'); if (!t) return;
    if (j === RESTING) t.textContent = 'its title is not asked for just now: after a failed read the site is left alone for half a minute';
    else if (j && j.title) { t.textContent = j.title; t.classList.remove('wait'); } else { t.textContent = 'its title is not in what was read'; }
    moveCard();
  }), DWELL);
}
function moveCard() {
  const w = window.innerWidth, h = window.innerHeight, r = card.getBoundingClientRect(), g = 0.02 * h;
  let x = mouse.x + g, y = mouse.y + g; if (x + r.width > w - g) x = mouse.x - g - r.width; if (y + r.height > h - g) y = Math.max(g, mouse.y - g - r.height);
  card.style.left = x + 'px'; card.style.top = y + 'px';
}
function select(k) {
  selKey = k; U.uSelKey.value = k; U.uHiWho.value = k >= 0 && A.pk.who[k] >= 0 && A.pk.kind[k] !== 4 ? A.pk.who[k] : -1;
  selRef = A.identify(k); dirty = true;
}
