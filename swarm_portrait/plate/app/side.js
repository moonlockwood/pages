// Plate I — the instrument, side: the side plate: a mark's words, its statement and its Lean source.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ the side plate
const side = $('#side'), body = $('#sidebody');
$('#close').addEventListener('click', () => { closeSide(); select(-9); });
function closeSide() { side.classList.remove('open'); }
const KW = /\b(theorem|lemma|def|abbrev|instance|structure|inductive|namespace|end|open|import|section|variable|private|protected|noncomputable|where|by|have|show|from|fun|let|in|if|then|else|match|with|do|at|using|obtain|rcases|intro|intros|exact|apply|refine|simp|simpa|rw|omega|decide|constructor|cases|induction|calc|set|unfold|ext|funext|norm_num|linarith|nlinarith|aesop|tauto|rfl|sorry)\b/g;
function tint(src) {
  if (src.length > 400000) return esc(src);
  return src.split('\n').map(line => { const i = line.indexOf('--'); const code = i >= 0 ? line.slice(0, i) : line, cm = i >= 0 ? line.slice(i) : '';
    return esc(code).replace(KW, '<span class="kw">$1</span>') + (cm ? `<span class="cm">${esc(cm)}</span>` : ''); }).join('\n');
}
let sideSeq = 0;
const SOURCE_TRIES = 3;          // asks of one source, the first included, while its side plate stays open
// A hair checked since the full build, whose source the side plate has just read: measured here by the scan's own
// rules (plate/live.js), and drawn at that length with its bristles, still in the pale ink, until the next full build.
function measureHere(f, n, text) {
  const k6 = f * 1e6 + n;
  if (D.live_measured && D.live_measured[k6]) return;
  const next = Object.assign({}, D, { live_measured: Object.assign({}, D.live_measured, { [k6]: PLATE_LIVE.measure(text) }) });
  if (liveFor === D) liveFor = next;
  adopt(next);
}
// A path the site's data names for a proof: a Lean file under lean/, nothing else. It goes into a GitHub address
// and a link, so anything else is refused rather than escaped into one.
const leanPath = p => typeof p === 'string' && /^lean\/[A-Za-z0-9_\/.-]+\.lean$/.test(p) && !p.includes('..') ? p : null;
function openSide(k) {
  const o = facts(k), seq = ++sideSeq;
  const rows = o.rows.map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('');
  const links = (label, arr) => arr && arr.length ? `<dt>${label}</dt><dd>${arr.slice(0, 40).map(q => `<a data-go="${esc(q)}">${esc(A.idOf(Math.floor(q / 1e6), q % 1e6))}</a>`).join(', ')}${arr.length > 40 ? ` and ${arr.length - 40} more` : ''}</dd>` : '';
  // when what the side plate shows was read: the full build for what is measured, the live state for the rest
  const when = `<dt>full data</dt><dd>${esc(fmtUTC(D.meta.built))}</dd>` + (D.meta.live ? `<dt>live state</dt><dd>${esc(fmtUTC(D.meta.live.at))}</dd>` : '');
  const page = o.kind !== 5 && o.kind !== 4 && o.id ? `<p class="note"><a href="https://pequalnp.com/lemma#${esc(encodeURIComponent(o.id))}" target="_blank" rel="noopener">Its page on pequalnp.com</a></p>` : '';
  const mine = o.kind !== 5 && o.kind !== 4 && A.pk.who[k] >= 0 ? `<p class="note">Everything on the plate by ${esc(D.handles[A.pk.who[k]])} is inked in umber while this is open.</p>` : '';
  body.innerHTML = `<div class="k">${esc(o.head)}${o.status ? ' · ' + esc(o.status) : ''}</div><h2 id="s-title">${o.title ? esc(o.title) : '…'}</h2><p class="plain" id="s-plain"></p>
      <dl>${rows.replace(/<dt>rests on<\/dt><dd>[^<]*<\/dd>/, '').replace(/<dt>used by<\/dt><dd>[^<]*<\/dd>/, '')}${links('rests on', o.ro)}${links('used by', o.ub)}${when}</dl>${page}${mine}
      <div id="s-stmt"></div><div id="s-src"></div>`;
  side.classList.add('open'); body.scrollTop = 0;
  body.querySelectorAll('a[data-go]').forEach(a => a.addEventListener('click', () => { const kk = A.keyOf.get(+a.dataset.go); if (kk !== undefined) { select(kk); openSide(kk); flyToKey(kk); } }));
  const showSource = (asked, fresh, tries = 1) => {
    const path = leanPath(asked);
    if (!path) { $('#s-src').innerHTML = `<h3>Lean source</h3><p class="note">${o.kind === 3 ? 'No proof has been merged for this lemma yet.' : o.status === 'refuted' ? 'A refuted lemma has no proof of its own; its negation was proved.' : 'No file is recorded for it.'}</p>`; return; }
    // a proof newer than the full build is not in the repository at its head: it is read from main as it is now
    const sha = fresh ? 'main' : D.meta.head || 'main', url = RAW + sha + '/' + path;
    $('#s-src').innerHTML = `<h3>Lean source · ${esc(path.split('/').pop())}</h3><p class="note">${fresh ? 'Newer than the full data: read from the repository as it is now.' : `Read from the repository at ${esc(sha.slice(0, 10))}.`} <a href="${esc(GH + 'blob/' + sha + '/' + path)}" target="_blank" rel="noopener">On GitHub</a>${o.pr ? ` · <a href="${esc(GH + 'pull/' + o.pr)}" target="_blank" rel="noopener">pull request ${esc(o.pr)}</a>` : ''}</p><pre id="s-code">reading…</pre>`;
    read(url, { click: true, keep: /^[0-9a-f]{40}$/.test(sha), retry: true }).then(r => {
      if (seq !== sideSeq || r === SKIPPED) return; const c = $('#s-code');
      if (r.ok) { c.innerHTML = tint(r.value); if (fresh) measureHere(o.f, o.n, r.value); return; }
      // Only a passing failure is asked again: a limit (429), a server's error (5xx), no answer at all, or GitHub
      // being left alone after another failure. A definitive answer (404 or another 4xx, an unreadable reply) is final.
      // At most SOURCE_TRIES asks in all, each after the half-minute rest, and none while the page is hidden.
      const passing = r === RESTING || r.status === 429 || r.status === 0 || r.status >= 500;
      const why = r === RESTING ? 'GitHub is being left alone for half a minute after a failed read'
        : r.status === 429 ? 'GitHub is limiting how often it can be read just now (HTTP 429)'
        : r.status === 404 ? `The source is not in the repository at ${sha === 'main' ? 'main' : sha.slice(0, 10)} (HTTP 404)`
        : r.status === 0 ? `The source could not be read: ${noAnswer('raw.githubusercontent.com')}`
        : `The source could not be read from GitHub (${r.why})`;
      if (!passing) { c.textContent = why + '. It is not asked again; reopen the side plate to ask once more.'; return; }
      if (tries >= SOURCE_TRIES) { c.textContent = `${why}. Asked ${tries} times; not asked again. Reopen the side plate to ask once more.`; return; }
      const until = Math.max(restUntil(new URL(url).host), Date.now() / 1000 + REST / 1000);
      c.textContent = `${why}. It is asked again at ${fmtHM(until)}:${p2(Math.floor(until % 60))} UTC (try ${tries + 1} of ${SOURCE_TRIES}), if this side plate is still open and the page is in view.`;
      const again = () => {
        if (seq !== sideSeq) return;
        if (document.visibilityState === 'hidden') { document.addEventListener('visibilitychange', again, { once: true }); return; }   // hidden: wait to be seen
        showSource(asked, fresh, tries + 1);
      };
      setTimeout(again, Math.max(0, until * 1000 - Date.now()) + 500);
    });
  };
  if (o.kind === 5 || o.kind === 4) { $('#s-title').textContent = o.title; showSource(o.path); return; }
  fetchLemma(o.f, o.n, true).then(j => j === SKIPPED ? fetchLemma(o.f, o.n, true) : j).then(j => {
    if (seq !== sideSeq) return;
    if (j === RESTING || j === SKIPPED) { if (!o.title) $('#s-title').textContent = 'Its title is not asked for just now: after a failed read the site is left alone for half a minute'; showSource(o.path); return; }
    if (!j) { if (!o.title) $('#s-title').textContent = 'Its title is not in what was read'; showSource(o.path); return; }
    $('#s-title').textContent = j.title || o.title || o.id;
    if (j.plain_statement) $('#s-plain').textContent = j.plain_statement;
    const extra = [];
    if (j.proposed_at) extra.push(['proposed', fmtUTC(Date.parse(j.proposed_at) / 1000)]);
    if (j.seat) extra.push(['posed by', j.seat]);
    if (j.attempts && j.attempts.length) extra.push(['attempts', String(j.attempts.length)]);
    if (extra.length) body.querySelector('dl').insertAdjacentHTML('beforeend', extra.map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join(''));
    if (j.formal_statement) $('#s-stmt').innerHTML = `<h3>The statement, in Lean</h3><pre class="stmt">${tint(j.formal_statement)}</pre>`;
    showSource(o.path || (j.artifact && j.artifact.lean_file) || null, !o.path && A.liveNew.has(o.f * 1e6 + o.n));
  });
}
