// Plate I — the instrument, reader: asking another site, politely, and keeping what was read.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
// ------------------------------------------------------------------ what is known of a thing
// Asking another site, politely. Each host has one gate: one request in flight, a second between starts, and half
// a minute of silence after any failure. A newer ask takes the place of an older one still waiting (a click's and a
// pointer's each have one place), so a sweep of the pointer leaves no queue. What is read is immutable, a lemma file
// by its ref and the source at a commit, so it is kept in the browser across sessions and asked for once while the
// browser keeps it (best effort: the browser may evict it, or keep nothing); a failure is never kept, and a stored
// entry that does not parse is deleted and asked for again. A failed title is not asked again this session; a failed
// source may be, after the silence.
const GAP = 1000, REST = 30000, DWELL = 500, RESTING = { resting: true }, SKIPPED = { skipped: true };
const gates = new Map(), asked = new Map();
let shelf = null;
function openShelf() {
  if (!shelf) shelf = new Promise(res => { try { const q = indexedDB.open('plate-reads', 1); q.onupgradeneeded = () => q.result.createObjectStore('r'); q.onsuccess = () => res(q.result); q.onerror = q.onblocked = () => res(null); } catch (e) { res(null); } });
  return shelf;
}
function shelved(u) { return openShelf().then(db => db && new Promise(res => { try { const q = db.transaction('r').objectStore('r').get(u); q.onsuccess = () => res(typeof q.result === 'string' ? q.result : null); q.onerror = () => res(null); } catch (e) { res(null); } })); }
function unshelve(u) { openShelf().then(db => { if (db) try { db.transaction('r', 'readwrite').objectStore('r').delete(u); } catch (e) { /* passed over again next time */ } }); }
function shelve(u, text) { openShelf().then(db => { if (db) try { db.transaction('r', 'readwrite').objectStore('r').put(text, u); } catch (e) { /* not kept: it is asked again next session */ } }); }
function gateOf(host) { let g = gates.get(host); if (!g) gates.set(host, g = { busy: false, last: -Infinity, until: -Infinity, wait: [null, null], timer: 0 }); return g; }
function pump(g) {
  clearTimeout(g.timer); g.timer = 0;
  if (g.busy) return;
  const now = performance.now();
  if (now < g.until) { for (let i = 0; i < 2; i++) if (g.wait[i]) { g.wait[i].done(RESTING); g.wait[i] = null; } return; }
  const i = g.wait[0] ? 0 : g.wait[1] ? 1 : -1; if (i < 0) return;
  if (now - g.last < GAP) { g.timer = setTimeout(() => pump(g), GAP - (now - g.last)); return; }
  const a = g.wait[i]; g.wait[i] = null; g.busy = true; g.last = now;
  // a failure carries its HTTP status: 0 when no answer came at all, 200 when the answer did not parse
  fetch(a.u).then(r => r.ok ? r.text() : Promise.reject(Object.assign(new Error('HTTP ' + r.status), { status: r.status })))
    .then(text => a.use(text) || { ok: false, why: 'an unreadable reply', status: 200 }, e => ({ ok: false, why: e.message, status: e.status || 0 }))
    .then(r => { g.busy = false; if (!r.ok) g.until = performance.now() + REST; a.done(r); pump(g); });
}
// resolves to { ok, text, value } once read, { ok: false, why, status } when the read failed, RESTING while the host is being
// left alone, or SKIPPED when a newer ask took its place before it was sent. A reply counts as read only when `parse`
// takes it, before it is kept and again when it is taken from the shelf, so an unreadable reply is a failure like any
// other: never kept, and followed by the host's silence.
// `fresh`: a changing address (head.json, the board), asked anew each time and never remembered for the session.
function read(u, { click = false, keep = false, retry = false, fresh = false, parse = t => t } = {}) {
  if (!fresh && asked.has(u)) return asked.get(u);
  const g = gateOf(new URL(u).host);
  const use = text => { try { return { ok: true, text, value: parse(text) }; } catch (e) { return null; } };
  const p = (keep ? shelved(u) : Promise.resolve(null)).then(text => {
    const kept = text !== null && use(text); if (kept) return kept; if (text !== null) unshelve(u);   // a spoiled entry is a miss
    if (performance.now() < g.until) return RESTING;
    return new Promise(done => { const i = click ? 0 : 1; if (g.wait[i]) g.wait[i].done(SKIPPED); g.wait[i] = { u, done, use }; pump(g); })
      .then(r => { if (r.ok && keep) shelve(u, r.text); return r; });
  }).then(r => { if ((r === RESTING || r === SKIPPED || (!r.ok && retry)) && asked.get(u) === p) asked.delete(u); return r; });
  if (!fresh) asked.set(u, p); return p;
}
// A failure with no answer at all: fetch rejects alike when the browser is offline, when an extension blocks the read,
// and when the host is down, its name does not resolve or it refuses the connection. The page cannot tell these apart,
// so it names all three and claims none.
const noAnswer = host => `no answer from ${host}: the browser may be offline, the host may be down, or an extension such as uMatrix or an ad blocker may have blocked it`;
// when a host's rest after a failure ends, in seconds since the epoch; 0 when it is not resting
function restUntil(host) { const g = gates.get(host), left = g ? g.until - performance.now() : 0; return left > 0 ? Date.now() / 1000 + left / 1000 : 0; }
function lemmaUrl(f, n) { const i = lemIdx[f].get(n); return i === undefined ? null : `${EXPORT}data/lemma/${A.idOf(f, n)}.${D.lem[f].ref[i]}.json`; }
function lemmaJSON(t) { const j = JSON.parse(t); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not a lemma'); return j; }
function fetchLemma(f, n, click) {
  const u = lemmaUrl(f, n); if (!u) return Promise.resolve(null);
  return read(u, { click, keep: true, parse: lemmaJSON }).then(r => r === RESTING || r === SKIPPED ? r : r.ok ? r.value : null);
}
