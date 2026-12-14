// main.js: the solar system in one frame, from above the Earth out past Voyager 1.
//
// Positions are kept in float64 here, in Horizons' frame (km). Every frame the
// camera's own position is taken from each of them before they reach the GPU,
// so the GPU only ever sees offsets from the camera: nothing jitters at
// Voyager's distance. The depth buffer is logarithmic. Everything that is
// type or a line is drawn on the overlay in screen space, 1 px at every zoom.

import * as THREE from 'three';
import * as sky from './sky.js';
import { createCamera, easeBoth, bezier } from '../house/camera.js';
import { caption as makeCaption, rollover as makeRollover, drawer as makeDrawer, palette, PALETTES, age, utc, vu, esc } from '../house/surfaces.js';

// The job's files: the data branch, which raw.githubusercontent.com serves to any origin.
const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/solar-system/';
const STARS = '../vendor/yale-bsc5/stars-mag5.json';
const OB = '../vendor/openbridge-webcomponents@1.0.1/';

// Mean radii, km (IAU WG on cartographic coordinates, 2015); the Earth is drawn as the WGS84 ellipsoid.
const RADII = { 10: 695700, 199: 2439.4, 299: 6051.8, 399: 6371.0, 301: 1737.4, 499: 3389.5, 599: 69911, 699: 58232, 799: 25362, 899: 24622 };
// North poles, right ascension and declination of J2000, degrees (IAU WG 2015, the constant terms).
const POLES = { 10: [286.13, 63.87], 199: [281.01, 61.42], 299: [272.76, 67.16], 301: [269.99, 66.54], 499: [317.68, 52.89], 599: [268.06, 64.5], 699: [40.59, 83.54], 799: [257.31, -15.18], 899: [299.36, 43.46] };
const SATURN_RINGS = [74658, 136780]; // km: the C ring's inner edge to the A ring's outer edge
const PLANETS = ['10', '199', '299', '399', '499', '599', '699', '799', '899'];
const FOV = 40;
const MAX_DISTANCE = 4e11; // km, about 2,700 AU
const CADENCE = { dsn: 480, positions: 3480, sites: 86400 }; // sources.json; stale after twice this
const HELIOPAUSE = { // the day each Voyager's plasma and cosmic-ray instruments saw it leave the heliosphere
  '-31': { date: Date.UTC(2012, 7, 25) / 1000, words: '25 August 2012' },
  '-32': { date: Date.UTC(2018, 10, 5) / 1000, words: '5 November 2018' },
};
const LAST_FLYBY = { '-31': [Date.UTC(1980, 10, 12) / 1000, 'Saturn, 12 November 1980'], '-32': [Date.UTC(1989, 7, 25) / 1000, 'Neptune, 25 August 1989'] };
const RINGS = [[1, '1 light-second'], [60, '1 light-minute'], [600, '10 light-minutes'], [3600, '1 light-hour'], [36000, '10 light-hours'], [86400, '1 light-day']];
const TOUR = ['399', '301', '-92', '499', '599', '-31', '399'];

const $ = (id) => document.getElementById(id);
const state = { data: {}, failed: {}, sel: null, centre: '399', bodies: new Map(), links: [], marks: [], hover: null, focus: -1, labels: new Map(), rings: new Map(), safe: { x: 0, y: 0 } };
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wall = (() => { const q = new URLSearchParams(location.search).get('wall'); return q === '1' ? true : q === '0' ? false : null; })();
const isWall = () => (wall ?? innerWidth >= 2560);
const isPhone = () => innerWidth < 600;

// ------------------------------------------------------------------ data
async function load(name) {
  try {
    const response = await fetch(new URL(`${name}.json`, DATA_URL), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data[name] = await response.json();
    delete state.failed[name];
  } catch (error) {
    state.failed[name] = error.message;
  }
}
const loadAll = () => Promise.all(['sites', 'dsn', 'positions'].map(load));
const cleanName = (name, id) => (name || id).replace(/\s*\([^)]*\)/g, '').replace(/^MPO-/, '').trim();
const siteMap = () => Object.fromEntries((state.data.sites?.sites || []).map((s) => [s.name, s]));
const craftName = (code) => state.data.sites?.spacecraft?.[code.toLowerCase()] || code;
const statesOf = (id) => state.data.positions?.bodies?.[id]?.states;

/** Every body we can place at time t, by id. */
function placeBodies(t) {
  const bodies = new Map();
  const positions = state.data.positions?.bodies || {};
  const earth = positions['399'] ? sky.positionAt(positions['399'].states, t) : null;
  if (earth) bodies.set('10', { id: '10', name: 'Sun', pos: [0, 0, 0], radius: RADII[10], kind: 'sun', by: 'the frame’s centre' });
  for (const [id, body] of Object.entries(positions)) {
    const pos = sky.positionAt(body.states, t);
    if (!pos) continue;
    const kind = PLANETS.includes(id) ? 'planet' : id === '301' ? 'moon' : 'craft';
    bodies.set(id, { id, name: cleanName(body.name, id), pos, radius: RADII[id] || 0, kind, by: 'JPL Horizons' });
  }
  // a craft Horizons has no table for, on an active link: placed by its dish's pointing and the DSN's range
  const dsn = state.data.dsn, sites = siteMap();
  if (dsn && earth) {
    const M = sky.earthMatrix(dsn.time / 1000);
    for (const dish of dsn.dishes) {
      const site = sites[dish.station];
      for (const target of dish.targets) {
        const id = String(target.id);
        if (bodies.get(id) || !site || !(target.downRange > 0) || dish.el >= 90) continue;
        if (!dish.signals.some((s) => s.active && s.id === target.id)) continue;
        const fixed = sky.add(sky.geodetic(site.lat, site.lon), sky.scale(sky.pointing(site.lat, site.lon, dish.az, dish.el), target.downRange));
        bodies.set(id, { id, name: craftName(target.name), pos: sky.add(earth, sky.apply(M, fixed)), radius: 0, kind: 'craft', by: 'its dish’s pointing and the DSN’s range, approximate' });
      }
    }
  }
  return bodies;
}

function sitePositions(t, earth) {
  const M = sky.earthMatrix(t);
  return Object.values(siteMap()).map((s) => ({ ...s, pos: sky.add(earth, sky.apply(M, sky.geodetic(s.lat, s.lon))) }));
}

/** The active links. A link ends where the craft was when the signal arriving now left it, where the table reaches that far back. */
function makeLinks(t, earth) {
  const dsn = state.data.dsn;
  if (!dsn || !earth) return [];
  const sites = Object.fromEntries(sitePositions(t, earth).map((s) => [s.name, s]));
  const then = dsn.time / 1000, thenEarth = sky.positionAt(statesOf('399'), then), Mthen = sky.earthMatrix(then);
  const links = [];
  for (const dish of dsn.dishes) {
    const site = sites[dish.station];
    if (!site) continue;
    for (const target of dish.targets) {
      const signals = dish.signals.filter((s) => s.active && s.id === target.id);
      if (!signals.length) continue;
      const id = String(target.id), craft = state.bodies.get(id);
      const link = { key: `${dish.name}:${id}`, dish: dish.name, site, target, signals, craft, id, name: craft?.name || craftName(target.name) };
      if (craft) {
        const lt = sky.length(sky.sub(craft.pos, site.pos)) / sky.C;
        const earlier = sky.positionAt(statesOf(id), t - lt);
        link.end = earlier || craft.pos;
        link.retarded = Boolean(earlier);
        link.oneWay = sky.length(sky.sub(link.end, site.pos)) / sky.C;
        const craftThen = sky.positionAt(statesOf(id), then);
        if (craftThen && thenEarth && dish.el < 90) {
          const siteThen = sky.add(thenEarth, sky.apply(Mthen, sky.geodetic(site.lat, site.lon)));
          const want = sky.sub(craftThen, siteThen);
          const dir = sky.apply(Mthen, sky.pointing(site.lat, site.lon, dish.az, dish.el));
          link.pointingError = Math.acos(Math.min(1, (dir[0] * want[0] + dir[1] * want[1] + dir[2] * want[2]) / sky.length(want))) * 180 / Math.PI;
        }
      } else if (target.rtlt > 0) link.oneWay = target.rtlt / 2;
      links.push(link);
    }
  }
  return links;
}

// ------------------------------------------------------------------ freshness (§4.5)
function freshness(now) {
  const f = {};
  const dsn = state.data.dsn, pos = state.data.positions, sites = state.data.sites;
  const one = (file, t, name) => (!file ? { st: 'absent', words: state.failed[name] ? 'not loaded' : 'not heard yet' }
    : { st: now - t > 2 * CADENCE[name] || file.ok === false ? 'stale' : 'fresh', age: now - t, words: `last heard ${age(now - t)}` });
  f.dsn = one(dsn, dsn && dsn.time / 1000, 'dsn');
  f.positions = one(pos, pos && Date.parse(pos.fetchedAt) / 1000, 'positions');
  f.sites = one(sites, sites && Date.parse(sites.fetchedAt) / 1000, 'sites');
  return f;
}

// ------------------------------------------------------------------ colours, from the OpenBridge tokens through the house roles
const probe = document.createElement('canvas').getContext('2d');
function token(name) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
  probe.fillStyle = '#000';
  probe.fillStyle = value;
  const css = String(probe.fillStyle);
  const m = css.match(/[\d.]+/g);
  const color = css.startsWith('#') ? new THREE.Color(css) : new THREE.Color().setRGB(+m[0] / 255, +m[1] / 255, +m[2] / 255, THREE.SRGBColorSpace);
  return { css, color };
}
let C = {};
function readTokens() {
  for (const n of ['ink', 'dim', 'faint', 'off', 'live', 'backdrop', 'section', 'caution']) C[n] = token(`--h-${n}`);
  C.global = token('--container-global-color');
}

// ------------------------------------------------------------------ the stage
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
stage.appendChild(renderer.domElement);
const overlay = document.createElement('canvas');
overlay.className = 'overlay';
stage.appendChild(overlay);
const ctx = overlay.getContext('2d');
const rollover = makeRollover($('stageWrap'));
const caption = makeCaption($('stageWrap'));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1e13);
camera.up.set(0, 0, 1);

// A lit body, a sphere at any phase (§4.3.2). The night side is near-dark: the backdrop and one step, so the disc
// is never a hole, and the limb, a hairline in the faint colour, carries its shape (with the Earth's coastlines).
// The day side is the body colour, darkening towards the limb, and falls to the night side through a soft
// terminator. The light is one smooth function of the Sun's angle, with no crease where two curves meet: a crease
// is seen as a seam (a Mach band). Colours mix in sRGB, as the eye reads lightness, not in linear light.
const bodyVertex = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vW; varying vec2 vUv;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;
// Saturn's rings by radius, km: how much light each band stops (C ring thin, B ring nearly opaque, the Cassini
// division almost empty, the A ring between), a plain reading of the rings' optical depth, not a measured profile.
const ringGlsl = `
float ringOpacity(float r) {
  if (r < 74658.0 || r > 136780.0) return 0.0;
  if (r < 92000.0) return 0.15;
  if (r < 117580.0) return 0.9;
  if (r < 122170.0) return 0.08;
  return 0.6;
}
vec3 toSrgb(vec3 c) { return pow(c, vec3(1.0 / 2.2)); }
vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }`;
const bodyFragment = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uDay; uniform vec3 uNight; uniform vec3 uLimb; uniform vec3 uSun; uniform float uSelf;
uniform float uRing; uniform vec3 uRingN; uniform vec3 uCentre;
uniform float uMap; uniform float uFine; uniform sampler2D uDayMap; uniform sampler2D uDayFine; uniform sampler2D uLightMap; uniform sampler2D uLightFine;
uniform vec3 uDeep;
varying vec3 vN; varying vec3 vW; varying vec2 vUv;
${ringGlsl}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN); vec3 v = normalize(-vW);
  float mu = clamp(dot(n, v), 0.0, 1.0);
  vec3 c;
  if (uSelf > 0.5) c = toSrgb(uDay) * (0.72 + 0.28 * mu); // the Sun: its own light, a darkened limb
  else {
    float d = dot(n, normalize(uSun - vW));
    float lit = smoothstep(-0.12, 0.55, d);           // the terminator, soft, and the light grazing towards it
    if (uRing > 0.5) {                                 // Saturn: the rings' shadow, where the way to the Sun crosses them
      vec3 s = normalize(uSun - vW); float den = dot(s, uRingN);
      float t = abs(den) > 1e-5 ? dot(uCentre - vW, uRingN) / den : -1.0;
      if (t > 0.0) lit *= 1.0 - 0.85 * ringOpacity(length(vW + s * t - uCentre));
    }
    float limb = 0.62 + 0.38 * sqrt(mu);               // limb darkening on the day side
    vec3 day = toSrgb(uDay);
    float lights = 0.0;
    if (uMap > 0.0) {                                  // the Earth: its picture's lightness, toned into the palette
      float v = mix(texture2D(uDayMap, vUv).r, texture2D(uDayFine, vUv).r, uFine);
      day = mix(day, mix(toSrgb(uDeep), day, v), uMap);
      lights = uMap * mix(texture2D(uLightMap, vUv).r, texture2D(uLightFine, vUv).r, uFine) * (1.0 - smoothstep(-0.2, 0.06, d));
    }
    c = mix(toSrgb(uNight), day, lit * limb);
    c = mix(c, toSrgb(uDay), 0.5 * lights);            // the city lights, faint, on the night side only
    float px = fwidth(mu);                             // the limb: a hairline about 1.5 px wide, at any size
    float rim = 1.0 - smoothstep(px, 2.5 * px, mu);
    c = mix(c, toSrgb(uLimb), rim);
  }
  gl_FragColor = vec4(toLinear(c), 1.0);
  #include <colorspace_fragment>
}`;
const bodyMaterial = (self) => new THREE.ShaderMaterial({
  vertexShader: bodyVertex, fragmentShader: bodyFragment,
  uniforms: { uDay: { value: new THREE.Color() }, uNight: { value: new THREE.Color() }, uLimb: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSelf: { value: self ? 1 : 0 },
    uRing: { value: 0 }, uRingN: { value: new THREE.Vector3(0, 0, 1) }, uCentre: { value: new THREE.Vector3() },
    uMap: { value: 0 }, uFine: { value: 0 }, uDayMap: { value: blank }, uDayFine: { value: blank }, uLightMap: { value: blank }, uLightFine: { value: blank }, uDeep: { value: new THREE.Color() } },
});
/** A map not here yet: one black texel. */
const blank = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();
/** The night side: the backdrop and one step towards the ink, a tenth of the way in sRGB. */
const nightColour = () => new THREE.Color().setRGB(...[0, 1, 2].map((i) => {
  const b = C.backdrop.color.clone().convertLinearToSRGB().toArray()[i], k = C.ink.color.clone().convertLinearToSRGB().toArray()[i];
  return b + (k - b) * 0.12;
}), THREE.SRGBColorSpace);
/** On a light palette the page is paper: the lit side is the lightest container colour and the night side is the shade. */
const lightPalette = () => C.backdrop.color.getHSL({}).l > 0.5;
/** Two colours mixed in sRGB, as the eye reads lightness. */
const mixSrgb = (a, b, k) => new THREE.Color().setRGB(...[0, 1, 2].map((i) => {
  const x = a.clone().convertLinearToSRGB().toArray()[i], y = b.clone().convertLinearToSRGB().toArray()[i];
  return x + (y - x) * k;
}), THREE.SRGBColorSpace);
/**
 * The darkest tone of the Earth's picture, like sepia: at night the lit side runs from a low amber (the oceans) up to
 * the ink (snow and ice), by the picture's lightness; on paper, from a grey wash up to the paper itself.
 */
const deepColour = () => (lightPalette() ? mixSrgb(C.global.color, C.dim.color, 0.16) : mixSrgb(nightColour(), C.ink.color, 0.5));
const meshes = new Map();
const sphere = new THREE.SphereGeometry(1, 96, 48).rotateX(Math.PI / 2);
const earth = new THREE.Group();
earth.matrixAutoUpdate = false;
const earthBall = new THREE.Mesh(sphere, bodyMaterial(false));
earthBall.scale.set(sky.EARTH_RADII[0], sky.EARTH_RADII[0], sky.EARTH_RADII[1]);
earth.add(earthBall);
scene.add(earth);
// Saturn's rings by the bodies' lightness rule: the face towards the Sun lit, by how high the Sun stands over the
// ring plane; the face away dim, lit only by light coming through, most where a band is half open; the planet's
// shadow across them. Each band as open as it lets light through.
const ringMaterial = new THREE.ShaderMaterial({
  vertexShader: bodyVertex.replace('vN = normalize(mat3(modelMatrix) * normal);', 'vN = vec3(0.0);'),
  fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uDay; uniform vec3 uNight; uniform vec3 uSun; uniform vec3 uCentre; uniform vec3 uN; uniform float uR;
varying vec3 vN; varying vec3 vW;
${ringGlsl}
void main() {
  #include <logdepthbuf_fragment>
  float op = ringOpacity(length(vW - uCentre));
  if (op <= 0.0) discard;
  vec3 s = normalize(uSun - vW);
  float sunSide = dot(uN, s), camSide = dot(uN, -vW);
  float k = sunSide * camSide > 0.0 ? 0.3 + 0.5 * sqrt(abs(sunSide)) : 0.1 + 0.8 * op * (1.0 - op);
  vec3 v = uCentre - vW; float t = dot(v, s);
  if (t > 0.0 && dot(v, v) - t * t < uR * uR) k *= 0.1;   // in Saturn's shadow
  gl_FragColor = vec4(toLinear(mix(toSrgb(uNight), toSrgb(uDay), k)), op);
  #include <colorspace_fragment>
}`,
  uniforms: { uDay: { value: new THREE.Color() }, uNight: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uCentre: { value: new THREE.Vector3() }, uN: { value: new THREE.Vector3(...sky.radec(...POLES[699])) }, uR: { value: RADII[699] } },
  transparent: true, side: THREE.DoubleSide, depthWrite: false,
});
const saturnRings = new THREE.Mesh(new THREE.RingGeometry(SATURN_RINGS[0], SATURN_RINGS[1], 192, 1), ringMaterial);
saturnRings.visible = false;
scene.add(saturnRings);
{ // the ring plane is Saturn's equator: turn the ring's z axis to Saturn's pole
  const pole = sky.radec(...POLES[699]);
  saturnRings.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...pole));
}

function meshFor(body) {
  if (body.id === '399') return earth;
  if (!body.radius) return null;
  let mesh = meshes.get(body.id);
  if (!mesh) {
    mesh = new THREE.Mesh(sphere, bodyMaterial(body.kind === 'sun'));
    mesh.scale.setScalar(body.radius);
    if (POLES[body.id]) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...sky.radec(...POLES[body.id])));
    mesh.userData.kind = body.kind;
    meshes.set(body.id, mesh);
    scene.add(mesh);
    paintMesh(mesh);
  }
  return mesh;
}
function paintMesh(mesh) {
  const u = mesh.material.uniforms;
  u.uDay.value.copy(mesh.userData.kind !== 'sun' && lightPalette() ? C.global.color : C.ink.color);
  u.uNight.value.copy(nightColour());
  u.uLimb.value.copy(C.faint.color);
  u.uDeep.value.copy(deepColour());
}
function paint() {
  renderer.setClearColor(C.backdrop.color);
  paintMesh(earthBall);
  ringMaterial.uniforms.uDay.value.copy(lightPalette() ? C.global.color : C.ink.color);
  ringMaterial.uniforms.uNight.value.copy(nightColour());
  for (const mesh of meshes.values()) paintMesh(mesh);
  if (coast) coast.material.color.copy(C.faint.color);
}

// coastlines (§7.6.2): Natural Earth 1:110m at load, 1:50m once the globe is over 300 px across, 1:10m once it is
// over four times that, where the 1:50m coast is visibly coarse. Each file is read and built in a worker (coast.js),
// so even the 3 MB 1:10m file never holds a frame, and it is asked for only when the view first needs it.
let coast = null, coastDetail = null;
const coastAsked = new Set();
const COAST_RANK = { 110: 0, 50: 1, 10: 2 };
let coastWorker = null;
function loadCoast(detail) {
  if (coastAsked.has(detail)) return;
  coastAsked.add(detail);
  if (!coastWorker) {
    coastWorker = new Worker(new URL('./coast.js', import.meta.url), { type: 'module' });
    coastWorker.onmessage = ({ data }) => coastArrived(data);
    coastWorker.onerror = (e) => { state.coast = `not drawn: ${e.message || 'the worker failed'}`; };
  }
  coastWorker.postMessage({ detail });
}
function coastArrived({ detail, positions, index, error }) {
  if (error) { if (coastDetail == null) state.coast = `not drawn: ${error}`; return; }
  if (coastDetail != null && COAST_RANK[coastDetail] >= COAST_RANK[detail]) return; // a finer coast is already drawn
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const next = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: C.faint.color }));
  if (coast) { earth.remove(coast); coast.geometry.dispose(); coast.material.dispose(); }
  coast = next;
  coastDetail = detail;
  earth.add(coast);
  state.coast = `Natural Earth 1:${detail} million`;
}
// the Earth's pictures (§7.8.2): NASA's Blue Marble (December) for the day side, its lightness only, and the Black Marble's
// city lights for the night side, kept on this site as grayscale JPEGs. 2048 x 1024 at load; 8192 x 4096 only once the
// globe is over 1,200 px across, as the 1:10m coast is, and only where the GPU holds a texture that large. Each is
// decoded off the main thread and fades in over --d-move.
const maps = { asked: new Set(), map: 0, fine: 0 };
const easeOut = bezier(0.16, 1, 0.3, 1);
async function loadMap(size) {
  if (maps.asked.has(size)) return;
  maps.asked.add(size);
  try {
    const [day, lights] = await Promise.all(['day', 'lights'].map(async (kind) => {
      const response = await fetch(new URL(`earth/earth-${kind}-${size}.jpg`, import.meta.url));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' });
      const t = new THREE.Texture(bitmap);
      Object.assign(t, { flipY: false, format: THREE.RedFormat, colorSpace: THREE.NoColorSpace, anisotropy: renderer.capabilities.getMaxAnisotropy(), needsUpdate: true });
      renderer.initTexture(t);
      return t;
    }));
    const u = earthBall.material.uniforms;
    if (size === 2048) { u.uDayMap.value = day; u.uLightMap.value = lights; maps.map = performance.now(); }
    else { u.uDayFine.value = day; u.uLightFine.value = lights; maps.fine = performance.now(); }
    state.maps = size;
  } catch (error) { if (!state.maps) state.maps = `not drawn: ${error.message}`; }
}
const fadeIn = (t0, now) => (!t0 ? 0 : reduced() ? 1 : easeOut(Math.min(1, (now - t0) / 400)));

/** The coast the Earth's size on the stage asks for, by its radius in px. */
const coastFor = (r) => (r > 600 ? 10 : r > 150 ? 50 : 110);

let stars = [];
async function loadStars() {
  try {
    const file = await (await fetch(STARS)).json();
    stars = file.stars.map(([ra, dec, v]) => ({ ra, dec, v, dir: sky.radec(ra, dec), size: v < 1.5 ? 2.5 : v < 3.5 ? 1.6 : 1 }));
  } catch { stars = []; }
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  overlay.width = Math.round(w * devicePixelRatio);
  overlay.height = Math.round(h * devicePixelRatio);
}
// A resize clears both canvases, and it comes after the frame was drawn: draw again at once, or the stage shows
// black for as long as a panel's slide changes its width.
new ResizeObserver(() => { resize(); if (drawing) draw(performance.now()); }).observe(stage);

// ------------------------------------------------------------------ the camera (house model)
const tanHalf = Math.tan(FOV * Math.PI / 360);
const shortSide = () => Math.min(stage.clientWidth, stage.clientHeight - (isPhone() ? sheetVisible() : 0)) || 1;
/** Never nearer than 0.6 radii above the surface (§7.8.1); a few hundred km from a point. */
const nearest = (id) => { const r = state.bodies.get(id)?.radius || (id === '399' ? RADII[399] : 0); return r ? r * 1.6 : 200; };
const cam = createCamera({
  fov: FOV,
  minLogD: () => Math.log10(nearest(state.centre)),
  maxLogD: Math.log10(MAX_DISTANCE),
  onLimit: (which) => sayOnce(which === 'near' ? 'This is as close as the page comes: 0.6 radii above the surface.' : '2,700 AU: nothing we track is farther.'),
});
cam.state.logD = cam.goal.logD = Math.log10(20000);
cam.target = () => state.bodies.get('399')?.pos || [0, 0, 0];
let said = null, saidUntil = 0;
const sayOnce = (text) => { said = text; saidUntil = performance.now() + 6000; };

/** The distance that frames a body: its disc at 30% of the stage's short side, or for a point, its nearest named neighbour in frame (§7.5.7). */
function arrival(id) {
  const b = state.bodies.get(id);
  if (!b) return 20000;
  const H = stage.clientHeight || 1, k = (H / 2) / tanHalf; // px per km at distance 1
  if (b.radius) return Math.max(nearest(id), (2 * b.radius * k) / (0.3 * shortSide()));
  let near = Infinity;
  for (const o of state.bodies.values()) if (o.id !== id && (o.kind !== 'craft' || o.radius)) near = Math.min(near, sky.length(sky.sub(o.pos, b.pos)));
  return Math.min(MAX_DISTANCE, Math.max(2000, (near * 1.25 * k) / (shortSide() / 2)));
}
/**
 * Go to a target. A flight on the van Wijk path; with reduced motion, a 240 ms crossfade between the two views
 * instead (§5.6): the view as it is now is kept as a picture over the stage and fades while the camera is already there.
 */
const ghost = document.createElement('canvas');
ghost.className = 'ghost';
stage.appendChild(ghost);
function goTo(target, km) {
  if (!reduced()) { cam.flyTo(target, km); return; }
  keepView();
  cam.interrupt();
  cam.target = target;
  cam.state.logD = cam.goal.logD = Math.log10(km);
}
/** The view as it is now, kept as a picture over the stage, fading over 240 ms while the camera is already elsewhere. */
function keepView() {
  ghost.width = renderer.domElement.width; ghost.height = renderer.domElement.height;
  ghost.style.width = `${stage.clientWidth}px`; ghost.style.height = `${stage.clientHeight}px`; // kept at its size while a panel narrows the stage
  const g = ghost.getContext('2d');
  renderer.render(scene, camera);
  g.drawImage(renderer.domElement, 0, 0, ghost.width, ghost.height);
  g.drawImage(overlay, 0, 0, ghost.width, ghost.height);
  ghost.classList.remove('fade'); ghost.style.opacity = '1';
  void ghost.offsetWidth;
  ghost.classList.add('fade'); ghost.style.opacity = '0';
}
function select(id, { fly = true } = {}) {
  if (!state.bodies.get(id)) return;
  state.sel = id;
  if (fly === 'aim') {
    // turn to it where the camera stands (§8.3): it becomes the centre, so a scroll then goes towards it
    stopTour(); glide = null;
    state.flightFrom = state.lastCentre || '399'; state.centre = id; state.lastCentre = id;
    if (reduced()) keepView();
    cam.aimAt(() => state.bodies.get(id)?.pos || [0, 0, 0], { reduced: reduced() });
  } else if (fly && id !== state.centre) {
    state.centre = id;
    goTo(() => state.bodies.get(id)?.pos || [0, 0, 0], arrival(id));
    state.flightFrom = state.lastCentre || '399'; state.lastCentre = id;
  } else if (fly) goTo(() => state.bodies.get(id)?.pos || [0, 0, 0], arrival(id));
  writeHash();
  renderInspector(true);
  announce(`${state.bodies.get(id).name} ${fly === 'aim' ? 'on the line of sight' : 'selected'}.`);
  layout();
}
function release() {
  if (!state.sel) return;
  state.sel = null;
  writeHash();
  renderInspector(true);
  layout();
}
const homeDistance = () => (2 * RADII[399] * ((stage.clientHeight || 1) / 2 / tanHalf)) / (0.75 * shortSide());
function home() {
  state.sel = null;
  state.centre = '399';
  goTo(() => state.bodies.get('399')?.pos || [0, 0, 0], homeDistance());
  writeHash(); renderInspector(true); layout();
}

// ------------------------------------------------------------------ one frame
const PULSE_SPACING = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200, 14400];
let lastFrame = performance.now(), view = null, drawing = false;

function frame(tNow) {
  draw(tNow);
  requestAnimationFrame(frame);
}
function draw(tNow) {
  drawing = true;
  const dt = Math.max(0, Math.min(100, tNow - lastFrame));
  lastFrame = tNow;
  const now = Date.now() / 1000;
  state.now = now;
  state.bodies = placeBodies(now);
  const earthPos = state.bodies.get('399')?.pos || null;
  state.links = makeLinks(now, earthPos);
  state.fresh = freshness(now);
  tour(tNow);

  // the safe area: an overlay panel or the phone sheet moves the subject's centre, gliding
  const want = safeOffset();
  state.safe.x += (want.x - state.safe.x) * (1 - 2 ** (-dt / 100));
  state.safe.y += (want.y - state.safe.y) * (1 - 2 ** (-dt / 100));

  glideStep(tNow);
  const focus = cam.step(dt, tNow) || earthPos || [0, 0, 0];
  const d = cam.distance();
  const camPos = sky.add(focus, sky.scale(cam.direction(), d));
  const rel = (p) => sky.sub(p, camPos);
  const W = stage.clientWidth, H = stage.clientHeight;

  // the view: camera at the origin, looking at the focus; the same basis three.js builds
  const fw = sky.scale(cam.direction(), -1);
  let r = [fw[1] * 1 - fw[2] * 0, fw[2] * 0 - fw[0] * 1, 0]; // fw × up(0,0,1)
  r = sky.scale(r, 1 / (sky.length(r) || 1));
  const u = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]];
  const fpx = (H / 2) / tanHalf;
  view = { r, u, f: fw, fpx, cx: W / 2 + state.safe.x, cy: H / 2 + state.safe.y, W, H, rel, camPos, d, focus };
  camera.position.set(0, 0, 0);
  camera.lookAt(fw[0], fw[1], fw[2]);
  camera.aspect = W / H;
  camera.setViewOffset(W, H, -state.safe.x, -state.safe.y, W, H);
  const centreR = state.bodies.get(state.centre)?.radius || 0;
  camera.near = Math.max(0.01, Math.max(1, d - centreR) * 1e-3);
  camera.far = 1e13;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  // bodies
  for (const mesh of meshes.values()) mesh.visible = false;
  earth.visible = false;
  const sunRel = rel([0, 0, 0]);
  for (const body of state.bodies.values()) {
    const mesh = meshFor(body);
    if (!mesh) continue;
    const p = rel(body.pos);
    if (mesh === earth) {
      const M = sky.earthMatrix(now);
      earth.matrix.set(M[0], M[1], M[2], p[0], M[3], M[4], M[5], p[1], M[6], M[7], M[8], p[2], 0, 0, 0, 1);
      earth.matrixWorldNeedsUpdate = true;
      const u = earthBall.material.uniforms;
      u.uSun.value.set(...sunRel);
      u.uMap.value = fadeIn(maps.map, tNow); u.uFine.value = fadeIn(maps.fine, tNow);
    } else {
      mesh.position.set(p[0], p[1], p[2]);
      mesh.material.uniforms.uSun.value.set(...sunRel);
    }
    mesh.visible = true;
  }
  const saturn = state.bodies.get('699');
  saturnRings.visible = Boolean(saturn);
  if (saturn) {
    const p = rel(saturn.pos);
    saturnRings.position.set(...p);
    ringMaterial.uniforms.uSun.value.set(...sunRel);
    ringMaterial.uniforms.uCentre.value.set(...p);
    const u = meshes.get('699')?.material.uniforms;
    if (u) { u.uRing.value = 1; u.uRingN.value.copy(ringMaterial.uniforms.uN.value); u.uCentre.value.set(...p); }
  }
  if (!earthPos) { // no positions at all: the Earth alone, at the camera's focus
    const M = sky.earthMatrix(now), p = rel([0, 0, 0]);
    earth.matrix.set(M[0], M[1], M[2], p[0], M[3], M[4], M[5], p[1], M[6], M[7], M[8], p[2], 0, 0, 0, 1);
    earth.matrixWorldNeedsUpdate = true;
    earthBall.material.uniforms.uSun.value.set(p[0] + 1e9, p[1], p[2]);
    earth.visible = true;
  }
  if (document.visibilityState === 'visible') {
    renderer.render(scene, camera);
    drawOverlay(now, tNow, dt);
    findMarks();
  }
}

// ------------------------------------------------------------------ projection, in float64, the overlay's own
function toView(p) { // p relative to the camera
  return [p[0] * view.r[0] + p[1] * view.r[1] + p[2] * view.r[2], p[0] * view.u[0] + p[1] * view.u[1] + p[2] * view.u[2], p[0] * view.f[0] + p[1] * view.f[1] + p[2] * view.f[2]];
}
function screen(q) { return { x: view.cx + (q[0] / q[2]) * view.fpx, y: view.cy - (q[1] / q[2]) * view.fpx, depth: q[2] }; }
function project(p) { const q = toView(view.rel(p)); return q[2] > 0 ? screen(q) : null; }
/** A polyline through points in the frame, clipped at the near plane, drawn in screen space. */
function polyline(points, closed = false) {
  const near = view.d * 1e-6;
  ctx.beginPath();
  let prev = null, started = false;
  const list = closed ? [...points, points[0]] : points;
  for (const p of list) {
    const q = toView(view.rel(p));
    if (prev) {
      let a = prev, b = q;
      if (a[2] < near && b[2] < near) { prev = q; started = false; continue; }
      if (a[2] < near) { const t = (near - a[2]) / (b[2] - a[2]); a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, near]; started = false; }
      if (b[2] < near) { const t = (near - a[2]) / (b[2] - a[2]); b = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, near]; }
      const sa = screen(a), sb = screen(b);
      if (!started) { ctx.moveTo(sa.x, sa.y); started = true; }
      ctx.lineTo(sb.x, sb.y);
      if (q[2] < near) started = false;
    }
    prev = q;
  }
  ctx.stroke();
}
const pxPerKm = (depth) => view.fpx / depth;
/** A curve on the stage as a mark: its points on screen for the pointer, anchored where it is rightmost on the stage. */
function curveMark(kind, key, path, info) {
  const pts = path.map(project);
  let best = null;
  for (const p of pts) if (p && p.x > 0 && p.y > 40 && p.x < view.W - 40 && p.y < view.H - 60 && (!best || p.x > best.x)) best = p;
  return { kind, key, path, pts, x: best?.x ?? NaN, y: best?.y ?? NaN, r: 0, prio: 99, info };
}
/** The distance from (x, y) to a curve's points on screen, and the nearest point. */
function nearCurve(pts, x, y) {
  let d = Infinity, at = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!a || !b) continue;
    const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2));
    const px = a.x + vx * t, py = a.y + vy * t, e = Math.hypot(px - x, py - y);
    if (e < d) { d = e; at = { x: px, y: py }; }
  }
  return { d, at };
}
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ the overlay
function drawOverlay(now, tNow, dt) {
  const dpr = devicePixelRatio, { W, H } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineWidth = 1;
  const marks = [];
  const discs = []; // bodies big enough to hide what is behind them
  const earthPos = state.bodies.get('399')?.pos;

  for (const body of state.bodies.values()) {
    const s = project(body.pos);
    if (!s) continue;
    const r = body.radius * pxPerKm(s.depth);
    body.screen = s; body.px = r;
    if (r > 3) discs.push({ x: s.x, y: s.y, r, depth: s.depth, id: body.id });
  }
  const hidden = (s, id) => discs.some((d) => d.id !== id && d.depth < s.depth && Math.hypot(s.x - d.x, s.y - d.y) < d.r);

  // the real sky: stars brighter than magnitude 5, at infinity
  const starAlpha = 0.25 + 0.45 * smooth(Math.log10(view.d), 9.5, 11);
  ctx.fillStyle = C.faint.css;
  for (const star of stars) {
    const q = toView(star.dir);
    if (q[2] <= 0) continue;
    const s = screen(q);
    if (s.x < 0 || s.y < 0 || s.x > W || s.y > H || discs.some((d) => Math.hypot(s.x - d.x, s.y - d.y) < d.r)) continue;
    ctx.globalAlpha = starAlpha;
    ctx.fillRect(s.x - star.size / 2, s.y - star.size / 2, star.size, star.size);
    marks.push({ kind: 'star', key: `star:${star.ra}:${star.dec}`, x: s.x, y: s.y, r: 0, prio: 99, v: star.v, info: starInfo(star) });
  }
  ctx.globalAlpha = 1;

  // ground: orbits, light-time rings, the Voyagers' paths (§9.3), each fading in and out by its size on screen
  const short = Math.min(W, H);
  const sizeAlpha = (px) => smooth(px, 40, 80) * (1 - smooth(px, 1.5 * short, 3 * short));
  ctx.strokeStyle = C.faint.css;
  state.ground = [];
  for (const id of PLANETS.slice(1)) {
    const st = state.data.positions?.bodies?.[id] && sky.stateAt(statesOf(id), now);
    const orbit = st && ellipseCache(id, st, sky.GM_SUN);
    if (!orbit) continue;
    const a = sizeAlpha(orbit.a * pxPerKm(view.d)) * 0.8;
    if (a < 0.02) continue;
    ctx.globalAlpha = a;
    polyline(orbit.points, true);
    marks.push({ ...curveMark('orbit', `orbit:${id}`, orbit.points, orbitInfo(id, orbit, sky.GM_SUN)), id });
  }
  const moonSt = earthPos && statesOf('301') && sky.stateAt(statesOf('301'), now), earthSt = earthPos && sky.stateAt(statesOf('399'), now);
  if (moonSt && earthSt) {
    const relSt = moonSt.map((v, i) => v - earthSt[i]);
    const orbit = ellipseCache('301', relSt, sky.GM_EARTH_MOON);
    if (orbit) {
      const a = sizeAlpha(orbit.a * pxPerKm(view.d)) * 0.8;
      if (a > 0.02) {
        const path = orbit.points.map((p) => sky.add(p, earthPos));
        ctx.globalAlpha = a; polyline(path, true);
        marks.push({ ...curveMark('orbit', 'orbit:301', path, orbitInfo('301', orbit, sky.GM_EARTH_MOON)), id: '301' });
      }
    }
  }
  if (earthPos) {
    const es = project(earthPos);
    if (es) {
      for (const [seconds, name] of RINGS) {
        const R = seconds * sky.C, px = R * pxPerKm(view.d), a = sizeAlpha(px) * 0.7;
        if (a < 0.02) continue;
        const pts = [];
        for (let i = 0; i < 160; i++) { const t = (2 * Math.PI * i) / 160; pts.push(sky.add(earthPos, [R * Math.cos(t), R * Math.sin(t), 0])); }
        ctx.globalAlpha = a;
        ctx.setLineDash([1, 3]);
        polyline(pts, true);
        ctx.setLineDash([]);
        // its name, once, where the ring is rightmost on the stage
        let best = null;
        for (const p of pts) { const s = project(p); if (s && s.x < W - 120 && s.y > 40 && s.y < H - 60 && (!best || s.x > best.x)) best = s; }
        marks.push({ ...curveMark('ring', `ring:${seconds}`, pts, null), order: R, nameAt: best, name: best ? name : '', x: best?.x ?? NaN, y: best?.y ?? NaN, value: '', prio: 9, alpha: a, info: { title: name, note: `Everything on this ring is ${name.replace('1 ', 'one ')} of light from the Earth's centre: a signal sent from here reaches it that long after it leaves. Drawn in the ecliptic plane.` } });
      }
    }
  }
  ctx.globalAlpha = 1;
  for (const id of ['-31', '-32']) {
    const st = statesOf(id) && sky.stateAt(statesOf(id), now);
    if (!st) continue;
    const path = voyagerPath(id, st, now);
    const hpx = 120 * sky.AU * pxPerKm(view.d);
    const a = smooth(hpx, 30, 60) * (1 - smooth(hpx, 3 * short, 6 * short));
    if (a > 0.02) {
      ctx.globalAlpha = a * 0.7; ctx.strokeStyle = C.faint.css; polyline(path.points);
      const hp = project(path.crossing);
      if (hp && !hidden(hp, id)) {
        ctx.globalAlpha = a; ctx.strokeStyle = C.dim.css;
        ctx.beginPath(); ctx.moveTo(hp.x - 4, hp.y - 4); ctx.lineTo(hp.x + 4, hp.y + 4); ctx.moveTo(hp.x + 4, hp.y - 4); ctx.lineTo(hp.x - 4, hp.y + 4); ctx.stroke();
        const name = state.bodies.get(id)?.name || (id === '-31' ? 'Voyager 1' : 'Voyager 2');
        marks.push({ kind: 'history', key: `hp:${id}`, id, x: hp.x, y: hp.y, r: 5, name: `${name} left the heliosphere`, value: HELIOPAUSE[id].words, prio: 8, alpha: a,
          info: { title: `${name} crossed the heliopause`, hero: vu((sky.length(path.crossing) / sky.AU).toFixed(0), 'AU from the Sun'),
            rows: [['When', HELIOPAUSE[id].words]],
            note: `History: here ${name} left the Sun's bubble of solar wind, as its plasma and cosmic-ray instruments saw it. Drawn on its path since ${LAST_FLYBY[id][1]}, computed back from its orbit now.` } });
      }
    }
  }
  ctx.globalAlpha = 1;

  // links: a line from the complex to where the craft was when the signal now arriving left it; beads at the speed of light
  const dsnStale = state.fresh.dsn.st !== 'fresh';
  for (const link of state.links) {
    if (!link.end) continue;
    ctx.strokeStyle = dsnStale ? C.dim.css : C.live.css;
    ctx.globalAlpha = dsnStale ? 0.7 : 0.75;
    ctx.setLineDash(dsnStale ? [2, 3] : []);
    polyline([link.site.pos, link.end]);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    link.screen = [project(link.site.pos), project(link.end)];
    if (dsnStale) continue; // a stale picture never animates as if live
    const along = sky.sub(link.end, link.site.pos), L = sky.length(along), uu = sky.scale(along, 1 / L), lt = L / sky.C;
    const spacing = PULSE_SPACING.find((p) => p >= lt / 6) || PULSE_SPACING[PULSE_SPACING.length - 1];
    link.spacing = spacing;
    ctx.fillStyle = C.live.css;
    for (const dir of new Set(link.signals.map((s) => s.dir))) {
      const k0 = Math.ceil((now - lt) / spacing), k1 = Math.floor(now / spacing);
      for (let k = k0; k <= k1 && k - k0 < 12; k++) {
        const travelled = (now - k * spacing) * sky.C;
        const at = dir === 'up' ? sky.add(link.site.pos, sky.scale(uu, travelled)) : sky.add(link.end, sky.scale(uu, -travelled));
        const s = project(at);
        if (!s || s.x < -4 || s.y < -4 || s.x > W + 4 || s.y > H + 4 || hidden(s)) continue;
        ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, 2 * Math.PI); ctx.fill();
      }
    }
  }

  // the complexes, when the Earth is large enough to hold them
  if (earthPos) {
    const er = state.bodies.get('399').px || 0;
    if (er > 30) {
      if (er > 150) loadCoast(coastFor(er));
      if (er > 600 && renderer.capabilities.maxTextureSize >= 8192) loadMap(8192);
      for (const site of sitePositions(now, earthPos)) {
        const up = sky.sub(site.pos, earthPos), toCam = sky.sub(view.camPos, site.pos);
        if (up[0] * toCam[0] + up[1] * toCam[1] + up[2] * toCam[2] <= 0) continue; // the far side
        const s = project(site.pos);
        if (!s) continue;
        const n = state.links.filter((l) => l.site.name === site.name);
        ctx.fillStyle = n.length ? C.ink.css : C.faint.css;
        ctx.beginPath(); ctx.arc(s.x, s.y, 3, 0, 2 * Math.PI); ctx.fill();
        marks.push({ kind: 'site', key: `site:${site.name}`, x: s.x, y: s.y, r: 3, name: site.friendlyName, value: n.length ? `${n.length} link${n.length > 1 ? 's' : ''}` : 'quiet', prio: 3.5,
          info: { title: `${site.friendlyName}, a Deep Space Network complex`, hero: vu(n.length, n.length === 1 ? 'link' : 'links'),
            rows: n.slice(0, 4).map((l) => [l.dish, esc(`${l.name} · ${l.signals.map((g) => `${g.dir === 'up' ? '↑' : '↓'}${g.band}`).join(' ')}`)]),
            note: 'Its dishes, at the place they stand on the turning Earth.', fresh: dsnFreshWords() } });
      }
    }
  }

  // bodies: glyphs under 3 px, crossfading to the lit disc by 24 px (§7.6)
  for (const body of state.bodies.values()) {
    const s = body.screen;
    if (!s || s.x < -40 || s.y < -40 || s.x > W + 40 || s.y > H + 40) continue;
    const occluded = hidden(s, body.id);
    const r = body.px || 0;
    const glyph = body.radius ? 1 - smooth(r, 3, 24) : 1;
    if (glyph > 0.02 && !occluded) {
      ctx.globalAlpha = glyph;
      ctx.strokeStyle = C.ink.css;
      const g = remScale();
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (body.kind === 'craft') ctx.rect(s.x - 3.5 * g, s.y - 3.5 * g, 7 * g, 7 * g);
      else ctx.arc(s.x, s.y, 5 * g, 0, 2 * Math.PI);
      ctx.stroke();
      if (body.kind === 'sun') { ctx.beginPath(); ctx.arc(s.x, s.y, 1.5, 0, 2 * Math.PI); ctx.fillStyle = C.ink.css; ctx.fill(); }
      ctx.lineWidth = 1;
    }
    ctx.globalAlpha = 1;
    if (occluded) continue;
    // a body that fills much of the stage keeps its pole line and its name at its limb
    if (r > 0.6 * Math.min(W, H) && POLES[body.id] && body.id !== '399') {
      const pole = sky.radec(...POLES[body.id]);
      const a = project(sky.add(body.pos, sky.scale(pole, body.radius * 1.12))), b = project(sky.add(body.pos, sky.scale(pole, -body.radius * 1.12)));
      if (a && b) { ctx.strokeStyle = C.faint.css; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
    const lt = earthPos && body.id !== '399' ? sky.length(sky.sub(body.pos, earthPos)) / sky.C : null;
    const live = state.links.some((l) => l.id === body.id);
    const prio = body.id === state.sel ? 0 : body.kind === 'planet' || body.kind === 'sun' ? (body.id === '399' ? 2.5 : 3) : body.kind === 'moon' ? 4 : live ? 2.8 : 5;
    const lx = r > 24 ? Math.min(s.x + (r + 10) * 0.9, W - 8) : s.x, ly = r > 24 ? Math.max(s.y - (r + 10) * 0.44 - 8, 16) : s.y; // clear of the disc and its ring
    marks.push({ kind: 'body', key: body.id, id: body.id, x: lx, y: ly, hx: s.x, hy: s.y, r: r > 24 ? 0 : Math.max(5, r), hr: Math.max(r, 5), name: body.name, value: lt == null ? (body.id === '399' ? 'home' : '') : sky.lightTime(lt), prio, info: bodyInfo(body, lt) });
  }

  // links as marks for the pointer (their middle on the stage)
  for (const link of state.links) {
    const [a, b] = link.screen || [];
    if (!a || !b) continue;
    marks.push({ kind: 'link', key: `link:${link.key}`, link, seg: [a, b], x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 0, prio: 99, info: linkInfo(link) });
  }

  // off-stage chevron for the held thing (§7.7.6)
  const sel = state.sel && state.bodies.get(state.sel);
  state.chevron = null;
  if (sel && !cam.flight && !cam.aim) {
    const q = toView(view.rel(sel.pos));
    const s = q[2] > 0 ? screen(q) : null;
    if (!s || s.x < 0 || s.y < 0 || s.x > W || s.y > H) {
      let dx = q[2] > 0 ? s.x - view.cx : q[0], dy = q[2] > 0 ? s.y - view.cy : -q[1];
      const k = Math.min((W / 2 - 40) / Math.abs(dx || 1e-9), (H / 2 - 40) / Math.abs(dy || 1e-9));
      const x = view.cx + dx * k, y = view.cy + dy * k, ang = Math.atan2(dy, dx);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.strokeStyle = C.ink.css; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-6, -8); ctx.lineTo(4, 0); ctx.lineTo(-6, 8); ctx.stroke(); ctx.restore(); ctx.lineWidth = 1;
      state.chevron = { x, y, id: sel.id };
      const lt = earthPos ? sky.lightTime(sky.length(sky.sub(sel.pos, earthPos)) / sky.C) : '';
      marks.push({ kind: 'chevron', key: `chev:${sel.id}`, id: sel.id, x: x + (dx > 0 ? -12 : 12), y, r: 0, name: sel.name, value: lt, prio: 0, flip: dx > 0, info: bodyInfo(sel, null) });
    }
  }

  // the hover and selection forms (§8.2, §8.3): a ring gains its outline over --d-touch and loses it over --d-quick,
  // so the eye sees the new one first; a link, an orbit or a light-time ring held by the pointer or the keys is drawn in ink
  const hov = state.hover && marks.find((m) => m.key === state.hover);
  const on = (m) => m.key === state.sel || m.key === state.hover || state.focusKey === m.key;
  const quick = reduced() ? 0 : 1;
  for (const m of marks) {
    if (m.kind !== 'body') continue;
    const was = state.rings.get(m.key) || 0;
    const a = on(m) ? (quick ? Math.min(1, was + dt / 90) : 1) : (quick ? Math.max(0, was - dt / 160) : 0);
    if (a > 0) state.rings.set(m.key, a); else state.rings.delete(m.key);
    if (a <= 0) continue;
    ctx.globalAlpha = a; ctx.strokeStyle = C.ink.css; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(m.hx, m.hy, Math.max(m.hr + 4, 9), 0, 2 * Math.PI); ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = 1;
  }
  for (const key of state.rings.keys()) if (!marks.some((m) => m.key === key)) state.rings.delete(key);
  for (const m of marks) {
    if (!on(m) || m.key === state.sel) continue;
    ctx.strokeStyle = C.ink.css; ctx.lineWidth = 1.5;
    if (m.kind === 'link') { ctx.beginPath(); ctx.moveTo(m.seg[0].x, m.seg[0].y); ctx.lineTo(m.seg[1].x, m.seg[1].y); ctx.stroke(); }
    else if (m.kind === 'orbit' || m.kind === 'ring') { if (m.kind === 'ring') ctx.setLineDash([1, 3]); polyline(m.path, true); ctx.setLineDash([]); }
    else if (m.kind === 'star') { ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, 2 * Math.PI); ctx.stroke(); }
    else if (m.kind === 'history') { ctx.beginPath(); ctx.arc(m.x, m.y, 9, 0, 2 * Math.PI); ctx.stroke(); }
    ctx.lineWidth = 1;
  }

  drawLabels(marks, tNow, dt);
  state.marks = marks;
  if (hov) { if (Number.isFinite(anchorOf(hov).x)) rollover.move(anchorOf(hov)); }
  else if (state.hover) { state.hover = null; rollover.hide(); } // its mark has left the stage

  // the scale bar, at the distance of the centre, and the caption
  const kmPerPx = 1 / pxPerKm(view.d);
  const bar = sky.scaleBar(kmPerPx, isPhone() ? 120 : 200);
  $('scaleBar').style.width = `${bar.px.toFixed(1)}px`;
  $('scaleText').innerHTML = `${vu(...splitUnit(bar.text))} · light crosses it in ${vu(...splitUnit(bar.light))}`;
  caption.set(captionNow(now));
  freshLine(now);
}
let remK = 1;
const remScale = () => remK;
new ResizeObserver(() => { remK = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1; }).observe(document.documentElement);
const splitUnit = (t) => { const i = t.search(/ [^\d,.\s]+$/); return i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t, '']; };

const orbitCache = new Map();
function ellipseCache(id, st, mu) {
  const c = orbitCache.get(id);
  if (c && Math.abs(c.t - state.now) < 600) return c.orbit;
  const orbit = sky.ellipse(st, mu);
  orbitCache.set(id, { t: state.now, orbit });
  return orbit;
}
function voyagerPath(id, st, now) {
  const c = orbitCache.get(`path:${id}`);
  if (c && Math.abs(c.t - now) < 3600) return c.path;
  const [t0] = LAST_FLYBY[id];
  const points = [];
  for (let i = 0; i <= 48; i++) points.push(sky.propagate(st, sky.GM_SUN, (t0 - now) * (1 - i / 48)));
  const path = { points, crossing: sky.propagate(st, sky.GM_SUN, HELIOPAUSE[id].date - now) };
  orbitCache.set(`path:${id}`, { t: now, path });
  return path;
}

// ------------------------------------------------------------------ labels: two lines, priority, budget, fade (§2.5, §7.7)
function drawLabels(marks, tNow, dt) {
  const budget = isWall() ? 20 : isPhone() ? 6 : 12;
  const taken = [];
  const flightSet = cam.flight ? new Set([state.flightFrom, state.centre]) : null;
  const candidates = marks.filter((m) => m.name && m.kind !== 'link' && (m.hx ?? m.x) >= 0 && (m.hx ?? m.x) <= view.W && (m.hy ?? m.y) >= 0 && (m.hy ?? m.y) <= view.H).map((m) => ({ ...m, prio: m.key === state.hover ? 0.5 : m.prio }))
    .filter((m) => !flightSet || m.kind !== 'body' || flightSet.has(m.id) || m.prio <= 3)
    .sort((a, b) => a.prio - b.prio);
  // clusters: marks within 12 px of a higher one merge into it, with a count (§7.7.5)
  const heads = [];
  for (const m of candidates) {
    const head = m.kind === 'body' && heads.find((h) => h.kind === 'body' && Math.hypot(h.hx - m.hx, h.hy - m.hy) < 12);
    if (head) { head.members = (head.members || 1) + 1; head.memberNames = [...(head.memberNames || [head.name]), m.name]; }
    else heads.push(m);
  }
  ctx.textBaseline = 'middle';
  const k = remScale();
  const font1 = `500 ${12 * k}px "Noto Sans", sans-serif`, font2 = `400 ${12 * k}px "Noto Sans", sans-serif`;
  let shown = 0;
  const seen = new Set();
  for (const m of heads) {
    seen.add(m.key);
    const second = m.members > 1 ? `${m.value ? `${m.value} · ` : ''}and ${m.members - 1} more` : m.value;
    ctx.font = font1; const w1 = ctx.measureText(m.name).width;
    ctx.font = font2; const w2 = second ? ctx.measureText(second).width : 0;
    const w = Math.max(w1, w2), h = (second ? 32 : 16) * k;
    let x = m.flip ? m.x - 8 * k - (m.r || 0) - w : m.x + 8 * k + (m.r || 0), y = m.y;
    if (x + w > view.W - 4) x = m.x - 8 * k - (m.r || 0) - w;          // flipped where it would leave the stage
    if (x < 4) x = 4;
    y = Math.max(14 * k, Math.min(view.H - h + 6 * k, y));                   // never off the top or bottom
    const box = [x - 4, y - 10 * k - 4, x + w + 4, y - 10 * k + h + 4];
    // a label never covers another label or another mark (its own cluster's are its own)
    const hx = m.hx ?? m.x, hy = m.hy ?? m.y;
    const onMark = marks.some((o) => o.kind === 'body' && o.key !== m.key && Math.hypot(o.hx - hx, o.hy - hy) >= 12 && o.hx + 6 > box[0] && o.hx - 6 < box[2] && o.hy + 6 > box[1] && o.hy - 6 < box[3]);
    const clear = shown < budget && !onMark && !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
    let ls = state.labels.get(m.key);
    if (!ls) ls = { a: 0, clearSince: tNow - 200 };
    if (!clear) ls.clearSince = null; else if (ls.clearSince == null) ls.clearSince = tNow;
    const want = clear && tNow - ls.clearSince >= 200 ? 1 : 0;   // back only after 200 ms clear
    ls.a += (want - ls.a) * (1 - 2 ** (-dt / 50));                  // in and out over about --d-quick
    state.labels.set(m.key, ls);
    if (clear) { taken.push(box); shown++; }
    if (ls.a < 0.02) continue;
    ctx.globalAlpha = ls.a * (m.alpha ?? 1);
    // the house halo: a solid 2 px of the backdrop round every glyph, so a label over a lit disc reads at its role's
    // contrast against the backdrop (the dim second line 7.0:1 at night, 5.8:1 by day), not against the disc
    ctx.strokeStyle = C.backdrop.css; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.font = font1; ctx.strokeText(m.name, x, y); ctx.fillStyle = C.ink.css; ctx.fillText(m.name, x, y);
    if (second) { ctx.font = font2; ctx.strokeText(second, x, y + 16 * k); ctx.fillStyle = C.dim.css; ctx.fillText(second, x, y + 16 * k); }
    ctx.lineWidth = 1;
    m.labelBox = box; m.memberNames = m.memberNames || null;
    const orig = marks.find((o) => o.key === m.key); if (orig) { orig.labelBox = box; orig.members = m.members; orig.memberNames = m.memberNames; }
  }
  ctx.globalAlpha = 1;
  for (const key of state.labels.keys()) if (!seen.has(key)) state.labels.delete(key);
}

// ------------------------------------------------------------------ words for the marks
function dsnFreshWords() {
  const f = state.fresh?.dsn;
  return !f || f.st === 'fresh' ? '' : f.st === 'absent' ? 'DSN Now: not heard yet' : `DSN Now ${f.words} · stale`;
}
function bodyInfo(body, lt, pad = false) {
  const earthPos = state.bodies.get('399')?.pos;
  const d = earthPos ? sky.length(sky.sub(body.pos, earthPos)) : null;
  const rows = [];
  if (body.id !== '399' && d != null) rows.push(['From the Earth', vu(...splitUnit(sky.distance(d)))]);
  if (body.id !== '10') rows.push(['From the Sun', vu(...splitUnit(sky.distance(sky.length(body.pos))))]);
  if (body.radius) rows.push(['Radius', vu(body.radius.toLocaleString('en-GB'), 'km')]);
  const links = state.links.filter((l) => l.id === body.id).length;
  if (links) rows.push(['Links now', String(links)]);
  const by = body.by === 'JPL Horizons' ? 'Placed by JPL Horizons.' : `Placed by ${body.by}.`;
  return {
    title: body.name,
    hero: body.id === '399' ? vu('home', '') : lt != null ? vu(...splitUnit(sky.lightTime(lt, pad))) : '',
    rows,
    note: body.id === '399' ? 'Light-times on this page are measured from the Earth’s centre.' : lt != null ? `${by} Light left it ${sky.lightTime(lt)} ago.` : by,
    fresh: state.fresh?.positions?.st === 'fresh' ? '' : `Horizons ${state.fresh?.positions?.words || ''}`,
  };
}
function orbitInfo(id, orbit, mu) {
  const name = id === '301' ? 'The Moon' : cleanName(state.data.positions?.bodies?.[id]?.name, id);
  const period = 2 * Math.PI * Math.sqrt(orbit.a ** 3 / mu) / 86400;
  return {
    title: `${name}’s orbit`,
    hero: period > 1000 ? vu((period / 365.25).toFixed(period > 3652 ? 1 : 2), 'years round') : vu(period.toFixed(period > 100 ? 0 : 1), 'days round'),
    rows: [['Half its long axis', vu(...splitUnit(sky.distance(orbit.a)))], ['Eccentricity', orbit.e.toFixed(3)]],
    note: `Its osculating ellipse now, from Horizons’ position and velocity: the path it would follow if only the ${id === '301' ? 'Earth' : 'Sun'} pulled on it.`,
  };
}
function starInfo(star) {
  const h = star.ra / 15, dec = Math.abs(star.dec);
  return {
    title: 'A star',
    hero: vu(star.v.toFixed(2), 'magnitude'),
    rows: [['Right ascension', `${Math.floor(h)} h ${String(Math.floor((h % 1) * 60)).padStart(2, '0')} min`], ['Declination', `${star.dec < 0 ? '−' : '+'}${Math.floor(dec)}° ${String(Math.floor((dec % 1) * 60)).padStart(2, '0')}′`]],
    note: 'From the Yale Bright Star Catalogue, at its true direction. So far away that it holds still however far the camera travels.',
  };
}
function linkInfo(link) {
  const sites = state.data.sites?.sites.find((s) => s.name === link.site.name);
  const rows = [['Dish', `${link.dish}${sites?.dishes?.[link.dish] ? ` (${sites.dishes[link.dish].toLowerCase()})` : ''}`]];
  for (const s of link.signals) rows.push([s.dir === 'up' ? 'Up to the craft' : 'Down to the Earth', `${s.band} band · ${s.rate ? vu(...splitUnit(sky.rate(s.rate))) : 'rate not given'}`]);
  if (link.pointingError != null) rows.push(['Pointing', `${link.pointingError.toFixed(1)}° from Horizons`]);
  const spacing = link.spacing ? sky.lightTime(link.spacing).replace(/^1 (\w+)$/, 'a $1') : null;
  return {
    title: `${link.site.friendlyName} → ${link.name}`,
    hero: vu(...splitUnit(sky.lightTime(link.oneWay))),
    rows,
    note: `${spacing ? `Each bead is a signal at the speed of light, sent ${sky.lightTime(link.spacing)} apart. ` : ''}${link.retarded ? 'The line ends where the craft was when the signal now arriving left it.' : 'The line ends where the craft is now.'}`,
    fresh: dsnFreshWords(),
  };
}

// ------------------------------------------------------------------ the caption line, by band (§9.3)
function captionNow(now) {
  if (said && performance.now() < saidUntil) return said;
  if (!state.data.positions && !state.data.dsn) return performance.now() > 8000 ? 'Still waiting for the job’s files: positions from JPL Horizons and links from DSN Now.' : 'Listening for the Deep Space Network…';
  const earthPos = state.bodies.get('399')?.pos;
  if (!earthPos) return 'Positions from JPL Horizons are absent, so the Earth is drawn alone.';
  const lt = (id) => { const b = state.bodies.get(id); return b ? sky.lightTime(sky.length(sky.sub(b.pos, earthPos)) / sky.C) : null; };
  const reach = view.d * tanHalf; // km from the centre to the stage's edge
  const phone = isPhone();
  // in flight, the near bands speak of whichever end the camera is nearer
  const f = cam.flight, here = f?.current;
  const nearEnd = !f || !here || sky.length(sky.sub(here, f.to())) < sky.length(sky.sub(here, f.from));
  const subject = nearEnd ? state.centre : state.flightFrom || '399';
  const c = subject !== '399' && state.bodies.get(subject);
  if (c && reach < Math.max(40 * (c.radius || 0), 2e6)) {
    const links = state.links.filter((l) => l.id === c.id).length;
    return phone ? `${c.name}: ${lt(c.id)} of light away.` : `${c.name}. Light from it takes ${lt(c.id)} to reach us${links ? `; ${links} dish${links > 1 ? 'es are' : ' is'} talking to it` : ''}.`;
  }
  const talking = new Set(state.links.map((l) => l.dish)).size;
  if (reach < 5e4) return phone ? `The Earth: ${talking} dishes talking.` : `The Earth, and the dishes listening from it: ${talking} talking now.`;
  if (reach < 2e6) return phone ? `The Moon: light takes ${lt('301')}.` : `The Moon’s distance. Light from it takes ${lt('301')} to reach us.`;
  if (reach < 0.1 * sky.AU) return phone ? 'L1 and L2, 1.5 million km out.' : 'The L1 and L2 stations, 1.5 million km sunward and beyond.';
  if (reach < 3 * sky.AU) return phone ? `Sunlight takes ${lt('10')} to reach us.` : `The inner planets. Sunlight takes ${lt('10')} to reach us.`;
  if (reach < 60 * sky.AU) return phone ? `A command to Neptune: ${lt('899')}.` : `The outer planets. A command to Neptune arrives ${lt('899')} later.`;
  return phone ? `Voyager 1, ${lt('-31')} of light out.` : `Voyager 1, ${lt('-31')} of light out. Nothing made by people is farther.`;
}

function freshLine(now) {
  const f = state.fresh;
  const out = [];
  if (f.dsn.st !== 'fresh') out.push(`DSN Now ${f.dsn.st === 'absent' ? 'not heard yet' : `${f.dsn.words} · stale`}`);
  if (f.positions.st !== 'fresh') out.push(`Horizons ${f.positions.st === 'absent' ? 'not heard yet' : `${f.positions.words} · stale`}`);
  if (f.sites.st === 'absent') out.push('DSN sites not heard yet');
  let text = out.length ? out.join(' · ') : `all fresh · ${utc(now, true)} UTC`;
  if (isPhone() && out.length > 1) {
    const stale = [['DSN Now', f.dsn], ['Horizons', f.positions]].filter(([, x]) => x.st === 'stale');
    text = stale.length ? `${stale.map(([n]) => n).join(' and ')} stale · ${age(Math.max(...stale.map(([, x]) => x.age)))}` : text;
  }
  if ($('fresh').textContent !== text) $('fresh').textContent = text;
  const failed = Object.entries(state.failed).filter(([n]) => !state.data[n]);
  const banner = failed.length && !state.data.positions ? `The job’s file of positions did not load (${failed.map(([n, e]) => `${n}: ${e}`).join('; ')}). The Earth is drawn alone.` : '';
  $('banner').hidden = !banner;
  if ($('banner').textContent !== banner) $('banner').textContent = banner;
}

// ------------------------------------------------------------------ the index and the inspector (§3.3): built when the set changes, updated in place
let indexKeys = '';
function renderIndex() {
  const earthPos = state.bodies.get('399')?.pos;
  const fromEarth = (b) => (earthPos && b.pos ? sky.length(sky.sub(b.pos, earthPos)) : null);
  const groups = [
    ['The Sun and planets', PLANETS.map((id) => state.bodies.get(id)).filter(Boolean)],
    ['The Moon', [state.bodies.get('301')].filter(Boolean)],
    ['Spacecraft', [...state.bodies.values()].filter((b) => b.kind === 'craft').sort((a, b) => (fromEarth(a) ?? 1e99) - (fromEarth(b) ?? 1e99))],
  ];
  const absent = Object.entries(state.data.positions?.absent || {}).filter(([id]) => !state.bodies.get(id));
  const keys = groups.map(([, bs]) => bs.map((b) => b.id).join()).join('|') + absent.map(([id]) => id).join() + (state.data.positions ? '' : `none:${Boolean(state.failed.positions)}`);
  const list = $('bodies');
  if (keys !== indexKeys) {
    indexKeys = keys;
    list.replaceChildren();
    for (const [title, bodies] of groups) {
      if (!bodies.length) continue;
      list.append(el('li', title, 'group'));
      for (const b of bodies) {
        const item = el('li');
        const button = el('button', null, 'row');
        button.dataset.id = b.id;
        const name = el('span', b.name, 'name');
        const mk = el('span', null, 'mk');
        mk.append(el('span', '', 'sr'));
        name.append(mk);
        button.append(name, el('span', '', 'lt'));
        const go = (aim) => { select(b.id, { fly: aim ? 'aim' : true }); if (isPhone()) setSheet('peek'); else if (innerWidth < 1440) setIndex(false); };
        button.addEventListener('pointerdown', (e) => startPress(e, () => go(true)));
        button.addEventListener('pointermove', movePress);
        button.addEventListener('pointercancel', endPress);
        button.addEventListener('click', (e) => { if (!endPress()) go(e.shiftKey); });
        button.addEventListener('contextmenu', (e) => e.preventDefault());
        item.append(button);
        list.append(item);
      }
    }
    for (const [id, why] of absent) {
      const code = state.data.dsn?.dishes.flatMap((d) => d.targets).find((t) => String(t.id) === id)?.name;
      const item = el('li', null, 'absent');
      item.title = `Not placed: Horizons has no table (${why.toLowerCase()}), and no active link to place it by.`;
      item.append(el('span', code ? craftName(code) : id, 'name'), el('span', 'no position', 'lt h-absent'));
      list.append(item);
    }
    if (!state.data.positions) { // absent (§4.5): hatching where the list would be, and the reason
      const item = el('li', null, 'absent none');
      item.append(el('span', 'Positions', 'name'), el('span', state.failed.positions ? 'did not load' : 'not heard yet', 'lt'));
      item.classList.add('h-absent');
      list.append(item);
    }
  }
  for (const button of list.querySelectorAll('button.row')) {
    const b = state.bodies.get(button.dataset.id);
    const lt = button.querySelector('.lt');
    const text = !b ? '' : b.id === '399' ? 'home' : sky.lightTime(fromEarth(b) / sky.C, true);
    if (lt.textContent !== text) lt.textContent = text;
    button.classList.toggle('on', b?.id === state.sel);
    button.setAttribute('aria-pressed', String(b?.id === state.sel));
  }
  showMarks(true);
}

// ------------------------------------------------------------------ the two marks in the index: the body nearest the camera, and the body nearest the line of sight
/**
 * Nearest the camera: the least distance from the camera to the body's surface. Nearest the line of sight: the least
 * angle between the view's centre ray and the body's disc (0 when the ray meets the disc; of two at 0, the nearer).
 * A mark moves only when another body is clearly nearer, by 3% in distance or 0.2° in angle, so it never flickers.
 */
const indexMarks = { near: null, sight: null, shown: '' };
function findMarks() {
  if (!view) return;
  let near = null, nearD = Infinity, sight = null, sightA = Infinity, sightL = Infinity;
  const score = {};
  for (const b of state.bodies.values()) {
    const v = sky.sub(b.pos, view.camPos), L = sky.length(v) || 1e-9;
    const d = Math.max(0, L - (b.radius || 0));
    const off = Math.acos(Math.max(-1, Math.min(1, (v[0] * view.f[0] + v[1] * view.f[1] + v[2] * view.f[2]) / L)));
    const a = Math.max(0, off - Math.asin(Math.min(1, (b.radius || 0) / L)));
    score[b.id] = { d, a, L };
    if (d < nearD) { near = b.id; nearD = d; }
    if (a < sightA - 1e-9 || (a < sightA + 1e-9 && L < sightL)) { sight = b.id; sightA = a; sightL = L; }
  }
  const was = indexMarks, keepNear = was.near && score[was.near], keepSight = was.sight && score[was.sight];
  if (!keepNear || nearD < keepNear.d * 0.97) was.near = near;
  if (!keepSight || sightA < keepSight.a - 0.0035 || (sightA === 0 && keepSight.a === 0 && sightL < keepSight.L * 0.97)) was.sight = sight;
  showMarks();
}
function showMarks(force) {
  const key = `${indexMarks.near}|${indexMarks.sight}`;
  if (!force && key === indexMarks.shown) return;
  indexMarks.shown = key;
  for (const button of $('bodies').querySelectorAll('button.row')) {
    const id = button.dataset.id, near = id === indexMarks.near, sight = id === indexMarks.sight;
    button.classList.toggle('near', near);
    button.classList.toggle('sight', sight);
    const words = [near && 'nearest the camera', sight && 'nearest the line of sight'].filter(Boolean).join(', ');
    const sr = button.querySelector('.mk .sr'), text = words ? `, ${words}` : '';
    if (sr.textContent !== text) sr.textContent = text;
  }
}
let inspectorFor = null;
function renderInspector(force) {
  const body = state.sel && state.bodies.get(state.sel);
  $('app').classList.toggle('has-sel', Boolean(body));
  if (!body) { inspectorFor = null; $('inspectorBody').replaceChildren(); return; }
  const earthPos = state.bodies.get('399')?.pos;
  const lt = earthPos && body.id !== '399' ? sky.length(sky.sub(body.pos, earthPos)) / sky.C : null;
  const info = bodyInfo(body, lt, true);
  if (force || inspectorFor !== body.id) {
    // another body: the old content fades out over 0.7 x --d-swap while the new fades in over --d-swap (§5.3)
    if (inspectorFor && inspectorFor !== body.id && !reduced()) {
      const from = $('inspectorBody'), ghost = from.cloneNode(true);
      ghost.removeAttribute('id');
      for (const e of ghost.querySelectorAll('[id]')) e.removeAttribute('id');
      ghost.className = 'i-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      Object.assign(ghost.style, { top: `${from.offsetTop}px`, left: `${from.offsetLeft}px`, width: `${from.offsetWidth}px` });
      $('inspector').querySelector('.i-ghost')?.remove();
      $('inspector').append(ghost);
      ghost.addEventListener('animationend', () => ghost.remove());
      from.classList.remove('i-in'); void from.offsetWidth; from.classList.add('i-in');
    }
    inspectorFor = body.id;
    $('inspectorBody').innerHTML = `<h2 class="i-title">${esc(info.title)}</h2>
      <div class="i-hero" id="iHero"></div>
      <p class="i-what">${body.id === '399' ? 'home' : 'one-way light-time from the Earth'}</p>
      <dl class="i-rows" id="iRows"></dl>
      <h3 class="i-sub" id="iLinksTitle"></h3><ul class="i-links" id="iLinks"></ul>
      <p class="i-note" id="iNote"></p>`;
  }
  const set = (id, html) => { const e = $(id); if (e && e.innerHTML !== html) e.innerHTML = html; };
  set('iHero', body.id === '399' ? vu(state.links.length, state.links.length === 1 ? 'link' : 'links now') : info.hero);
  set('iRows', info.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join(''));
  const links = body.id === '399' ? state.links : state.links.filter((l) => l.id === body.id);
  set('iLinksTitle', links.length ? 'Deep Space Network links' : '');
  set('iLinks', links.map((l) => `<li><span>${esc(body.id === '399' ? `${l.name}` : `${l.site.friendlyName}, ${l.dish}`)}</span><span class="u">${esc(l.signals.map((s) => `${s.dir === 'up' ? '↑' : '↓'}${s.band}${s.rate ? ` ${sky.rate(s.rate)}` : ''}`).join(' '))}</span></li>`).join(''));
  set('iNote', esc(info.note));
}
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// ------------------------------------------------------------------ layout: index, inspector, phone sheet (§3.3, §3.4)
let indexOpen = innerWidth >= 1440, sheetStop = 'peek', sheetPx = null;
function setIndex(open) { indexOpen = open; layout(); }
function layout() {
  const app = $('app');
  const w = innerWidth, wallMode = isWall();
  app.classList.toggle('wall', wallMode);
  document.body.className = `obc-component-size-${w >= 3840 ? 'xl' : w >= 2560 ? 'large' : w >= 1920 ? 'medium' : 'regular'}`;
  app.classList.toggle('phone', w < 600);
  app.classList.toggle('index-open', indexOpen && !wallMode && w >= 600);
  app.classList.toggle('index-docked', w >= 1440);
  app.classList.toggle('inspector-docked', w >= 1024);
  app.classList.toggle('inspector-open', Boolean(state.sel) && !wallMode);
  $('topbar').toggleAttribute('menubuttonactivated', w < 600 ? sheetStop !== 'peek' : indexOpen);
  $('topbar').setAttribute('pagename', w < 600 ? 'The solar system' : '');
  if (w < 600) placeSheet();
}
const STOPS = { peek: () => 96, half: () => innerHeight * 0.5, full: () => innerHeight * 0.92 - 48 };
function sheetVisible() { return isPhone() ? (sheetPx ?? STOPS[sheetStop]()) : 0; }
function setSheet(stop) { sheetStop = stop; sheetTarget = STOPS[stop](); layout(); }
let sheetTarget = 96;
function placeSheet() {
  const s = $('sheet');
  if (sheetPx == null) sheetPx = STOPS[sheetStop]();
  s.style.transform = `translateY(${Math.round(innerHeight - 48 - sheetPx)}px)`;
}
function sheetLoop(dt) {
  if (!isPhone() || sheetDrag) return;
  const target = STOPS[sheetStop]();
  if (sheetPx == null) sheetPx = target;
  sheetPx += (target - sheetPx) * (1 - 2 ** (-dt / 90));
  placeSheet();
}
function safeOffset() {
  const w = innerWidth;
  if (w < 600) return { x: 0, y: -Math.min(sheetVisible(), innerHeight * 0.5) / 2 };
  let x = 0;
  if (w < 1024 && state.sel && !isWall()) x -= 160;              // the inspector over the stage
  if (w < 1440 && indexOpen && !isWall()) x += 160;               // the index over the stage
  return { x, y: 0 };
}
let sheetDrag = null;
$('grip').addEventListener('pointerdown', (e) => { sheetDrag = { x: e.clientX, y: e.clientY, px: sheetVisible(), t: performance.now() }; $('grip').setPointerCapture(e.pointerId); });
$('grip').addEventListener('pointermove', (e) => {
  if (!sheetDrag) return;
  if (Math.abs(e.clientX - sheetDrag.x) > Math.abs(e.clientY - sheetDrag.y)) return; // sideways is a swipe, not a drag
  sheetPx = Math.max(96, Math.min(STOPS.full(), sheetDrag.px + (sheetDrag.y - e.clientY)));
  placeSheet();
});
/** A sideways swipe on the sheet's header (its grip or the held body's name) steps to the next or previous body (§8.1). */
const swiped = (x0, y0, e) => { const dx = e.clientX - x0, dy = e.clientY - y0; return Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy) ? Math.sign(dx) : 0; };
let titleSwipe = null;
$('inspector').addEventListener('pointerdown', (e) => { if (isPhone() && e.target.closest('.i-title')) titleSwipe = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', (e) => { if (titleSwipe) { const d = swiped(titleSwipe.x, titleSwipe.y, e); titleSwipe = null; if (d) cycle(-d); } });
$('grip').addEventListener('pointerup', (e) => {
  if (!sheetDrag) return;
  const side = swiped(sheetDrag.x, sheetDrag.y, e);
  if (side) { sheetPx = sheetDrag.px; sheetDrag = null; cycle(-side); return; }
  const moved = Math.abs(sheetDrag.y - e.clientY);
  sheetDrag = null;
  if (moved < 6) { setSheet(sheetStop === 'peek' ? 'half' : sheetStop === 'half' ? 'full' : 'peek'); return; }
  sheetStop = Object.keys(STOPS).sort((a, b) => Math.abs(STOPS[a]() - sheetPx) - Math.abs(STOPS[b]() - sheetPx))[0];
  layout();
});
addEventListener('resize', () => { if (innerWidth >= 1440 && !isWall()) indexOpen = true; layout(); });

// ------------------------------------------------------------------ hands: point to learn, click to hold, drag to turn, scroll to zoom (§8)
const pointers = new Map();
let dragged = 0, lastTap = { t: 0, key: null }, lastClick = 0;
const radPerPx = () => { const b = state.bodies.get(state.centre); const kmPerPx = 1 / pxPerKm(cam.distance()); return Math.min(0.01, kmPerPx / Math.max(b?.radius || 0, cam.distance() * 0.25)); };
function markAt(x, y) {
  let best = null, bestD = 22, at = null, bestAt = null; // a 44 px target round any mark
  for (const m of state.marks) {
    let d;
    if (m.kind === 'link') {
      const [a, b] = m.seg, vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2));
      d = Math.hypot(a.x + vx * t - x, a.y + vy * t - y) + 14; // a link yields to a mark on it
    } else if (m.kind === 'orbit' || m.kind === 'ring') {
      const near = nearCurve(m.pts, x, y);
      d = near.d + 16; // a curve yields to a mark on it
      if (m.name && m.nameAt && Math.hypot(m.nameAt.x - x, m.nameAt.y - y) < 20) d = Math.min(d, Math.hypot(m.nameAt.x - x, m.nameAt.y - y));
      if (d < bestD) at = near.at;
    } else if (m.kind === 'star') {
      d = Math.hypot(m.x - x, m.y - y) + 12; // a star yields to everything else
    } else if (m.kind === 'body') {
      d = Math.max(0, Math.hypot((m.hx ?? m.x) - x, (m.hy ?? m.y) - y) - (m.hr > 22 ? m.hr - 22 : 0));
      if (m.labelBox && x > m.labelBox[0] && x < m.labelBox[2] && y > m.labelBox[1] && y < m.labelBox[3]) d = 0;
    } else d = Math.hypot(m.x - x, m.y - y);
    if (d < bestD) { best = m; bestD = d; bestAt = at; }
    at = null;
  }
  state.hoverAt = bestAt;
  return best;
}
const anchorOf = (m, touch) => {
  const at = (m.kind === 'orbit' || m.kind === 'ring') && m.key === state.hover && state.hoverAt && state.focusKey !== m.key ? state.hoverAt : null;
  return { x: at?.x ?? m.hx ?? m.x, y: at?.y ?? m.hy ?? m.y, r: m.kind === 'body' ? Math.min(m.hr || 0, 40) : 0, touch };
};
function hoverMark(m, touch) {
  state.hover = m?.key || null;
  stage.style.cursor = m ? 'pointer' : 'grab';
  if (!m) { rollover.hide(); return; }
  const info = m.members > 1 && m.kind === 'body' ? { ...m.info, rows: [...(m.info.rows || []), ['Here too', esc(m.memberNames.slice(1).join(', '))]] } : m.info;
  rollover.show(anchorOf(m, touch), info, m.key);
}
/** Click: hold it and fly there. Shift-click (or a long press on touch): hold it and turn to it without moving. */
function hold(m, aim = false) {
  if (!m) return;
  const id = m.kind === 'link' ? m.link.id : m.id;
  if (id && state.bodies.get(id)) select(id, { fly: aim ? 'aim' : true });
}
// touch's shift-click: a press held still for half a second on a body, on the stage or in the list
const LONG_PRESS = 500;
let press = null;
function startPress(e, act) {
  clearTimeout(press?.timer);
  press = null;
  if (e.pointerType === 'mouse') return;
  press = { x: e.clientX, y: e.clientY, done: false };
  const mine = press;
  press.timer = setTimeout(() => { if (press === mine) { mine.done = true; act(); } }, LONG_PRESS);
}
function movePress(e) { if (press && !press.done && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; } }
/** Whether the press now ending was a long press, which has already acted. */
function endPress() { const was = Boolean(press?.done); clearTimeout(press?.timer); press = null; return was; }
const local = (e) => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
  dragged = 0;
  glide = null;
  cam.hold();
  stopTour();
  if (pointers.size === 1) startPress(e, () => { const m = markAt(...local(e)); if (m && (m.kind === 'body' || m.kind === 'link')) { hold(m, true); rollover.hide(true); state.hover = null; } });
});
stage.addEventListener('pointermove', (e) => {
  movePress(e);
  const p = pointers.get(e.pointerId);
  if (!p) { if (e.pointerType === 'mouse') hoverMark(markAt(...local(e))); return; }
  if (pointers.size === 1) {
    const k = radPerPx();
    cam.turn(-(e.clientX - p.x) * k, (e.clientY - p.y) * k);
    cam.track(performance.now());
    dragged += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
    if (dragged > 4) { rollover.hide(true); stage.style.cursor = 'grabbing'; }
  } else if (pointers.size === 2) {
    // pinch zooms, its ratio 1:1 to distance; two fingers moving together up or down pitch (§7.3.3)
    const [a, b] = [...pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y), midBefore = (a.y + b.y) / 2;
    p.x = e.clientX; p.y = e.clientY;
    const after = Math.hypot(a.x - b.x, a.y - b.y), midAfter = (a.y + b.y) / 2;
    if (before > 0 && after > 0) cam.zoomBy(before / after);
    cam.turn(0, (midAfter - midBefore) * radPerPx() * 0.5);
    dragged += 10;
  }
  p.x = e.clientX; p.y = e.clientY;
});
const up = (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const single = pointers.size === 1;
  pointers.delete(e.pointerId);
  if (pointers.size === 0) cam.release(performance.now(), radPerPx());
  stage.style.cursor = 'grab';
  if (endPress() || !single || dragged >= 4) return;
  const [x, y] = local(e);
  const m = markAt(x, y);
  const t = performance.now();
  if (p.type === 'touch') {
    // first tap is hover, second is select; a tap on empty stage releases (§8.4)
    if (m && state.hover === m.key) { hold(m); rollover.hide(true); state.hover = null; }
    else if (m) hoverMark(m, true);
    else { if (t - lastTap.t < 350 && !lastTap.key) zoomStep(false); else { release(); hoverMark(null); } }
    lastTap = { t, key: m?.key || null };
    return;
  }
  if (m) hold(m, e.shiftKey);
  else if (t - lastClick < 350) zoomStep(e.shiftKey);
  else release();
  lastClick = m ? 0 : t;
};
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', (e) => { endPress(); pointers.delete(e.pointerId); cam.release(performance.now(), radPerPx()); });
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pointers.size) { state.hover = null; rollover.hide(); } });
stage.addEventListener('wheel', (e) => { e.preventDefault(); stopTour(); glide = null; cam.zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
stage.addEventListener('dblclick', (e) => e.preventDefault());
/** Double-click or double-tap: one step in (x0.4 of the distance) toward the target, over --d-glide; with Shift, out (§7.3.5). */
let glide = null;
function zoomStep(out) {
  cam.interrupt();
  const from = cam.state.logD;
  const to = Math.min(Math.log10(MAX_DISTANCE), Math.max(Math.log10(nearest(state.centre)), from + Math.log10(out ? 2.5 : 0.4)));
  if (reduced()) { cam.state.logD = cam.goal.logD = to; return; }
  glide = { from, to, t0: performance.now() };
}
function glideStep(now) {
  if (!glide) return;
  const t = Math.min(1, (now - glide.t0) / 700), k = easeBoth(t);
  cam.state.logD = cam.goal.logD = glide.from + (glide.to - glide.from) * k;
  if (t >= 1) glide = null;
}

// keys (§8.1, §8.5): the stage is an application region with a roving focus over its marks, nearest the Earth first
function focusable() {
  const earthPos = state.bodies.get('399')?.pos || [0, 0, 0];
  const far = (p) => sky.length(sky.sub(p, earthPos));
  const order = (m) => m.kind === 'body' ? far(state.bodies.get(m.id).pos) + 1
    : m.kind === 'link' ? far(m.link.end || m.link.site.pos) + 2
      : m.kind === 'ring' ? m.order
        : m.kind === 'orbit' ? far(m.path[0]) * 0.999
          : m.kind === 'history' ? far(state.bodies.get(m.id)?.pos || [0, 0, 0]) + 3 : Infinity;
  const inside = (x, y) => x > 0 && y > 0 && x < view.W && y < view.H;
  return state.marks.filter((m) => (m.kind === 'body' ? m.id && inside(m.hx, m.hy) : ['link', 'ring', 'orbit', 'history'].includes(m.kind) && inside(m.x, m.y)))
    .sort((a, b) => order(a) - order(b));
}
function moveFocus(step) {
  const list = focusable();
  if (!list.length) return;
  const i = list.findIndex((m) => m.key === state.focusKey);
  const m = list[(i + step + list.length) % list.length];
  state.focusKey = m.key; state.focus = 0;
  hoverMark(m);
  announce(m.kind === 'body' ? `${m.name}${m.value ? `, ${m.value}` : ''}` : m.info?.title || m.name);
}
const held = new Set();
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  const onStage = document.activeElement === stage;
  if (k === '+' || k === '=') cam.zoomBy(1 / 1.25);
  else if (k === '-' || k === '_') cam.zoomBy(1.25);
  else if (k === 'PageUp') cam.zoomBy(1 / 3);
  else if (k === 'PageDown') cam.zoomBy(3);
  else if (k.startsWith('Arrow') && (onStage || document.activeElement === document.body)) held.add(k);
  else if (k === ']') { onStage ? moveFocus(1) : cycle(1); }
  else if (k === '[') { onStage ? moveFocus(-1) : cycle(-1); }
  else if ((k === 'Enter' || k === ' ') && onStage && state.focusKey) hold(state.marks.find((m) => m.key === state.focusKey), e.shiftKey);
  else if (k === 'Escape') { release(); rollover.hide(true); state.focusKey = null; }
  else if (k === 'Home' || k === '0') home();
  else return;
  stopTour();
  glide = null;
  e.preventDefault();
});
addEventListener('keyup', (e) => held.delete(e.key));
function arrows(dt) { // 5° a press, held = continuous
  const a = (5 * Math.PI / 180) * (dt / 120);
  if (held.has('ArrowLeft')) cam.turn(a, 0);
  if (held.has('ArrowRight')) cam.turn(-a, 0);
  if (held.has('ArrowUp')) cam.turn(0, a);
  if (held.has('ArrowDown')) cam.turn(0, -a);
}
stage.addEventListener('blur', () => { state.focusKey = null; rollover.hide(); });
function cycle(step) {
  const order = [...PLANETS, '301', ...[...state.bodies.values()].filter((b) => b.kind === 'craft').map((b) => b.id)].filter((id) => state.bodies.get(id));
  select(order[(order.indexOf(state.sel || state.centre) + step + order.length) % order.length]);
}
const announce = (text) => { $('live').textContent = text; };

// ------------------------------------------------------------------ wall mode: a slow tour by flight, 40 s at each (§10.3.8)
let tourAt = 0, tourOn = isWall(), tourT = 0;
function tour(t) {
  if (!tourOn || !isWall() || !state.bodies.size) return;
  if (t - tourT < 40000 && tourT) return;
  tourT = t;
  const id = TOUR[tourAt % TOUR.length];
  tourAt++;
  if (state.bodies.get(id)) { select(id); state.sel = null; renderInspector(true); layout(); }
}
function stopTour() { tourOn = false; }

// ------------------------------------------------------------------ the address: #c=<Horizons id>&d=<km>&yaw=<deg>&pitch=<deg>
function writeHash() {
  const q = new URLSearchParams();
  if (state.sel) q.set('c', state.sel);
  history.replaceState(null, '', q.toString() ? `#${q}` : location.pathname + location.search);
}
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.get('yaw')) cam.state.yaw = cam.goal.yaw = Number(q.get('yaw')) * Math.PI / 180;
  if (q.get('pitch')) cam.state.pitch = cam.goal.pitch = Number(q.get('pitch')) * Math.PI / 180;
  const earthPos = state.bodies.get('399')?.pos;
  const over = q.get('over') || (!q.get('c') && !q.get('yaw') && busiestSite());
  const site = over && earthPos && sitePositions(Date.now() / 1000, earthPos).find((s) => s.name === over || s.friendlyName.toLowerCase() === String(over).toLowerCase());
  if (site) { const dir = sky.sub(site.pos, earthPos), r = sky.length(dir); cam.state.yaw = cam.goal.yaw = Math.atan2(dir[1], dir[0]); cam.state.pitch = cam.goal.pitch = Math.asin(dir[2] / r); }
  const c = q.get('c');
  if (c && state.bodies.get(c)) {
    state.sel = c; state.centre = c; state.lastCentre = c;
    const pos = () => state.bodies.get(c)?.pos || [0, 0, 0];
    cam.target = pos;
    cam.state.logD = cam.goal.logD = Math.log10(q.get('d') ? Number(q.get('d')) : arrival(c));
  } else cam.state.logD = cam.goal.logD = Math.log10(q.get('d') ? Number(q.get('d')) : homeDistance());
  renderInspector(true);
  layout();
}
function busiestSite() {
  const count = {};
  for (const l of state.links) count[l.site.name] = (count[l.site.name] || 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ------------------------------------------------------------------ the docs drawer (§9.4)
let registry = null;
fetch('../sources.json').then((r) => r.json()).then((j) => { registry = j; }).catch(() => {});
const docs = makeDrawer(() => {
  const now = Date.now() / 1000, f = freshness(now);
  const lines = (registry?.sources || []).filter((l) => l.pages.includes('solar-system'));
  const heard = { 'dsn-now': f.dsn, horizons: f.positions, 'dsn-config': f.sites };
  const sample = (svg) => `<svg class="sample" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  const ink = 'var(--h-ink)', faint = 'var(--h-faint)', live = 'var(--h-live)', dim = 'var(--h-dim)';
  return `<h2 id="docs-what">The solar system, from the planet out to Voyager 1</h2>
  <p>Every body at its real position now and at its true size, in one frame, with the Deep Space Network’s live links drawn at the speed of light. One continuous zoom from a few thousand kilometres above the Earth out past Voyager 1.</p>
  <h3 id="docs-read">How to read it</h3>
  <ul>
  <li>${sample(`<circle cx="12" cy="12" r="5" fill="none" stroke="${ink}" stroke-width="1.25"/>`)}A planet, the Moon or the Sun too small to see. The ring is a marker, not the body. Closer in, the body itself: lit by the Sun, its night side faint.</li>
  <li>${sample(`<rect x="8.5" y="8.5" width="7" height="7" fill="none" stroke="${ink}" stroke-width="1.25"/>`)}A spacecraft.</li>
  <li>${sample(`<line x1="2" y1="20" x2="22" y2="4" stroke="${live}"/><circle cx="12" cy="12" r="2.5" fill="${live}"/>`)}A link: a dish talking to a craft. Each bead is a signal moving at the speed of light, to scale. When DSN Now is stale the beads stop and the line goes dashed.</li>
  <li>${sample(`<circle cx="12" cy="12" r="10" fill="none" stroke="${faint}" stroke-dasharray="1 3"/>`)}A light-time ring round the Earth: 1 light-second, 1 and 10 light-minutes, 1 and 10 light-hours, 1 light-day.</li>
  <li>${sample(`<ellipse cx="12" cy="12" rx="10" ry="6" fill="none" stroke="${faint}"/>`)}An orbit: each planet’s osculating ellipse, worked out here from Horizons’ position and velocity for it now. It is the path the planet would follow if only the Sun pulled on it.</li>
  <li>${sample(`<path d="M8 8l8 8M16 8l-8 8" stroke="${dim}"/>`)}History: where each Voyager left the heliosphere, on its path since its last planet flyby, computed back from its orbit now.</li>
  <li>${sample(`<circle cx="12" cy="12" r="5.5" fill="none" stroke="${dim}"/>`)}In the list of bodies, a ring marks the body nearest the line of sight: the least angle between the ray through the middle of the view and the body’s disc. Turn the view and it follows what you face.</li>
  <li>${sample(`<circle cx="12" cy="12" r="2" fill="${dim}"/>`)}A dot marks the body nearest the camera, measured to its surface. One body that is both carries the dot inside the ring.</li>
  <li>${sample(`<rect x="11" y="11" width="2" height="2" fill="${faint}"/><rect x="4" y="6" width="1" height="1" fill="${faint}"/><rect x="18" y="16" width="1.6" height="1.6" fill="${faint}"/>`)}A star brighter than magnitude 5, at its true direction, in three sizes by brightness.</li>
  </ul>
  <h3 id="docs-sources">Sources</h3>
  <table><tr><th>Source</th><th>Gives</th><th>Asked</th><th>Last heard</th></tr>
  ${lines.map((l) => `<tr><td>${esc(l.credit.text)}</td><td>${esc(l.name)}</td><td>${l.kind === 'polled' ? `by the site’s job, at most every ${Math.round(l.cadence / 60)} min` : 'by your browser'}</td><td>${esc(heard[l.id]?.words || '—')}</td></tr>`).join('')}
  <tr><td>Yale Bright Star Catalogue (5th ed.)</td><td>the stars</td><td>kept on this site</td><td>—</td></tr>
  <tr><td>NASA Earth Observatory</td><td>the Earth’s pictures: Blue Marble Next Generation (December) and Black Marble (2016)</td><td>kept on this site; the finer pair read only when the view first needs it</td><td>${esc(typeof state.maps === 'number' ? `${state.maps} × ${state.maps / 2} px` : state.maps || '—')}</td></tr>
  <tr><td>Natural Earth via world-atlas</td><td>coastlines at 1:110m, 1:50m and 1:10m</td><td>kept on this site; each read only when the view first needs it</td><td>${esc(state.coast || '—')}</td></tr></table>
  <h3 id="docs-method">Method and limits</h3>
  <p><b>One frame.</b> Centred on the Sun, the ecliptic and equinox of J2000, in kilometres, kept in double precision and taken from the camera before drawing, so nothing jitters at Voyager’s distance. The zoom is logarithmic; the coordinates are linear.</p>
  <p><b>Positions.</b> JPL Horizons tables, hourly, asked once an hour by this site’s job for every visitor and interpolated here. Nothing is extrapolated: a body outside its table is not drawn, and the list says so.</p>
  <p><b>The Earth.</b> The WGS84 ellipsoid, turning at its real rate (GMST, IAU 1982 precession); nutation and UT1 are left out, under a kilometre on the ground.</p>
  <p><b>The Earth’s pictures.</b> The day side is NASA’s Blue Marble Next Generation for December, a month of cloud-free MODIS views from 2004, with its relief shading. Only its lightness is used, toned into the page’s colours like a sepia print: at night from a low amber for the oceans to the ink for snow and ice; by day as a grey wash on paper. The night side carries the city lights of NASA’s Black Marble, the best cloud-free nights of 2016, faintly. Both are pictures of a season, not of today: the clouds, snow and lights are not live. Natural Earth’s coastline is drawn over them as a hairline.</p>
  <p><b>Links.</b> From DSN Now: each dish, its target, band and rate. A link’s line ends where the craft was when the signal now arriving left it, where Horizons’ table reaches back that far, and otherwise where it is now. A craft Horizons does not know is placed by its dish’s pointing (whole degrees) and the DSN’s range (3 figures), and says so.</p>
  <p><b>Saturn’s rings</b> are drawn from the C ring’s inner edge to the A ring’s outer edge, in Saturn’s equator; they cast no shadow here.</p>
  <p><b>Not shown yet:</b> the Sun’s own images, the solar wind and the satellites near the Earth. Every body but the Earth is a plain lit sphere.</p>
  <h3 id="docs-keys">Keys and gestures</h3>
  <ul><li>Point to learn, click or tap twice to hold, drag to turn, scroll or pinch to zoom.</li>
  <li>Click a body, on the stage or in the list, to fly to it. <kbd>Shift</kbd>-click to turn the camera to it where it stands, without moving; on a touch screen, press and hold the body for half a second. A scroll after turning goes towards it.</li>
  <li><kbd>Tab</kbd> to the stage, then <kbd>[</kbd> and <kbd>]</kbd> step through the marks nearest the Earth first (bodies, links, orbits, light-time rings), <kbd>Enter</kbd> holds one and flies there, <kbd>Shift</kbd>+<kbd>Enter</kbd> turns to it, <kbd>Esc</kbd> lets go.</li>
  <li>On a phone, swipe the sheet’s top sideways for the next or the previous body.</li>
  <li>Arrows turn, <kbd>+</kbd> and <kbd>−</kbd> zoom, <kbd>PageUp</kbd> and <kbd>PageDown</kbd> zoom by three. <kbd>Home</kbd> or <kbd>0</kbd> goes home. Double-click or double-tap empty space to come closer; with <kbd>Shift</kbd>, to go out. Two fingers moving up or down tilt the view.</li>
  <li><kbd>c</kbd> puts the caption away; <kbd>?</kbd> opens this. Add <kbd>?wall=1</kbd> to the address for a slow tour.</li></ul>
  <h3 id="docs-credits">Credits</h3>
  <p class="dim">${$('credits').innerHTML}</p>
  <h3 id="docs-pages">The other pages</h3>
  <ul><li><a href="../dsn/">The Deep Space Network, every dish, now</a></li><li><a href="../weather-above/">The weather above the weather</a></li><li><a href="../internet-weather/">The internet weather</a></li></ul>`;
}, { onToggle: (open) => $('docsButton').setAttribute('aria-expanded', String(open)) });

// ------------------------------------------------------------------ the bar, then start
async function loadOpenBridge() {
  for (const path of ['components/top-bar/top-bar.js']) {
    try { await import(`${OB}${path}`); } catch (error) { state.obError = error.message; }
  }
}
$('topbar').addEventListener('menu-button-clicked', () => {
  if (isPhone()) setSheet(sheetStop === 'peek' ? 'half' : 'peek');
  else setIndex(!indexOpen);
});
$('topbar').addEventListener('dimming-button-clicked', () => {
  const next = PALETTES[(PALETTES.indexOf(document.documentElement.dataset.obcTheme) + 1) % PALETTES.length];
  palette(next);
  readTokens(); paint();
});
$('docsButton').addEventListener('click', () => docs.toggle());

let lastTick = performance.now();
function tick(t) {
  const dt = Math.min(100, t - lastTick);
  lastTick = t;
  arrows(dt);
  sheetLoop(dt);
  requestAnimationFrame(tick);
}
async function start() {
  palette();
  readTokens();
  paint();
  resize();
  layout();
  loadOpenBridge();
  loadCoast(110);
  loadMap(2048);
  loadStars();
  await loadAll();
  const now = Date.now() / 1000;
  state.bodies = placeBodies(now);
  state.links = makeLinks(now, state.bodies.get('399')?.pos);
  readHash();
  addEventListener('hashchange', readHash);
  requestAnimationFrame(frame);
  requestAnimationFrame(tick);
  const second = () => {
    renderIndex(); renderInspector();
    $('clock').textContent = `${utc(Date.now() / 1000)}`;
    const v1 = state.bodies.get('-31'), e = state.bodies.get('399');
    const fact = state.sel && state.bodies.get(state.sel) && state.sel !== '399' ? state.bodies.get(state.sel) : v1;
    document.title = fact && e ? `${fact.name} · ${sky.lightTime(sky.length(sky.sub(fact.pos, e.pos)) / sky.C)} · the solar system` : 'The solar system';
  };
  second();
  setInterval(second, 1000);
  setInterval(loadAll, 5 * 60 * 1000); // the job's files, not the sources: they change every 8 minutes at most
  addEventListener('load', () => { readTokens(); paint(); });
}
start();
