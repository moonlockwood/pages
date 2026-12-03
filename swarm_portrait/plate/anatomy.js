// Plate I — anatomy. Turns window.PLATE_DATA into what is drawn and what can be pointed at.
// Nothing here is random: every position is a function of a number, a size, an import or a time in the data.
// (`hash` gives a fixed small offset from an index, so that two things do not lie exactly on one another.)
(function () {
  'use strict';
  const P = (window.PLATE = window.PLATE || {});
  const GA = Math.PI * (3 - Math.sqrt(5));
  const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  // Ribbon instance: A3 B3 | wA wB | t0 g0 g1 | alpha tone lod | key who      (16 floats)
  // Point instance:  P3 | t0 f0 f1 | size type lod | key who alpha            (12 floats)
  const SEG = 16, PT = 12;
  // tones: 0 swarm ink, 1 warm ink (reductions), 2 house sepia, 3 swarm hair (faded at the foot), 4 import fibre, 5 grey (refuted)
  // point types: 0 ring, 1 held, 2 double ring, 3 tip, 4 retired, 5 house node, 6 in work, 7 ring not on the board

  // Which marks the key should name under the glass: the nearest of each kind to a point a little right of the middle of
  // the view, among the marks that are drawn at this moment and near the focus. v = { e: the view-projection matrix's
  // sixteen elements, w, h: the window, F: the focus distance, near: the near plane, relT, T: the moment, homeDist }.
  // A candidate is one mark with everything said of it (a ring with its own lease), kept or dropped as a whole.
  P.chooseHints = function (A, v) {
    const pk = A.pk, D = A.D, e = v.e, best = {};
    const want = (name, k, d, extra) => { if (!best[name] || d < best[name].d) best[name] = Object.assign({ k, d }, extra || {}); };
    for (let k = 0; k < pk.n; k++) {
      if (pk.t0[k] > v.relT) continue;                                        // not yet drawn at this moment
      const kd = pk.kind[k], i = k * 3, s = kd === 0 || kd === 4 ? pk.b : pk.a, x = s[i], y = s[i + 1], z = s[i + 2];
      const ww = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (ww < v.near || ww > v.F * 1.35) continue;                           // nearer than the near plane is not drawn; far behind the focus is not what is looked at
      const zc = e[2] * x + e[6] * y + e[10] * z + e[14]; if (zc < -ww || zc > ww) continue;   // outside the depth the view keeps
      const sx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / ww * 0.5 + 0.5) * v.w, sy = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / ww * 0.5) * v.h;
      if (sx < v.w * 0.3 || sx > v.w * 0.88 || sy < v.h * 0.14 || sy > v.h * 0.7) continue;
      const d = Math.hypot(sx - v.w * 0.58, sy - v.h * 0.4) + (ww - v.F) * 40;
      if (kd === 0) {
        const fi = pk.file[k];
        if (fi >= 0) { const p = D.proofs[fi]; if (p[10] > 3 && v.homeDist / ww >= 3.2 * 0.8) want('pappus', k, d); const fm = A.fibreOf.get(k); if (fm !== undefined) want('fibre', k, d, { mod: fm }); }   // a pappus is named only where its bristles are drawn
        // a dependence's ribbons are inked when the later of its two lemmas appears: only those inked by this moment count
        const dr = A.drawnRests.get(pk.fam[k] * 1e6 + pk.num[k]); if (dr) { const now = dr.filter(r => r[1] <= v.relT).map(r => r[0]); if (now.length) want('rests', k, d, { on: now }); }
      } else if (kd === 1) want('stub', k, d);
      else if (kd === 4) want('barb', k, d);
      else if (kd === 3) {
        const gi = pk.gap[k]; if (gi >= 0 && D.gaps[gi][6]) want('twin', k, d); else want('ring', k, d);
        const ls = A.leaseOfKey.get(k);
        if (ls) for (const li of ls) if (A.spans[li * 3] <= v.T && A.spans[li * 3 + 2] > v.T) { want('held', k, d, { li }); break; }   // this ring and this ring's lease, together
      }
    }
    return best;
  };

  P.build = function (D) {
    const FAM = D.fams, NF = FAM.length;
    const famMax = FAM.map(() => 1);
    D.lem.forEach((c, f) => { for (const n of c.n) if (n > famMax[f]) famMax[f] = n; });
    for (const p of D.proofs) if (p[2] > famMax[p[1]]) famMax[p[1]] = p[2];
    for (const g of D.gaps) if (g[2] > famMax[g[1]]) famMax[g[1]] = g[2];

    let T0 = D.meta.first_t || 1e12;
    D.lem.forEach(c => { for (const t of c.t) if (t && t < T0) T0 = t; });
    const Tend = Math.max(D.meta.head_t || 0, D.meta.board_t || 0, D.meta.export_at || 0);
    const rel = T => T - T0;

    const HEAD = [[0.2, 3.25, 0], [-3.55, 3.05, 0.3], [3.75, 2.75, -0.2], [-4.75, 1.72, 0.5], [4.85, 1.55, 0.5], [2.35, 0.95, 1.9]];
    const HS = 1.55;
    const SCALE = famMax.map(n => HS * Math.cbrt(n / famMax[0]));
    const R0 = 0.15;
    const LN0 = Math.log(150), LN1 = Math.log(540000);
    const hairLen = b => 0.22 + 0.80 * Math.min(1, Math.max(0, (Math.log(Math.max(b, 150)) - LN0) / (LN1 - LN0)));
    const sizes = D.proofs.map(p => p[4]).sort((a, b) => a - b);
    const LMED = hairLen(sizes.length ? sizes[sizes.length >> 1] : 60000);
    const SHELL = R0 + LMED;

    const segs = [], pts = [];
    const seg = (a, b, wa, wb, t0, g0, g1, alpha, tone, lod, key, who) =>
      segs.push(a[0], a[1], a[2], b[0], b[1], b[2], wa, wb, t0, g0, g1, alpha, tone, lod, key, who);
    const pt = (p, t0, f0, f1, size, type, lod, key, who, alpha) =>
      pts.push(p[0], p[1], p[2], t0, f0, f1, size, type, lod, key, who, alpha);

    const dir = (fam, num, out) => {
      const n = famMax[fam] + 1, y = -1 + 2 * (num + 0.5) / n, r = Math.sqrt(Math.max(0, 1 - y * y)), a = num * GA;
      out[0] = Math.cos(a) * r; out[1] = y; out[2] = Math.sin(a) * r; return out;
    };
    const at = (fam, v, radius, out) => {
      const s = SCALE[fam], c = HEAD[fam];
      out[0] = c[0] + v[0] * radius * s; out[1] = c[1] + v[1] * radius * s; out[2] = c[2] + v[2] * radius * s; return out;
    };
    // two unit vectors across v
    const frame = (v, ax, bx) => {
      let x = -v[2], z = v[0]; let l = Math.hypot(x, z);
      if (l < 1e-4) { x = 1; z = 0; l = 1; }
      ax[0] = x / l; ax[1] = 0; ax[2] = z / l;
      bx[0] = v[1] * ax[2] - v[2] * ax[1]; bx[1] = v[2] * ax[0] - v[0] * ax[2]; bx[2] = v[0] * ax[1] - v[1] * ax[0];
    };
    function curve(pts3, w0, w1, t0, alpha, tone, lod, key, who, gspan) {
      const n = pts3.length - 1; gspan = gspan || 1;
      for (let i = 0; i < n; i++) seg(pts3[i], pts3[i + 1], w0 + (w1 - w0) * i / n, w0 + (w1 - w0) * (i + 1) / n, t0, i / n * gspan, (i + 1) / n * gspan, alpha, tone, lod, key, who);
    }
    const bez = (p0, p1, p2, p3, n) => {
      const out = [];
      for (let i = 0; i <= n; i++) { const u = i / n, m = 1 - u, q = [0, 0, 0];
        for (let k = 0; k < 3; k++) q[k] = m * m * m * p0[k] + 3 * m * m * u * p1[k] + 3 * m * u * u * p2[k] + u * u * u * p3[k];
        out.push(q); }
      return out;
    };

    // ------------------------------------------------------------ the pick table
    const pk = { n: 0, a: [], b: [], t0: [], t1: [], kind: [], fam: [], num: [], file: [], inner: [], gap: [], who: [], st: [] };
    const pick = (a, b, t0, kind, fam, num, file, inner, gap, who, st) => {
      pk.a.push(a[0], a[1], a[2]); pk.b.push(b[0], b[1], b[2]); pk.t0.push(t0); pk.t1.push(1e12);
      pk.kind.push(kind); pk.fam.push(fam); pk.num.push(num); pk.file.push(file); pk.inner.push(inner); pk.gap.push(gap); pk.who.push(who); pk.st.push(st);
      return pk.n++;
    };

    // ------------------------------------------------------------ indices
    const fileOf = new Map(), extras = new Map();           // fam*1e6+num -> proof index (L) ; -> [proof indices of R and V]
    D.proofs.forEach((p, i) => { const k = p[1] * 1e6 + p[2]; if (p[0] === 'L') fileOf.set(k, i); else { if (!extras.has(k)) extras.set(k, []); extras.get(k).push(i); } });
    const houseOf = new Map();
    D.inner.forEach((m, i) => { if (m.lem) { const k = m.lem[0] * 1e6 + m.lem[1]; if (!houseOf.has(k)) houseOf.set(k, i); } });
    const gapOf = new Map(); D.gaps.forEach((g, i) => gapOf.set(g[0], i));
    const pad = n => String(n).padStart(3, '0');
    const idOf = (f, n) => `L-${FAM[f]}-${pad(n)}`;
    const gapAt = (f, n) => { let g = gapOf.get(idOf(f, n)); if (g === undefined) g = gapOf.get(`L-${FAM[f]}-${n}`); return g; };
    const lemIdx = FAM.map(() => new Map());
    D.lem.forEach((c, f) => c.n.forEach((n, i) => lemIdx[f].set(n, i)));
    const keyOf = new Map();                                   // fam*1e6+num -> pick index
    const fileKey = new Map();                                 // a reduction's or variant's own file name -> pick index
    const tipOf = new Map();                                   // fam*1e6+num -> [x,y,z, vx,vy,vz, t]

    // ------------------------------------------------------------ the house library first: fibres need its nodes
    const inner = D.inner, N = inner.length;
    const crown = inner.findIndex(m => m.n === 'Defs');
    const isRoot = inner.map(m => m.a === 'Defs' && m.n !== 'Defs');
    const skip = inner.map(m => m.a === 'root' || m.a === 'CheckLemma');
    const AREAS = ['MetaComplexity', 'Library', 'Gct', 'ProofComplexity', 'CircuitLowerBounds', 'Search'];
    const depth = new Int32Array(N).fill(-1), parent = new Int32Array(N).fill(-1);
    const dep = i => {
      if (depth[i] >= 0) return depth[i];
      depth[i] = 0; let best = -1, bd = -1;
      for (const j of inner[i].im) {
        if (skip[j]) continue;
        const anchor = (j === crown || isRoot[j]) ? crown : j, dj = anchor === crown ? 0 : dep(j);
        if (dj > bd) { bd = dj; best = anchor; }
      }
      parent[i] = best; depth[i] = bd + 1; return depth[i];
    };
    const ros = []; for (let i = 0; i < N; i++) if (AREAS.includes(inner[i].a)) { dep(i); ros.push(i); }
    const kids = new Map(), tops = [];
    for (const i of ros) { const p = parent[i]; if (p === crown || p < 0) tops.push(i); else { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(i); } }
    const leaves = new Float32Array(N);
    const count = i => { const k = kids.get(i); if (!k) return (leaves[i] = 1); let s = 0; for (const j of k) s += count(j); return (leaves[i] = s); };
    tops.forEach(count);
    tops.sort((a, b) => AREAS.indexOf(inner[a].a) - AREAS.indexOf(inner[b].a) || (parent[a] < 0) - (parent[b] < 0) || leaves[b] - leaves[a]);
    const total = tops.reduce((s, i) => s + leaves[i], 0) || 1;
    const npos = new Float32Array(N * 3), placed = new Uint8Array(N), nodeKey = new Int32Array(N).fill(-1);
    const labels = [], areaTip = {};
    const lnb = b => Math.min(1, Math.max(0, (Math.log(Math.max(b, 150)) - LN0) / (LN1 - LN0)));
    // A frond: a leaf of the rosette. rho is distance from the crown by depth of import; the leaf rises, arches over
    // and its edges lift, so that turned in the hand it is a body and not a fan.
    function frondPoint(a, dpt, mid, half, i) {
      const rho = 0.42 + 3.3 * (1 - Math.exp(-dpt / 7.5)) + (hash(i) - 0.5) * 0.10;
      const edge = half > 1e-4 ? Math.abs(a - mid) / half : 0;
      const y = 0.02 + 1.25 * (1 - Math.exp(-Math.pow(dpt / 11, 2))) + edge * edge * 0.16 * (rho / 3.6) + (hash(i * 3.1) - 0.5) * 0.05;
      return [Math.cos(a) * rho * 1.25, y, Math.sin(a) * rho * 0.9, rho];
    }
    function nodeMark(i, p, w) {
      const m = inner[i], t0 = rel(m.t || T0);
      const k = pick(p, p, t0, 5, m.lem ? m.lem[0] : -1, m.lem ? m.lem[1] : -1, -1, i, -1, -1, 0);
      nodeKey[i] = k;
      pt(p, t0, 1e12, 1e12, 1.3 + 2.6 * lnb(m.b), 5, 0.9, k, -1, 0.55);
      npos.set(p, i * 3); placed[i] = 1;
    }
    function place(i, a0, a1, dpt, pp, mid, half) {
      const a = (a0 + a1) / 2, q = frondPoint(a, dpt, mid, half, i), p = [q[0], q[1], q[2]];
      const w = 0.5 + 0.95 * Math.pow(leaves[i], 0.42), t0 = rel(inner[i].t || T0);
      const ar = inner[i].a, cur = areaTip[ar]; if (!cur || q[3] > cur.rho) areaTip[ar] = { rho: q[3], p };
      nodeMark(i, p, w);
      const k = nodeKey[i];
      if (pp) {
        const c1 = [pp.p[0] + pp.d[0] * 0.22 * pp.len, pp.p[1] + pp.d[1] * 0.22 * pp.len, pp.p[2] + pp.d[2] * 0.22 * pp.len];
        const c2 = [p[0] + (pp.p[0] - p[0]) * 0.35, p[1] + (pp.p[1] - p[1]) * 0.2, p[2] + (pp.p[2] - p[2]) * 0.35];
        curve(bez(pp.p, c1, c2, p, 8), pp.w, w, t0, 0.82, 2, 0, k, -1);
      } else {
        // imports nothing of the house: it stands by itself, a short stroke from the ground
        curve(bez([p[0] * 0.965, 0, p[2] * 0.965], [p[0] * 0.975, p[1] * 0.3, p[2] * 0.975], [p[0] * 0.99, p[1] * 0.8, p[2] * 0.99], p, 3), w * 0.7, w * 0.8, t0, 0.7, 2, 0, k, -1);
      }
      const from = pp ? pp.p : [0, 0, 0];
      const dl = Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]) || 1;
      const me = { p, d: [(p[0] - from[0]) / dl, (p[1] - from[1]) / dl, (p[2] - from[2]) / dl], w, len: dl };
      const ks = kids.get(i); if (!ks) return;
      ks.sort((x, y2) => leaves[y2] - leaves[x]);
      const ord = []; ks.forEach((c, n) => (n % 2 ? ord.push(c) : ord.unshift(c)));   // the largest child in the middle
      let acc = a0; for (const c of ord) { const span = (a1 - a0) * leaves[c] / leaves[i]; place(c, acc, acc + span, dpt + 1, me, mid, half); acc += span; }
    }
    {
      // each area is one frond; the fronds go right round the crown
      const byArea = AREAS.map(a => tops.filter(i => inner[i].a === a));
      const gap = 0.06; let acc = -Math.PI * 0.94;
      byArea.forEach((list, ai) => {
        const lv = list.reduce((s, i) => s + leaves[i], 0); if (!lv) return;
        const span = (2 * Math.PI - gap * AREAS.length) * lv / total, mid = acc + span / 2, half = span / 2;
        let a = acc;
        for (const i of list) {
          const sp = span * leaves[i] / lv;
          place(i, a, a + sp, 1, parent[i] === crown ? { p: [0, 0, 0], d: [Math.cos(a + sp / 2), 0.25, Math.sin(a + sp / 2)], w: 2.2, len: 1 } : null, mid, half);
          a += sp;
        }
        labels.push({ kind: 'area', name: AREAS[ai], p: () => { const t = areaTip[AREAS[ai]]; return t ? [t.p[0] * 1.07, t.p[1] + 0.16, t.p[2] * 1.07] : [0, 0, 0]; } });
        acc += span + gap;
      });
    }
    {
      // the root: what the crown itself imports, and what those import
      const rd = new Int32Array(N).fill(-1), rp = new Int32Array(N).fill(-1); rd[crown] = 0;
      let changed = crown >= 0;
      while (changed) { changed = false; for (let i = 0; i < N; i++) if (rd[i] >= 0) for (const j of inner[i].im) if (isRoot[j] && rd[j] < rd[i] + 1) { rd[j] = rd[i] + 1; rp[j] = i; changed = true; } }
      const rk = new Map(); for (let i = 0; i < N; i++) if (isRoot[i] && rp[i] >= 0) { if (!rk.has(rp[i])) rk.set(rp[i], []); rk.get(rp[i]).push(i); }
      const rl = new Float32Array(N); const cnt = i => { const k = rk.get(i); if (!k) return (rl[i] = 1); let s = 0; for (const j of k) s += cnt(j); return (rl[i] = s); };
      if (crown >= 0) cnt(crown);
      const put = (i, a0, a1, dp, pp) => {
        const a = (a0 + a1) / 2, len = 0.22 + 1.25 * (1 - Math.exp(-dp / 4.5)) + (hash(i * 7.3) - 0.5) * 0.14;
        // azimuth round the tap root from the same angle, so the root is a cone and not a comb
        const spread = Math.sin(a * 0.5) * len * 1.5, az = a * 2.4;
        const p = i === crown ? [0, 0, 0] : [Math.cos(az) * spread, -Math.cos(a * 0.5) * len - 0.05, Math.sin(az) * spread];
        const w = 0.5 + 0.9 * Math.pow(rl[i], 0.45);
        if (i !== crown) nodeMark(i, p, w); else { npos.set(p, i * 3); placed[i] = 1; nodeKey[i] = pick(p, p, rel(inner[i].t || T0), 5, -1, -1, -1, i, -1, -1, 0); }
        if (pp) curve(bez(pp.p, [pp.p[0] + (p[0] - pp.p[0]) * 0.2, pp.p[1] + (p[1] - pp.p[1]) * 0.6, pp.p[2] + (p[2] - pp.p[2]) * 0.2], [p[0], p[1] + (pp.p[1] - p[1]) * 0.25, p[2]], p, 7), pp.w, w, rel(inner[i].t || T0), 0.82, 2, 0, nodeKey[i], -1);
        const k = rk.get(i); if (!k) return; k.sort((x, y) => rl[y] - rl[x]); const ord = []; k.forEach((c, n) => (n % 2 ? ord.push(c) : ord.unshift(c)));
        let acc = a0; for (const c of ord) { const span = (a1 - a0) * rl[c] / rl[i]; put(c, acc, acc + span, dp + 1, { p, w }); acc += span; }
      };
      if (crown >= 0) put(crown, -Math.PI, Math.PI, 0, null);
    }
    // every other import of the house library: the finer veins that join branch to branch
    let veins = 0;
    for (let i = 0; i < N; i++) {
      if (!placed[i]) continue;
      for (const j of inner[i].im) {
        if (!placed[j] || j === parent[i] || j === crown && parent[i] === crown) continue;
        if (isRoot[i] && inner[j].im.length >= 0 && j === crown) continue;
        const a = [npos[i * 3], npos[i * 3 + 1], npos[i * 3 + 2]], b = [npos[j * 3], npos[j * 3 + 1], npos[j * 3 + 2]];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), lift = 0.03 + 0.07 * d;
        curve(bez(a, [a[0] + (b[0] - a[0]) * 0.3, a[1] + lift, a[2] + (b[2] - a[2]) * 0.3], [a[0] + (b[0] - a[0]) * 0.7, b[1] + lift, a[2] + (b[2] - a[2]) * 0.7], b, 10), 0.3, 0.3, rel(inner[i].t || T0), 0.17, 4, 0, nodeKey[i], -1);
        veins++;
      }
    }

    // ------------------------------------------------------------ stalks
    const firstT = FAM.map(() => 1e12);
    D.lem.forEach((c, f) => { for (const t of c.t) if (t && t < firstT[f]) firstT[f] = t; });
    for (const p of D.proofs) if (p[5] && p[5] < firstT[p[1]]) firstT[p[1]] = p[5];
    const stalkCtl = f => { const h = HEAD[f]; return f === 0 ? [[0, 0, 0], [-0.22, h[1] * 0.35, 0.05], [-0.2, h[1] * 0.7, 0], h] : [[0, 0, 0], [h[0] * 0.62, h[1] * 0.02, h[2] * 0.6], [h[0] * 0.98, h[1] * 0.3, h[2]], h]; };
    const stalkAt = (f, u, out) => { const c = stalkCtl(f), m = 1 - u; for (let k = 0; k < 3; k++) out[k] = m * m * m * c[0][k] + 3 * m * m * u * c[1][k] + 3 * m * u * u * c[2][k] + u * u * u * c[3][k]; return out; };
    FAM.forEach((_, f) => {
      if (firstT[f] > 1e11) return;
      const c = stalkCtl(f);
      curve(bez(c[0], c[1], c[2], c[3], 48), f === 0 ? 3.4 : 1.9, f === 0 ? 1.9 : 0.9, rel(firstT[f]) - 1, 0.9, 0, 0, -2, -1);
      labels.push({ kind: 'head', fam: f, name: FAM[f], from: firstT[f], p: () => [HEAD[f][0], HEAD[f][1] - (R0 + 1.03) * SCALE[f] - 0.16, HEAD[f][2]] });
    });

    // ------------------------------------------------------------ the heads: one place for every lemma number
    const v = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], ax = [0, 0, 0], bx = [0, 0, 0], q = [0, 0, 0];
    let nBristle = 0, nHair = 0, nStub = 0, nRing = 0, nUnknownSize = 0, nLive = 0;
    // a lemma checked since the last full build (plate/live.js): no file has been measured for it yet
    const liveNew = new Set(D.live_new || []);
    // a new hair whose source the side plate read and measured (plate/live.js measure): [bytes, imports, lines, declarations, lengths]
    const liveMeasured = D.live_measured || {};
    let nMeasuredHere = 0;
    const seen = FAM.map(() => new Set());
    // the moment each hair is inked: the count under the clock and the bars on the scale are read from these, so a
    // live update moves them with the hairs
    const hairT = [], paleT = [];
    function hair(f, n, fileIdx, innerIdx, t, who, st) {
      hairT.push(t);
      const file = fileIdx >= 0 ? D.proofs[fileIdx] : null, hm = innerIdx >= 0 ? inner[innerIdx] : null;
      const meas = !file && !hm ? liveMeasured[f * 1e6 + n] : undefined;
      const bytes = file ? file[4] : hm ? hm.b : meas ? meas[0] : 0;
      const len = bytes ? hairLen(bytes) : 0.16;
      if (!bytes) nUnknownSize++;
      dir(f, n, v); at(f, v, R0, a); at(f, v, R0 + len, b);
      const t0 = rel(t), house = !file, unmeasured = !file && !hm && liveNew.has(f * 1e6 + n);
      if (unmeasured) paleT.push(t);
      const k = pick(a, b, t0, 0, f, n, fileIdx, innerIdx, -1, who, st);
      keyOf.set(f * 1e6 + n, k); tipOf.set(f * 1e6 + n, [b[0], b[1], b[2], v[0], v[1], v[2], t0]);
      if (unmeasured && meas) {            // measured in the page: its length and bristles, still in the pale ink
        seg(a, b, 0.8, 0.5, t0, 0, 1, 0.3, 6, 0, k, who);
        pt(b, t0, 1e12, 1e12, 1.9, 3, 0, k, who, 0.34);
        nLive++; nMeasuredHere++;
      } else if (unmeasured) {             // quieter: a pale ink, thinner, and a faint tip
        seg(a, b, 0.55, 0.35, t0, 0, 1, 0.2, 6, 0, k, who);
        pt(b, t0, 1e12, 1e12, 1.4, 3, 0, k, who, 0.18);
        nLive++;
      } else {
        seg(a, b, 0.8, 0.5, t0, 0, 1, house ? 0.28 : 0.215, house ? 2 : 3, 0, k, who);
        pt(b, t0, 1e12, 1e12, 1.9, 3, 0, k, who, house ? 0.4 : 0.44);
      }
      nHair++;
      // the pappus: one bristle for each declaration that stands before the theorem in the file, as long as the
      // square root of its lines. Seen only under the glass.
      const lens = file ? file[11] : meas ? meas[4] : null;
      if (lens && lens.length > 1) {
        frame(v, ax, bx);
        const s = SCALE[f], m = lens.length - 1;
        for (let j = 0; j < m; j++) {
          const az = j * GA, tilt = 0.55 + 0.5 * ((j + 0.5) / m), l = (0.010 + 0.0075 * Math.sqrt(lens[j])) * s;
          const ct = Math.cos(tilt), sn = Math.sin(tilt), ca = Math.cos(az), sa = Math.sin(az);
          q[0] = b[0] + (v[0] * ct + (ax[0] * ca + bx[0] * sa) * sn) * l; q[1] = b[1] + (v[1] * ct + (ax[1] * ca + bx[1] * sa) * sn) * l; q[2] = b[2] + (v[2] * ct + (ax[2] * ca + bx[2] * sa) * sn) * l;
          seg(b, q, 0.3, 0.16, t0, 0.8, 1, 0.36, meas ? 6 : 0, 3.2, k, who);   // a measured-here pappus keeps the pale ink
          nBristle++;
        }
      }
      // reductions and variants of this gap: barbs two-thirds of the way up
      const ex = extras.get(f * 1e6 + n);
      if (ex) barbs(f, n, ex, R0 + 0.62 * len);
    }
    function barbs(f, n, ex, start) {
      dir(f, n, v); frame(v, ax, bx);
      const s = SCALE[f], c = HEAD[f];
      ex.forEach((pi, j) => {
        const p = D.proofs[pi], ang = (p[3] + (p[0] === 'V' ? 0.5 : 0)) * GA, tilt = 0.42, l = hairLen(p[4]) * 0.34 * s;
        const d0 = Math.cos(tilt), d1 = Math.sin(tilt), ca = Math.cos(ang), sa = Math.sin(ang);
        for (let k = 0; k < 3; k++) { a[k] = c[k] + v[k] * start * s; b[k] = a[k] + (v[k] * d0 + (ax[k] * ca + bx[k] * sa) * d1) * l; }
        const t0 = rel(p[5]);
        const key = pick(a, b, t0, 4, f, n, pi, -1, -1, p[6], 0);
        fileKey.set(p[12], key);
        seg(a, b, 0.62, 0.36, t0, 0, 1, 0.5, 1, 0, key, -1);
        pt(b, t0, 1e12, 1e12, 1.5, 3, 1.4, key, -1, 0.45);
      });
    }
    D.lem.forEach((c, f) => {
      const st = c.st;
      for (let i = 0; i < c.n.length; i++) {
        const n = c.n[i], s = st[i], k6 = f * 1e6 + n;
        seen[f].add(n);
        const fi = fileOf.has(k6) ? fileOf.get(k6) : -1, hi = houseOf.has(k6) ? houseOf.get(k6) : -1;
        if (s === 'c' || fi >= 0) {
          const t = fi >= 0 ? D.proofs[fi][5] : c.t[i];
          hair(f, n, fi, fi >= 0 ? -1 : hi, t || c.t[i], c.who[i], 'c');
        } else if (s === 'r') {
          // refuted: a stub on the receptacle, crossed
          dir(f, n, v); at(f, v, R0, a); at(f, v, R0 + 0.05, b);
          const t0 = rel(c.t[i]);
          const k = pick(a, b, t0, 1, f, n, -1, -1, -1, -1, 'r');
          keyOf.set(k6, k); tipOf.set(k6, [b[0], b[1], b[2], v[0], v[1], v[2], t0]);
          seg(a, b, 0.5, 0.4, t0, 0, 1, 0.12, 5, 0, k, -1);
          frame(v, ax, bx); const s2 = SCALE[f] * 0.011, ca = Math.cos(n * GA * 3.1), sa = Math.sin(n * GA * 3.1);
          for (let kk = 0; kk < 3; kk++) { q[kk] = b[kk] - (ax[kk] * ca + bx[kk] * sa) * s2; a[kk] = b[kk] + (ax[kk] * ca + bx[kk] * sa) * s2; }
          seg(q, a, 0.36, 0.36, t0, 0.8, 1, 0.3, 5, 2.6, k, -1);
          nStub++;
        } else if (s === 'x') {
          dir(f, n, v); at(f, v, R0 + 0.012, a);
          const t0 = rel(c.t[i]);
          const k = pick(a, a, t0, 2, f, n, -1, -1, -1, -1, 'x');
          keyOf.set(k6, k); tipOf.set(k6, [a[0], a[1], a[2], v[0], v[1], v[2], t0]);
          pt(a, t0, 1e12, 1e12, 1.6, 4, 1.6, k, -1, 0.5);
        }
      }
    });
    // a proof file whose number the map does not list is still a proof: it gets its hair
    D.proofs.forEach((p, i) => { if (p[0] === 'L' && !seen[p[1]].has(p[2])) { seen[p[1]].add(p[2]); hair(p[1], p[2], i, -1, p[5], -1, 'c'); } });
    // reductions of gaps that have no hair yet stand on the receptacle at their gap's place
    for (const [k6, ex] of extras) if (!fileOf.has(k6) && !(keyOf.has(k6) && pk.kind[keyOf.get(k6)] === 0)) barbs(Math.floor(k6 / 1e6), k6 % 1e6, ex, R0);

    // open: rings at the shell. A refutation sits just outside the statement it negates.
    const LV_SIZE = [2.4, 3.0, 5.0, 8.0];
    const ringPos = new Map();
    function ring(f, n, t, gi, st, out) {
      const g = gi >= 0 ? D.gaps[gi] : null;
      let pf = f, pn = n, lift = 0;
      if (g && g[6]) { const m = /^L-([a-z0-9]+)-(\d+)$/.exec(g[6]); if (m && FAM.indexOf(m[1]) >= 0) { pf = FAM.indexOf(m[1]); pn = +m[2]; lift = 0.034; } }
      dir(pf, pn, v); at(pf, v, SHELL + lift, out);
      return g;
    }
    D.lem.forEach((c, f) => {
      for (let i = 0; i < c.n.length; i++) {
        const s = c.st[i]; if (s !== 'j' && s !== 'w' && s !== 'b') continue;
        const n = c.n[i], k6 = f * 1e6 + n; if (keyOf.has(k6)) continue;
        const gi = gapAt(f, n), g = ring(f, n, c.t[i], gi === undefined ? -1 : gi, s, a);
        const t0 = rel((g && g[7]) || c.t[i]);
        const k = pick(a, a, t0, 3, f, n, -1, -1, gi === undefined ? -1 : gi, -1, s);
        keyOf.set(k6, k); tipOf.set(k6, [a[0], a[1], a[2], v[0], v[1], v[2], t0]); ringPos.set(idOf(f, n), [a[0], a[1], a[2]]);
        const size = g ? LV_SIZE[g[3]] * (g[4] === 1 ? 0.7 : 1) : 2.2;
        pt(a, t0, 1e12, 1e12, size, s === 'w' ? 6 : g ? (g[3] === 3 ? 2 : 0) : 7, 0, k, -1, g ? 0.42 : 0.26);
        nRing++;
      }
    });
    D.gaps.forEach((g, gi) => {                       // on the board but not yet in the export's map
      const k6 = g[1] * 1e6 + g[2]; if (keyOf.has(k6)) return;
      ring(g[1], g[2], g[7], gi, 'j', a);
      const t0 = rel(g[7] || D.meta.board_t);
      const k = pick(a, a, t0, 3, g[1], g[2], -1, -1, gi, -1, 'j');
      keyOf.set(k6, k); tipOf.set(k6, [a[0], a[1], a[2], v[0], v[1], v[2], t0]); ringPos.set(g[0], [a[0], a[1], a[2]]);
      pt(a, t0, 1e12, 1e12, LV_SIZE[g[3]] * (g[4] === 1 ? 0.7 : 1), g[3] === 3 ? 2 : 0, 0, k, -1, 0.42); nRing++;
    });

    // held: a ring filled vermilion from the second the lease was taken until it was seen to end
    const leaseOfKey = new Map();
    const spans = [];
    D.leases.forEach((L, li) => {
      const m = /^L-([a-z0-9]+)-(\d+)$/.exec(L[0]); if (!m) return;
      const f = FAM.indexOf(m[1]), n = +m[2], k = keyOf.get(f * 1e6 + n), tp = tipOf.get(f * 1e6 + n);
      const since = L[2], exp = L[3], last = L[5], gone = L[6], end = L[7];
      let e0 = 1e12, e1 = 1e12;
      if (gone) { if (end === 'expired' && exp >= last && exp <= gone) { e0 = exp; e1 = exp + 1; } else { e0 = last; e1 = gone; } }
      spans.push(since, e0, e1);
      if (k === undefined || !tp) return;
      if (!leaseOfKey.has(k)) leaseOfKey.set(k, []); leaseOfKey.get(k).push(li);
      const gi = pk.gap[k], g = gi >= 0 ? D.gaps[gi] : null;
      const pos = pk.kind[k] === 3 ? [pk.a[k * 3], pk.a[k * 3 + 1], pk.a[k * 3 + 2]] : [tp[0], tp[1], tp[2]];
      pt(pos, rel(since), e0 < 1e11 ? rel(e0) : 1e12, e1 < 1e11 ? rel(e1) : 1e12, (g ? LV_SIZE[g[3]] * (g[4] === 1 ? 0.7 : 1) : 2.6) + 1.3, 1, 0, k, L[1], 0.9);
    });

    // ------------------------------------------------------------ what rests on what
    // (a) the export's own depends_on, lemma to lemma: an ink filament from one to the other, arched outside the head
    let nDeps = 0, nFibre = 0;
    const so = [0, 0, 0];
    const bundle = () => { const j = nFibre++, ang = j * GA, rad = 0.004 + 0.022 * Math.sqrt((j % 997) / 997); return [Math.cos(ang) * rad, Math.sin(ang) * rad]; };
    // down a head's stalk from just under its centre to the crown, keeping one place in the bundle
    const descend = (f, off, path) => { for (let i = 13; i >= 1; i--) { const u = i / 14; stalkAt(f, u, so); const tp = 0.4 + 0.6 * u; path.push([so[0] + off[0] * tp, so[1], so[2] + off[1] * tp]); } };
    const footOf = (k6, out) => { const f = Math.floor(k6 / 1e6); dir(f, k6 % 1e6, v); at(f, v, R0, out); return f; };
    function chord(ka, kb, tone, alpha) {
      const A = tipOf.get(ka), B = tipOf.get(kb); if (!A || !B) return false;
      const fa = Math.floor(ka / 1e6), fb = Math.floor(kb / 1e6), t0 = Math.max(A[6], B[6]), key = keyOf.get(ka);
      // Every ribbon of a lemma's dependence carries, beside the lemma's key, the programme the dependence leads to
      // (-10 minus its index, in the slot a hair uses for its author). A lemma that rests on two programmes has two
      // sets of ribbons, told apart by this.
      const tag = tone === 0 ? -(10 + fb) : -1;
      if (fa === fb) {
        // within one head: from one to the other through the head, bowed toward its centre
        const c = HEAD[fa], m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
        const c1 = [A[0] + (c[0] - A[0]) * 0.22 + (m[0] - A[0]) * 0.3, A[1] + (c[1] - A[1]) * 0.22 + (m[1] - A[1]) * 0.3, A[2] + (c[2] - A[2]) * 0.22 + (m[2] - A[2]) * 0.3];
        const c2 = [B[0] + (c[0] - B[0]) * 0.22 + (m[0] - B[0]) * 0.3, B[1] + (c[1] - B[1]) * 0.22 + (m[1] - B[1]) * 0.3, B[2] + (c[2] - B[2]) * 0.22 + (m[2] - B[2]) * 0.3];
        curve(bez(A, c1, c2, B, 18), 0.42, 0.3, t0, alpha, tone, 0, key, tag);
        return true;
      }
      // between heads: the dependence runs in the body of the plant
      const off = bundle(), path = [];
      footOf(ka, a); const ca = [HEAD[fa][0] + off[0] * 0.6, HEAD[fa][1] - 0.03, HEAD[fa][2] + off[1] * 0.6];
      seg(a, ca, 0.3, 0.3, t0, 0, 0.08, alpha * 0.8, tone, 2.0, key, tag);
      path.push(ca);
      descend(fa, off, path);
      const up = []; descend(fb, off, up); up.reverse();
      for (const q2 of up) path.push(q2);
      const cb = [HEAD[fb][0] + off[0] * 0.6, HEAD[fb][1] - 0.03, HEAD[fb][2] + off[1] * 0.6]; path.push(cb);
      footOf(kb, b); seg(cb, b, 0.3, 0.3, t0, 0.92, 1, alpha * 0.8, tone, 2.0, key, tag);
      curve(path, 0.3, 0.3, t0, alpha * 0.8, tone, 0, key, tag);
      return true;
    }
    const restsOn = new Map(), usedBy = new Map();
    const drawnRests = new Map(), fibreOf = new Map();          // the dependences and the import fibres that were in fact drawn
    for (const e of D.deps) {
      const ka = e[0] * 1e6 + e[1], kb = e[2] * 1e6 + e[3];
      if (chord(ka, kb, 0, 0.3)) { nDeps++; if (!drawnRests.has(ka)) drawnRests.set(ka, []); drawnRests.get(ka).push([kb, Math.max(tipOf.get(ka)[6], tipOf.get(kb)[6])]); }   // drawn: both ends are on the plate; with the moment its ribbons are inked, as chord() stamps them
      if (!restsOn.has(ka)) restsOn.set(ka, []); restsOn.get(ka).push(kb);
      if (!usedBy.has(kb)) usedBy.set(kb, []); usedBy.get(kb).push(ka);
    }
    // a proof file that imports another proof file: the same, in the import fibre's tone
    let nOut = 0;
    for (const e of D.out_edges) { const p = D.proofs[e[0]], r = D.proofs[e[1]]; if (chord(p[1] * 1e6 + p[2], r[1] * 1e6 + r[2], 4, 0.4)) nOut++; }
    // a proof that imports a second module of the house: a fibre from the hair's foot, down the stalk,
    // out at the crown to that module. The stalk is made of them.
    D.proofs.forEach((p, pi) => {
      if (!p[8] || !p[8].length) return;
      const f = p[1], k6 = f * 1e6 + p[2], key = keyOf.get(k6); if (key === undefined) return;
      dir(f, p[2], v); at(f, v, R0, a);
      for (const mi of p[8]) {
        if (!placed[mi]) continue;
        const end = [npos[mi * 3], npos[mi * 3 + 1], npos[mi * 3 + 2]];
        const off = bundle(), hc = HEAD[f], c0 = [hc[0] + off[0] * 0.6, hc[1] - 0.03, hc[2] + off[1] * 0.6], path = [c0];
        if (!fibreOf.has(key)) fibreOf.set(key, mi);                // the module this proof's first drawn fibre runs to
        seg(a, c0, 0.28, 0.28, rel(p[5]), 0, 0.08, 0.24, 4, 2.0, key, -1);
        descend(f, off, path);
        const base = path[path.length - 1];
        const tail = bez(base, [base[0] * 0.5 + end[0] * 0.08, Math.max(0.02, base[1] * 0.25), base[2] * 0.5 + end[2] * 0.08], [end[0] * 0.55, end[1] + (end[1] < 0 ? 0.1 : 0.16), end[2] * 0.55], end, 9);
        for (let i = 1; i < tail.length; i++) path.push(tail[i]);
        curve(path, 0.28, 0.28, rel(p[5]), 0.24, 4, 0, key, -1);
      }
    });

    // ------------------------------------------------------------ done
    for (const L of labels) L.pos = L.p();
    // ---- the key: each note the build found, given a place on the plate. A letter stands off the head on a leader; the
    // members are the runs of pick keys the note's numbers cover (picks were made in number order, hairs and stubs in one
    // run and rings in another).
    const callouts = [];
    {
      // A note's members are the very marks it describes, listed by pick key. (Picks are not in one number order: a proof
      // file whose number the export's map does not list is appended after every family, so a span between two keys
      // would take in other families' marks.)
      const membersOf = test => { const out = []; for (let k = 0; k < pk.n; k++) if (test(k)) out.push(k); return out; };
      const atNumbers = (f, lo, hi) => membersOf(k => pk.fam[k] === f && pk.kind[k] !== 5 && pk.num[k] >= lo && pk.num[k] <= hi);
      const onHead = (f, num, radius, az) => { const y = -1 + 2 * (num + 0.5) / (famMax[f] + 1), r = Math.sqrt(Math.max(0, 1 - y * y)), s = SCALE[f], c = HEAD[f]; return [c[0] + Math.sin(az) * r * radius * s, c[1] + y * radius * s, c[2] + Math.cos(az) * r * radius * s]; };
      // A letter stands outward from its marks, but never over a pole: its latitude on the head is held within 0.7, so a
      // note about the newest lemmas (at the top) or the oldest (at the bottom) puts its letter beside the head, inside
      // the window at the whole-plate view, and its leader still runs to the marks.
      const labelAt = (f, num, az) => { const y0 = -1 + 2 * (num + 0.5) / (famMax[f] + 1), y = Math.max(-0.7, Math.min(0.7, y0)); return onHead(f, (y + 1) * (famMax[f] + 1) / 2 - 0.5, 1.5, az); };
      let side = 1;
      for (const nt of D.notes || []) {
        const f = nt.fam, c = { text: nt.text, name: nt.name || nt.kind, kind: nt.kind, fam: f };
        if (nt.kind === 'run' || nt.kind === 'frontier') {
          const mid = (nt.lo + nt.hi) / 2, az = side * 1.2; side = -side;
          c.anchor = onHead(f, mid, nt.kind === 'run' ? R0 + 0.5 : SHELL, az); c.label = labelAt(f, mid, Math.sign(az) * 1.42);
          c.em = { mode: nt.kind === 'run' ? 1 : 2, members: atNumbers(f, nt.lo, nt.hi) };
        } else if (nt.kind === 'rim') {
          const az = side * 0.75, mid = famMax[f] * 0.3; side = -side;
          c.anchor = onHead(f, mid, R0 + hairLen(nt.bytes) + 0.04, az); c.label = labelAt(f, mid, Math.sign(az) * 1.42);
          c.em = { mode: 3, members: membersOf(k => pk.fam[k] === f && pk.kind[k] === 0 && pk.file[k] >= 0 && D.proofs[pk.file[k]][4] > nt.bytes) };   // the proofs over that size, by their size
        } else if (nt.kind === 'shell') {
          let sum = 0, cnt = 0; D.lem[f].n.forEach((n, i) => { const s2 = D.lem[f].st[i]; if (s2 === 'j' || s2 === 'w') { sum += n; cnt++; } });
          const az = side * 0.5, mid = Math.min(famMax[f] * 0.985, cnt ? sum / cnt : famMax[f] * 0.9); side = -side;
          c.anchor = onHead(f, mid, SHELL, az); c.label = labelAt(f, mid, Math.sign(az) * 1.42);
          c.em = { mode: 4, members: membersOf(k => pk.fam[k] === f && pk.kind[k] === 3) };
        } else if (nt.kind === 'centre') {
          c.anchor = [HEAD[f][0], HEAD[f][1], HEAD[f][2] + R0 * SCALE[f]]; c.label = [HEAD[f][0] - 1.15 * SCALE[f], HEAD[f][1] - 1.12 * SCALE[f], HEAD[f][2] + 0.7 * SCALE[f]];
          c.em = { mode: 5, members: membersOf(k => pk.fam[k] === f && pk.kind[k] === 1) };
        } else if (nt.kind === 'stalk') {
          const m = [0, 0, 0]; stalkAt(f, 0.62, m); c.anchor = m; c.label = [m[0] + (m[0] < 0 ? -0.75 : 0.75), m[1] + 0.25, m[2] + 0.4];
          // this stalk's own: the lemmas of other programmes that rest on this programme's, whose fibres are the ones the sentence counts
          { const set = new Set(); for (const e of D.deps) if (e[2] === f && e[0] !== f) { const k = keyOf.get(e[0] * 1e6 + e[1]); if (k !== undefined && tipOf.has(e[2] * 1e6 + e[3])) set.add(k); } c.em = { mode: 7, members: [...set], tag: -(10 + f) }; }
        } else if (nt.kind === 'rosette') {
          let best = null; for (const a2 in areaTip) if (!best || areaTip[a2].rho > best.rho) best = areaTip[a2];
          if (!best) continue;
          c.anchor = [best.p[0] * 0.6, best.p[1] * 0.6 + 0.05, best.p[2] * 0.6]; c.label = [c.anchor[0] * 1.05, c.anchor[1] + 0.95, c.anchor[2] + 0.5];
          c.em = { mode: 6, members: membersOf(k => pk.kind[k] === 5) };
        } else continue;
        c.letter = String.fromCharCode(65 + callouts.length);
        callouts.push(c);
      }
      // Two letters on the same side of a head must not stand on one another: the later one steps along the head's
      // meridian, in the scene, until it is clear. Its leader follows.
      for (let i = 0; i < callouts.length; i++) for (let pass = 0; pass < 6; pass++) {
        const a = callouts[i]; let hit = false;
        for (let j = 0; j < i; j++) { const b = callouts[j], s = SCALE[a.fam === undefined ? 0 : a.fam] || 1;
          if (Math.hypot(a.label[0] - b.label[0], a.label[1] - b.label[1], a.label[2] - b.label[2]) < 0.30 * s) { hit = true; const dy = (a.label[1] >= b.label[1] ? 1 : -1) * 0.2 * s, back = a.label[0] > (HEAD[a.fam] || [0])[0] ? 0.16 * s : -0.16 * s; a.label = [a.label[0] + back, a.label[1] + dy, a.label[2]]; } }
        if (!hit) break;
      }
    }
    // What a pointed-at thing is, in terms that outlive this build: a house file by its module name, a reduction or
    // variant by its file name, a lemma by programme and number. Indices are positions in one generation of data only.
    const identify = k => {
      if (!(k >= 0) || k >= pk.n) return null;
      const kd = pk.kind[k];
      if (kd === 5) return { t: 'house', name: inner[pk.inner[k]].n };
      if (kd === 4) return { t: 'file', name: D.proofs[pk.file[k]][12] };
      return { t: 'lemma', fam: FAM[pk.fam[k]], num: pk.num[k] };
    };
    const houseByName = new Map(); inner.forEach((m, i) => houseByName.set(m.n, i));
    const resolve = id => {
      if (!id) return -1;
      let k;
      if (id.t === 'house') { const i = houseByName.get(id.name); k = i === undefined ? undefined : nodeKey[i]; }
      else if (id.t === 'file') k = fileKey.get(id.name);
      else { const f = FAM.indexOf(id.fam); k = f < 0 ? undefined : keyOf.get(f * 1e6 + id.num); }
      return k === undefined || k < 0 ? -1 : k;
    };
    const out = {
      D, T0, Tend, FAM, famMax, HEAD, SCALE, R0, SHELL, LMED,
      seg: new Float32Array(segs), nSeg: segs.length / SEG, SEG,
      pts: new Float32Array(pts), nPts: pts.length / PT, PT,
      pk: { n: pk.n, a: new Float32Array(pk.a), b: new Float32Array(pk.b), t0: new Float32Array(pk.t0), kind: new Uint8Array(pk.kind), fam: new Int16Array(pk.fam), num: new Int32Array(pk.num), file: new Int32Array(pk.file), inner: new Int32Array(pk.inner), gap: new Int32Array(pk.gap), who: new Int32Array(pk.who), st: pk.st },
      keyOf, tipOf, leaseOfKey, identify, resolve, callouts, restsOn, usedBy, drawnRests, fibreOf, extras, labels, spans: new Float64Array(spans), nodeKey, idOf,
      hairT: Float64Array.from(hairT).sort(), paleT: Float64Array.from(paleT),
      counts: { hairs: nHair, bristles: nBristle, stubs: nStub, rings: nRing, deps: nDeps, outEdges: nOut, fibres: nFibre, veins, house: N, sizeUnknown: nUnknownSize, unmeasured: nLive, measuredHere: nMeasuredHere }, liveNew, liveMeasured,
    };
    return out;
  };
})();
