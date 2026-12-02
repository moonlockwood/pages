// Plate I — shaders. Ink is laid by multiplication onto paper, so the order of drawing does not matter and
// ink over ink darkens as a wash does. Every edge is anti-aliased analytically: a ribbon knows its own width in
// pixels and its own blur, and its coverage is computed, not sampled.
(function () {
  'use strict';
  const P = (window.PLATE = window.PLATE || {});

  // Shared: how many pixels one unit of the plate covers at a given depth, the glass's magnification relative to
  // the whole-plate view, and the circle of confusion of a lens focused at uFocus.
  const COMMON = `
    uniform float uT, uGrow, uPx, uPpu1, uPpuRef, uFocus, uDof, uHiKey, uSelKey, uHiWho;
    // A callout's members are a table with one entry for each mark's key (tMem, 512 wide), set when a letter is pointed
    // at. uEmM = (the kind of mark the callout is about, how far the emphasis is on, for a stalk the tag of its programme).
    uniform sampler2D tMem; uniform float uMemH; uniform vec3 uEmM;
    bool inRun(float k) { if (k < -0.5) return false; return texture2D(tMem, (vec2(mod(k, 512.0), floor(k / 512.0)) + 0.5) / vec2(512.0, uMemH)).r > 0.5; }
    float emph(float member) { return mix(1.0, member > 0.5 ? 1.6 : 0.22, uEmM.y); }
    uniform vec2 uRes;
    float ppuAt(float vz) { return uPpu1 / max(vz, 1e-4); }
    float cocAt(float vz) { return min(uDof * abs(vz - uFocus) / max(uFocus, 1e-4) * ppuAt(vz), 16.0 * uPx); }
    float aerial(float vz) { return mix(1.0, 0.30, clamp((vz - uFocus) / 3.4 * 0.5 + 0.5, 0.0, 1.0)); }
  `;
  const INK = `
    vec3 inkOf(float tone) {
      if (tone < 0.5) return vec3(0.085, 0.070, 0.062);      // swarm ink
      if (tone < 1.5) return vec3(0.200, 0.150, 0.110);      // reductions
      if (tone < 2.5) return vec3(0.300, 0.200, 0.115);      // the house library, sepia
      if (tone < 3.5) return vec3(0.085, 0.070, 0.062);      // a hair
      if (tone < 4.5) return vec3(0.360, 0.265, 0.170);      // an import fibre
      if (tone < 5.5) return vec3(0.230, 0.225, 0.235);      // refuted
      return vec3(0.560, 0.505, 0.430);                      // checked since the last full build, not yet measured
    }
    const vec3 VERMILION = vec3(0.78, 0.20, 0.08);
    const vec3 UMBER = vec3(0.50, 0.21, 0.07);
  `;

  P.shaders = {
    ribbon: {
      vertex: COMMON + `
        attribute vec3 iA, iB; attribute vec2 iW; attribute vec3 iT; attribute vec3 iC; attribute vec2 iK;
        varying float vD, vHalf, vSoft, vA, vU, vTone, vSeed, vHi;
        void main() {
          float g = clamp((uT - iT.x) / uGrow, 0.0, 1.0);
          g = 1.0 - (1.0 - g) * (1.0 - g);
          float f = clamp((g - iT.y) / max(1e-4, iT.z - iT.y), 0.0, 1.0);
          float u = position.x * f;
          vec4 va = modelViewMatrix * vec4(iA, 1.0), vb = modelViewMatrix * vec4(iB, 1.0);
          vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;
          // keep both ends in front of the eye so the direction on screen is always defined
          float wa = max(ca.w, 1e-3), wb = max(cb.w, 1e-3);
          vec2 sa = ca.xy / wa * uRes * 0.5, sb = cb.xy / wb * uRes * 0.5;
          vec2 dir = sb - sa; float L = length(dir); dir = L > 1e-4 ? dir / L : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          vec4 c = mix(ca, cb, u);
          float vz = -mix(va.z, vb.z, u);
          float zr = ppuAt(vz) / uPpuRef;
          float hi = (iK.x == uHiKey || iK.x == uSelKey) ? 1.0 : 0.0;
          float mine = (uHiWho >= 0.0 && iK.y == uHiWho) ? 1.0 : 0.0;
          float w = mix(iW.x, iW.y, u) * uPx * pow(max(zr, 0.05), 0.5) * (1.0 + 0.9 * hi);
          float a = iC.x;
          if (iC.z > 0.0) a *= max(hi, smoothstep(iC.z * 0.55, iC.z, zr));     // seen only under the glass
          if (iC.y > 2.5 && iC.y < 3.5) a *= mix(0.12, 1.0, u * u);              // a hair is faint at its foot
          a *= aerial(vz);
          a = mix(a, max(a * 2.6, 0.85) * step(1e-5, f), hi);      // pointed at: stronger, and still only once it is drawn
          a = mix(a, min(1.0, a * 2.4 + 0.12), mine * (1.0 - hi));
          if (uEmM.y > 0.0 && iK.x > -99.5) {                     // keys of -100 and below are the key's own leaders
            float mode = uEmM.x, tone = iC.y, m = 0.0;
            if (mode == 1.0) m = inRun(iK.x) ? 1.0 : 0.0;
            else if (mode == 3.0) m = (tone > 2.5 && tone < 3.5 && inRun(iK.x)) ? 1.0 : 0.0;
            else if (mode == 5.0) m = (tone > 4.5 && tone < 5.5 && inRun(iK.x)) ? 1.0 : 0.0;
            else if (mode == 6.0) m = inRun(iK.x) ? 1.0 : 0.0;
            // a stalk: the fibres and chords of the lemmas that rest on it (thin ribbons, not their hairs or bristles)
            else if (mode == 7.0) m = (inRun(iK.x) && tone < 0.5 && iK.y == uEmM.z) ? 1.0 : 0.0;      // only the dependences that lead to this stalk's programme
            a = min(1.0, a * emph(m));
          }
          if (w < 1.1) { a *= w / 1.1; w = 1.1; }
          float coc = cocAt(vz);
          float wb2 = w + coc; a *= w / wb2;                                       // out of focus: wider and paler, the same ink
          float halfw = wb2 * 0.5, soft = 0.6 + coc * 0.5;
          c.xy += nrm * position.y * (halfw + soft) / (uRes * 0.5) * c.w;
          gl_Position = (f > 0.0 && a > 0.002) ? c : vec4(2.0, 2.0, 2.0, 1.0);
          vD = position.y * (halfw + soft); vHalf = halfw; vSoft = soft;
          vA = a; vU = u; vTone = iC.y; vSeed = iT.x + iA.x * 13.0; vHi = hi + 2.0 * mine * (1.0 - hi);
        }`,
      fragment: `
        precision highp float;
        varying float vD, vHalf, vSoft, vA, vU, vTone, vSeed, vHi;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        ` + INK + `
        void main() {
          float edge = 1.0 - smoothstep(vHalf - vSoft, vHalf + vSoft, abs(vD));
          // a nib's uneven ink along the stroke
          float nib = 0.84 + 0.16 * sin(vU * 9.0 + h(vSeed) * 40.0) * sin(vU * 3.3 + h(vSeed + 1.0) * 17.0);
          float a = vA * edge * nib;
          if (a < 0.003) discard;
          vec3 ink = inkOf(vTone);
          if (vHi > 1.5) ink = UMBER; else if (vHi > 0.5) ink = VERMILION * 0.72;
          gl_FragColor = vec4(mix(vec3(1.0), ink, a), 1.0);
        }`,
    },
    point: {
      vertex: COMMON + `
        attribute vec3 aT; attribute vec3 aS; attribute vec3 aK;
        varying float vA, vType, vR, vSoft, vHi;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float vz = -mv.z, zr = ppuAt(vz) / uPpuRef;
          float on = aS.y == 3.0 ? clamp(((uT - aT.x) / uGrow - 0.7) / 0.3, 0.0, 1.0) : clamp((uT - aT.x) / (uGrow * 0.6), 0.0, 1.0);
          float off = 1.0 - clamp((uT - aT.y) / max(1.0, aT.z - aT.y), 0.0, 1.0);
          float hi = (aK.x == uHiKey || aK.x == uSelKey) ? 1.0 : 0.0;
          float mine = (uHiWho >= 0.0 && aK.y == uHiWho) ? 1.0 : 0.0;
          float a = aK.z * on * off * aerial(vz);
          if (aS.z > 0.0) a *= max(hi, smoothstep(aS.z * 0.55, aS.z, zr));
          float size = aS.x * uPx * pow(max(zr, 0.05), 0.5) * (aS.y == 1.0 ? mix(1.8, 1.0, on) : 1.0) * (1.0 + 0.5 * hi);
          a = mix(a, max(a * 2.0, 0.9) * on * off, hi);          // pointed at: stronger, and still only while it exists
          if (uEmM.y > 0.0) {
            float mode = uEmM.x, ty = aS.y, m = 0.0;
            if (mode == 1.0) m = inRun(aK.x) ? 1.0 : 0.0;
            else if (mode == 2.0) m = (ty == 1.0 && inRun(aK.x)) ? 1.0 : 0.0;
            else if (mode == 4.0) m = ((ty == 0.0 || ty == 2.0 || ty == 6.0 || ty == 7.0) && inRun(aK.x)) ? 1.0 : 0.0;
            else if (mode == 3.0) m = (ty == 3.0 && inRun(aK.x)) ? 1.0 : 0.0;
            else if (mode == 6.0) m = (ty == 5.0 && inRun(aK.x)) ? 1.0 : 0.0;
            a = min(1.0, a * emph(m));
          }
          float coc = cocAt(vz);
          float sb = size + coc; a *= (size / sb) * (aS.y == 0.0 || aS.y == 2.0 || aS.y == 7.0 ? 1.0 : size / sb);
          vA = a; vType = aS.y; vR = sb * 0.5; vSoft = 0.6 + coc * 0.5; vHi = hi + 2.0 * mine * (1.0 - hi);
          gl_PointSize = sb + 2.0 * vSoft + 2.0;
          gl_Position = a > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragment: `
        precision highp float;
        uniform float uPx;
        varying float vA, vType, vR, vSoft, vHi;
        ` + INK + `
        float disc(float r, float R, float s) { return 1.0 - smoothstep(R - s, R + s, r); }
        float circ(float r, float R, float lw, float s) { return 1.0 - smoothstep(lw * 0.5 - s * 0.5, lw * 0.5 + s, abs(r - R)); }
        void main() {
          float r = length(gl_PointCoord - 0.5) * (2.0 * vR + 2.0 * vSoft + 2.0);
          // the kind arrives as an interpolated number: round it before asking which kind it is, or at some sizes a
          // disc is taken for a ring
          float ty = floor(vType + 0.5);
          float lw = max(0.9, 0.16 * vR + 0.45 * uPx), a; vec3 ink = vec3(0.16, 0.19, 0.24);
          if (ty == 1.0) { a = disc(r, vR, vSoft); ink = VERMILION; }
          else if (ty == 3.0) { a = disc(r, vR, vSoft); ink = vec3(0.085, 0.07, 0.062); }
          else if (ty == 4.0) { a = circ(r, vR - lw, lw, vSoft) * 0.8; ink = vec3(0.30, 0.29, 0.30); }
          else if (ty == 5.0) { a = disc(r, vR, vSoft); ink = vec3(0.30, 0.20, 0.115); }
          else if (ty == 6.0) { a = max(circ(r, vR - lw, lw, vSoft), disc(r, vR * 0.32, vSoft)); ink = vec3(0.30, 0.20, 0.115); }
          else {
            a = circ(r, vR - lw, lw, vSoft);
            if (ty == 2.0) a = max(a, circ(r, (vR - lw) * 0.5, lw, vSoft));
          }
          if (vHi > 1.5) ink = UMBER; else if (vHi > 0.5 && ty != 1.0) ink = VERMILION * 0.72;
          a *= vA; if (a < 0.003) discard;
          gl_FragColor = vec4(mix(vec3(1.0), ink, a), 1.0);
        }`,
    },
    // A key letter: a glyph from the plate's own italic, standing at a point in the scene. It is ink like the rest: laid by
    // multiplication, larger by the square root of magnification, paler with distance, and wider and softer out of focus.
    glyph: {
      vertex: COMMON + `
        attribute vec3 iP; attribute vec4 iG;           // iG: glyph cell, size, opacity, pointed-at
        varying vec2 vUv; varying float vA, vBias, vOn;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iP, 1.0);
          float vz = -mv.z, zr = ppuAt(vz) / uPpuRef;
          float size = iG.y * uPx * pow(max(zr, 0.05), 0.5), coc = cocAt(vz) * 0.6;
          vec4 c = projectionMatrix * mv;
          c.xy += position.xy * (size + coc) * 0.5 / (uRes * 0.5) * c.w;
          float col = mod(iG.x, 8.0), row = floor(iG.x / 8.0);
          vUv = vec2((col + position.x * 0.5 + 0.5) / 8.0, 1.0 - (row + 0.5 - position.y * 0.5) / 8.0);
          vA = iG.z * mix(1.0, aerial(vz), 0.35) * size / (size + coc); vBias = log2(1.0 + coc * 0.3); vOn = iG.w;
          gl_Position = iG.z > 0.002 ? c : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragment: `
        precision highp float;
        uniform sampler2D tGlyph;
        varying vec2 vUv; varying float vA, vBias, vOn;
        void main() {
          float a = texture2D(tGlyph, vUv, vBias).a * vA * 0.94;
          if (a < 0.004) discard;
          vec3 ink = mix(vec3(0.105, 0.085, 0.070), vec3(0.62, 0.15, 0.06), vOn);
          gl_FragColor = vec4(mix(vec3(1.0), ink, a), 1.0);
        }`,
    },
    paper: {
      vertex: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragment: `
        precision highp float; varying vec2 vUv; uniform vec2 uRes;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
        void main() {
          vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0);
          vec3 c = vec3(0.936, 0.902, 0.826);
          c *= 0.965 + 0.07 * fbm(p * 2.2);                          // slow mottling
          c *= 0.985 + 0.03 * fbm(p * vec2(60.0, 260.0));             // laid fibres
          c *= 0.992 + 0.016 * fbm(p * vec2(420.0, 90.0) + 3.0);      // chain lines across them
          c -= 0.012 * (n(p * 900.0) - 0.5);                          // tooth
          float fox = smoothstep(0.78, 0.9, fbm(p * 5.0 + 20.0)) * 0.035; c -= fox * vec3(0.3, 0.6, 1.0);
          vec2 q = vUv - 0.5; float vg = dot(q, q);
          c *= 1.0 - 0.34 * vg; c = mix(c, c * vec3(1.0, 0.975, 0.93), smoothstep(0.1, 0.5, vg));
          gl_FragColor = vec4(c, 1.0);
        }`,
    },
  };
})();
