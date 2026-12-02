// Plate I — the live state: what the page can rebuild by itself from what the public data gives a browser.
//
// the fetcher builds the whole plate from three sources: the export (data.pequalnp.com), the board
// (pequalnp.com/desk/board) and the proofs repository, read by git. A browser can read the first two, and cannot
// read the third: GitHub gives a browser no git history, and its API allows 60 unauthenticated calls an hour. So
// this rebuilds, by the same rules as the fetcher, exactly the parts that come
// from the export and the board: every lemma's state and time, what it rests on, the open gaps, the leases, the
// counters and the attack lines. Everything measured on the repository (proof sizes, bristles, imports, first-commit
// times and authors, the house library, the key's notes) stays as the last full build left it. A lemma newly checked
// since that build has no proof file yet: its key is listed in `live_new`, and the plate draws it pale and short.
//
// Their data stays data: this only reads parsed JSON values and copies numbers and strings into the plate's own
// arrays. Nothing here touches the page; the fetcher runs it in node against the Python build.
(function (root) {
  'use strict';
  const LEASE_WINDOW = 36 * 3600;
  const ISO = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?$/;
  // the fetcher ep(): an ISO time to whole seconds since the epoch, truncated
  function ep(s) {
    const m = ISO.exec(String(s));
    if (!m) throw new Error('an unreadable time: ' + String(s).slice(0, 40));
    let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
    if (m[7] && m[7] !== 'Z') { const z = m[7].replace(':', ''), sg = z[0] === '-' ? -1 : 1; t -= sg * (+z.slice(1, 3) * 3600 + +z.slice(3, 5) * 60); }
    return t;
  }
  const obj = (x, what) => { if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error(what + ' is not an object'); return x; };
  const arr = (x, what) => { if (!Array.isArray(x)) throw new Error(what + ' is not a list'); return x; };
  const str = x => (typeof x === 'string' ? x : x == null ? '' : String(x));
  // Python's s[:n] counts code points, not UTF-16 units
  const cut = (s, n) => { const a = Array.from(str(s)); return a.length > n ? a.slice(0, n).join('') : str(s); };
  const indexer = list => { const m = new Map(list.map((v, i) => [v, i])); return v => { let i = m.get(v); if (i === undefined) { i = list.length; list.push(v); m.set(v, i); } return i; }; };

  // the export's file names, as head.json and the overview give them: relative paths on data.pequalnp.com only
  const SAFE = /^data\/[A-Za-z0-9_.\/-]+\.json$/;
  function files(head, ov, fams) {
    const out = { map: null, programs: {} };
    const m = obj(obj(head, 'head.json').files, 'head.json files').map;
    if (typeof m !== 'string' || !SAFE.test(m) || m.includes('..')) throw new Error('head.json names no readable map');
    out.map = m;
    if (ov) for (const p of arr(obj(ov, 'the overview').programs || [], 'the overview programs')) {
      if (p && p.file && fams.includes(p.key)) {
        if (typeof p.file !== 'string' || !SAFE.test(p.file) || p.file.includes('..')) throw new Error('the overview names an unreadable map for ' + str(p.key));
        out.programs[p.key] = p.file;
      }
    }
    return out;
  }

  // base: the plate's data as the last full build left it. head, ov: head.json and the overview it names.
  // maps: {programme key: that programme's map}. board: one reading of desk/board, or null. full: the last full
  // build, when base is itself a live state (a second update): what is new is counted against it.
  // Returns a new data object; base is not changed.
  function merge(base, head, ov, maps, board, full) {
    full = full || base;
    obj(base, 'the plate data'); obj(head, 'head.json'); obj(ov, 'the overview'); obj(maps, 'the maps');
    const FAMS = base.fams, LV = base.levels, KD = base.kinds;
    const handles = [], seats = [], H = indexer(handles), S = indexer(seats);

    // the tools: the export, every lemma, its status, what it rests on
    const lem = [], deps = [];
    FAMS.forEach((fam, fi) => {
      const pm = maps[fam];
      const col = { n: [], st: '', t: [], ly: [], who: [], seat: [], ref: [] };
      if (pm) {
        obj(pm, 'the map for ' + fam);
        const sn = Array.isArray(pm.seats) ? pm.seats : [];
        for (const x of arr(pm.nodes, 'the nodes of ' + fam)) {
          arr(x, 'a node of ' + fam);
          // one character a lemma: the states are one string read by position, so anything else would hand later lemmas
          // another's state. The build fails on it (str += None raises); the update fails too, and the plate keeps what it had.
          if (typeof x[1] !== 'string' || x[1].length !== 1) throw new Error(`the ${fam} map gives lemma ${str(x[0]).slice(0, 12)} the state ${JSON.stringify(x[1] === undefined ? null : x[1]).slice(0, 12)}, not one character`);
          col.n.push(x[0]); col.st += x[1]; col.t.push(x[4]); col.ly.push(x[5]);
          const s = x.length > 6 ? x[6] : -1;
          col.seat.push(s >= 0 && s < sn.length ? S(sn[s]) : -1);
          col.who.push(x.length > 7 && x[7] ? H(x[7]) : -1);
          col.ref.push(x[3]);
          for (const d of arr(x[2] || [], 'the dependences of a node')) {
            if (Number.isInteger(d)) deps.push([fi, x[0], fi, d]);
            else { const g = /^L-([a-z0-9]+)-(\d+)$/.exec(str(d)); if (g && FAMS.includes(g[1])) deps.push([fi, x[0], FAMS.indexOf(g[1]), +g[2]]); }
          }
        }
      }
      lem.push(col);
    });

    // the tools: fold this board reading into the leases the last build gave the page
    const oldH = base.handles, L = new Map();
    for (const r of base.leases) {
      const rec = { a: r[2], x: r[3], s0: r[4], s1: r[5] };
      if (r[6]) { rec.g = r[6]; rec.e = r[7]; }
      L.set(r[0] + '|' + oldH[r[1]] + '|' + r[2], [r[0], oldH[r[1]], rec]);
    }
    let bt = base.meta.board_t || 0, snaps = (base.meta.snaps || []).slice(), fresh = false;
    if (board) {
      obj(board, 'the board');
      const t = ep(board.updated_at);
      if (t > bt) {
        fresh = true; bt = t;
        snaps.push([t, board.open_gaps, board.held_now, board.leases_total]);
        const present = new Set(), reason = new Map();
        for (const g of arr(board.gaps, 'the board gaps')) {
          reason.set(g.id, str(g.reason));
          for (const h of arr(g.holders || [], 'the holders of a gap')) {
            const a = ep(h.since), k = g.id + '|' + h.handle + '|' + a;
            present.add(k);
            let e = L.get(k);
            if (!e) L.set(k, e = [str(g.id), str(h.handle), { a, s0: t }]);
            e[2].s1 = t; e[2].x = ep(h.expires_at);
          }
        }
        for (const [k, e] of L) {
          const r = e[2];
          if (!present.has(k) && r.g === undefined) {
            r.g = t;
            r.e = !reason.has(e[0]) ? 'left' : ({ pr_open: 'submitted', resting_after_submit: 'submitted', resting_after_expiry: 'expired' }[reason.get(e[0])] || 'released');
          }
        }
      }
    }

    // the tools: the board, open gaps as the desk offers them now
    const gaps = [];
    if (board) for (const g of board.gaps) {
      const p = str(g.id).split('-');
      if (p.length !== 3 || !FAMS.includes(p[1])) continue;
      gaps.push([g.id, FAMS.indexOf(p[1]), parseInt(p[2], 10), LV.includes(g.level) ? LV.indexOf(g.level) : 1,
        KD.includes(g.kind) ? KD.indexOf(g.kind) : 0, g.points, g.twin_of || '', g.posted_at ? ep(g.posted_at) : 0, g.reason || '', cut(g.title, 260)]);
    }
    else for (const g of base.gaps) gaps.push(g);
    const lcut = bt - LEASE_WINDOW, leases = [];
    for (const [, [gid, h, r]] of L) {
      if ((r.g === undefined ? 1e12 : r.g) < lcut) continue;
      leases.push([gid, H(h), r.a, r.x, r.s0, r.s1, r.g || 0, r.e || '']);
    }
    leases.sort((p, q) => p[2] - q[2]);

    // what is new since the full build: checked now, not checked then, and with no proof file or house module to measure
    const measured = new Set(), was = new Set();
    for (const p of full.proofs) if (p[0] === 'L') measured.add(p[1] * 1e6 + p[2]);
    for (const m of full.inner) if (m.lem) measured.add(m.lem[0] * 1e6 + m.lem[1]);
    full.lem.forEach((c, f) => { for (let i = 0; i < c.n.length; i++) if (c.st[i] === 'c') was.add(f * 1e6 + c.n[i]); });
    const live_new = [];
    lem.forEach((c, f) => { for (let i = 0; i < c.n.length; i++) { const k = f * 1e6 + c.n[i]; if (c.st[i] === 'c' && !was.has(k) && !measured.has(k)) live_new.push(k); } });

    const meta = Object.assign({}, base.meta, {
      board_t: bt, snaps: snaps.filter(s => s[0] >= lcut),
      export_version: head.version === undefined ? null : head.version, export_at: head.generated_at ? ep(head.generated_at) : 0,
      counters: head.counters || {}, agents_now: head.agents_now_total === undefined ? null : head.agents_now_total,
      live: { board: fresh, export_version: head.version === undefined ? null : head.version, programmes: Object.keys(maps).length, new_hairs: live_new.length },
    });
    const attack = arr(ov.attack || [], 'the attack lines').map(a => ({ id: a.id, title: a.title, status: a.status, program: a.program, rows: a.rows }));
    return Object.assign({}, base, { meta, handles, seats, lem, deps, gaps, leases, attack, live_new });
  }

  // the fetcher, on one file's text as GitHub serves it: its size in bytes, the imports in its first 32 KiB,
  // its lines, and the length in lines of each declaration (the last 48). A count by keyword, not a parse, as there.
  const IMP = /^[ \t]*(?:public[ \t]+)?import[ \t]+(\S+)/gm;
  const DECL = /^(?:@\[[^\]\n]*\][ \t]*\n?)?(?:(?:private|protected|noncomputable|local|unsafe|partial)[ \t]+)*(?:theorem|lemma|def|instance|abbrev|structure|inductive|example)\b/gm;
  const MAXDECL = 48;
  const lineStart = (s, i) => i === 0 || s.charCodeAt(i - 1) === 10;      // Python's ^ under re.M follows only \n
  function measure(text) {
    const enc = new TextEncoder(), bytes = enc.encode(text), head = new TextDecoder('utf-8').decode(bytes.subarray(0, 32768));
    const imps = []; let m; IMP.lastIndex = 0;
    while ((m = IMP.exec(head))) { if (lineStart(head, m.index)) imps.push(m[1]); if (m[0] === '') IMP.lastIndex++; }
    const starts = []; DECL.lastIndex = 0;
    while ((m = DECL.exec(text))) { if (lineStart(text, m.index)) starts.push(m.index); if (m[0] === '') DECL.lastIndex++; }
    const nl = (a, b) => { let c = 0; for (let i = a; i < b; i++) if (text.charCodeAt(i) === 10) c++; return c; };
    const lens = starts.map((s, i) => nl(s, i + 1 < starts.length ? starts[i + 1] : text.length) + 1);
    return [bytes.length, imps, nl(0, text.length) + 1, lens.length, lens.slice(-MAXDECL)];
  }

  root.PLATE_LIVE = { merge, files, ep, measure };
})(typeof window !== 'undefined' ? window : globalThis);
