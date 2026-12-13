// main.js: the solar system in one frame, from above the Earth out past Voyager 1.
//
// Positions are kept in float64 here, in Horizons' frame (km). Every frame the
// camera's own position is taken from each of them before they reach the GPU,
// so the GPU only ever sees offsets from the camera: nothing jitters at
// Voyager's distance. The depth buffer is logarithmic.

import * as THREE from 'three';
import { feature } from 'topojson-client';
import * as sky from './sky.js';

// The job's files: the data branch, which raw.githubusercontent.com serves to
// any origin. On the bench, the samples beside the job: './job/samples/'.
const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/solar-system/';
const LAND = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json';
const OB = 'https://cdn.jsdelivr.net/npm/@oicl/openbridge-webcomponents@1.0.1/dist/';

// Mean radii, km (IAU WG on cartographic coordinates, 2015); the Earth is drawn as the WGS84 ellipsoid.
const RADII = { 10: 695700, 199: 2439.4, 299: 6051.8, 399: 6371.0, 301: 1737.4, 499: 3389.5, 599: 69911, 699: 58232, 799: 25362, 899: 24622 };
const PLANETS = ['10', '199', '299', '399', '499', '599', '699', '799', '899'];
const FOV = 40;
const MIN_ALTITUDE = { 399: 2000 }; // a few thousand km above the Earth
const MAX_DISTANCE = 4e11; // km, about 2,700 AU
const FRESH = { dsn: 30 * 60, positions: 2 * 3600, sites: 2 * 86400 };

const $ = (id) => document.getElementById(id);
const state = { data: {}, failed: {}, centre: '399', d: 20000, yaw: 0, pitch: 0.3, bodies: new Map(), links: [], hits: [] };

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

/** Every body we can place at time t, by id; and the ones we cannot, with why. */
function placeBodies(t) {
  const bodies = new Map();
  const positions = state.data.positions?.bodies || {};
  const earth = positions['399'] ? sky.positionAt(positions['399'].states, t) : null;
  if (earth) bodies.set('10', { id: '10', name: 'Sun', pos: [0, 0, 0], radius: RADII[10], kind: 'sun', by: 'the frame’s centre' });
  for (const [id, body] of Object.entries(positions)) {
    const pos = sky.positionAt(body.states, t);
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
        if (bodies.get(id)?.pos || !site || !(target.downRange > 0) || dish.el >= 90) continue;
        if (!dish.signals.some((s) => s.active && s.id === target.id)) continue;
        const fixed = sky.add(sky.geodetic(site.lat, site.lon), sky.scale(sky.pointing(site.lat, site.lon, dish.az, dish.el), target.downRange));
        bodies.set(id, { id, name: craftName(target.name), pos: sky.add(earth, sky.apply(M, fixed)), radius: 0, kind: 'craft', by: 'its dish’s pointing (whole degrees) and the DSN’s range (3 figures), approximate' });
      }
    }
  }
  return bodies;
}

function siteMap() {
  return Object.fromEntries((state.data.sites?.sites || []).map((s) => [s.name, s]));
}
function craftName(code) {
  return state.data.sites?.spacecraft?.[code.toLowerCase()] || code;
}

/** Where each DSN complex is at time t, in the frame. */
function sitePositions(t, earth) {
  const M = sky.earthMatrix(t);
  return Object.values(siteMap()).map((s) => ({ ...s, pos: sky.add(earth, sky.apply(M, sky.geodetic(s.lat, s.lon))) }));
}

/** The active links: one per dish and craft, with each direction's band and rate. */
function makeLinks(t, earth) {
  const dsn = state.data.dsn;
  if (!dsn || !earth) return [];
  const sites = Object.fromEntries(sitePositions(t, earth).map((s) => [s.name, s]));
  const then = dsn.time / 1000;
  const thenEarth = sky.positionAt(state.data.positions?.bodies?.['399']?.states, then);
  const Mthen = sky.earthMatrix(then);
  const links = [];
  for (const dish of dsn.dishes) {
    const site = sites[dish.station];
    if (!site) continue;
    for (const target of dish.targets) {
      const signals = dish.signals.filter((s) => s.active && s.id === target.id);
      if (!signals.length) continue;
      const craft = state.bodies.get(String(target.id));
      const link = { dish: dish.name, site, target, signals, craft, name: craft?.name || craftName(target.name) };
      if (craft?.pos) {
        link.length = sky.length(sky.sub(craft.pos, site.pos));
        link.oneWay = link.length / sky.C;
        link.oneWayBy = 'geometry';
        // does the dish point where Horizons says the craft is? (at the DSN file's own time)
        const body = state.data.positions?.bodies?.[String(target.id)];
        const craftThen = body && sky.positionAt(body.states, then);
        if (craftThen && thenEarth && dish.el < 90) {
          const siteThen = sky.add(thenEarth, sky.apply(Mthen, sky.geodetic(site.lat, site.lon)));
          const want = sky.sub(craftThen, siteThen);
          const dir = sky.apply(Mthen, sky.pointing(site.lat, site.lon, dish.az, dish.el));
          const cos = (dir[0] * want[0] + dir[1] * want[1] + dir[2] * want[2]) / sky.length(want);
          link.pointingError = Math.acos(Math.min(1, cos)) * 180 / Math.PI;
        }
      } else if (target.rtlt > 0) {
        link.oneWay = target.rtlt / 2;
        link.oneWayBy = 'DSN';
      }
      links.push(link);
    }
  }
  return links;
}

// ------------------------------------------------------------------ colours, from the OpenBridge tokens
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
  for (const n of ['text', 'dim', 'faint', 'off', 'space', 'earth', 'coast', 'body', 'sun', 'link', 'link-faint', 'caution']) C[n] = token(`--s-${n}`);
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

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1e13);
camera.up.set(0, 0, 1);
const sunLight = new THREE.PointLight(0xffffff, 3, 0, 0);
scene.add(sunLight, new THREE.AmbientLight(0xffffff, 0.12));

const meshes = new Map();
const sphere = new THREE.SphereGeometry(1, 64, 32).rotateX(Math.PI / 2);
const earth = new THREE.Group();
earth.matrixAutoUpdate = false;
const earthBall = new THREE.Mesh(sphere, new THREE.MeshLambertMaterial());
earthBall.scale.set(sky.EARTH_RADII[0], sky.EARTH_RADII[0], sky.EARTH_RADII[1]);
earth.add(earthBall);
scene.add(earth);
const linkLines = new THREE.Group();
scene.add(linkLines);

function meshFor(body) {
  if (body.id === '399') return earth;
  if (!body.radius) return null;
  let mesh = meshes.get(body.id);
  if (!mesh) {
    const material = body.kind === 'sun' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
    mesh = new THREE.Mesh(sphere, material);
    mesh.scale.setScalar(body.radius);
    mesh.userData.kind = body.kind;
    meshes.set(body.id, mesh);
    scene.add(mesh);
  }
  return mesh;
}

function paint() {
  renderer.setClearColor(C.space.color);
  earthBall.material.color.copy(C.earth.color);
  for (const mesh of meshes.values()) mesh.material.color.copy(mesh.userData.kind === 'sun' ? C.sun.color : C.body.color);
  for (const line of linkLines.children) line.material.color.copy(C.link.color);
  if (coast) coast.material.color.copy(C.coast.color);
}

let coast = null;
async function loadCoast() {
  try {
    const topo = await (await fetch(LAND)).json();
    const land = feature(topo, topo.objects.land);
    const points = [];
    for (const f of land.features) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
        points.push(...sky.geodetic(ring[i - 1][1], ring[i - 1][0], 3), ...sky.geodetic(ring[i][1], ring[i][0], 3));
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    coast = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: C.coast.color }));
    earth.add(coast);
    state.coast = 'drawn';
  } catch (error) {
    state.coast = `not drawn: ${error.message}`;
  }
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  overlay.width = Math.round(w * devicePixelRatio);
  overlay.height = Math.round(h * devicePixelRatio);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

// ------------------------------------------------------------------ the camera
function minDistance(id) {
  const body = state.bodies.get(id);
  const r = body?.radius || 0;
  return r + (MIN_ALTITUDE[id] ?? Math.max(r * 0.3, 500));
}
function zoom(factor) {
  state.d = Math.min(MAX_DISTANCE, Math.max(minDistance(state.centre), state.d * factor));
}
function centreOn(id) {
  if (!state.bodies.get(id)?.pos) return;
  state.centre = id;
  zoom(1);
  renderPanels();
}
function viewDirection() {
  const cp = Math.cos(state.pitch);
  return [cp * Math.cos(state.yaw), cp * Math.sin(state.yaw), Math.sin(state.pitch)];
}
/** Turn the view so the camera looks down on a point (in the frame) from above it. */
function lookFrom(dir) {
  const r = sky.length(dir);
  state.yaw = Math.atan2(dir[1], dir[0]);
  state.pitch = Math.asin(dir[2] / r);
}

// ------------------------------------------------------------------ one frame
const PULSE_SPACING = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200, 14400];
const v3 = new THREE.Vector3();

function frame() {
  const now = Date.now() / 1000;
  state.now = now;
  state.bodies = placeBodies(now);
  const earthPos = state.bodies.get('399')?.pos || null;
  state.links = makeLinks(now, earthPos);
  const focus = state.bodies.get(state.centre)?.pos || earthPos || [0, 0, 0];
  const cam = sky.add(focus, sky.scale(viewDirection(), state.d));
  const rel = (p) => sky.sub(p, cam);

  // the camera sits at the origin of what the GPU sees
  const toFocus = rel(focus);
  camera.position.set(0, 0, 0);
  camera.lookAt(toFocus[0], toFocus[1], toFocus[2]);
  const nearest = Math.max(1, state.d - (state.bodies.get(state.centre)?.radius || 0));
  camera.near = Math.max(0.01, nearest * 1e-3);
  camera.far = 1e13;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  // bodies
  for (const mesh of meshes.values()) mesh.visible = false;
  earth.visible = false;
  for (const body of state.bodies.values()) {
    const mesh = body.pos && meshFor(body);
    if (!mesh) continue;
    const p = rel(body.pos);
    if (mesh === earth) {
      const M = sky.earthMatrix(now);
      earth.matrix.set(M[0], M[1], M[2], p[0], M[3], M[4], M[5], p[1], M[6], M[7], M[8], p[2], 0, 0, 0, 1);
      earth.matrixWorldNeedsUpdate = true;
    } else mesh.position.set(p[0], p[1], p[2]);
    mesh.visible = true;
  }
  if (!earthPos) { // no positions at all: the Earth alone, at the camera's focus
    const M = sky.earthMatrix(now), p = rel([0, 0, 0]);
    earth.matrix.set(M[0], M[1], M[2], p[0], M[3], M[4], M[5], p[1], M[6], M[7], M[8], p[2], 0, 0, 0, 1);
    earth.matrixWorldNeedsUpdate = true;
    earth.visible = true;
  }
  const sun = rel([0, 0, 0]);
  sunLight.position.set(sun[0], sun[1], sun[2]);
  sunLight.visible = Boolean(earthPos);

  // links
  while (linkLines.children.length > state.links.length) {
    const line = linkLines.children.pop();
    line.geometry.dispose();
  }
  state.links.forEach((link, i) => {
    let line = linkLines.children[i];
    if (!line) {
      line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: C.link.color, transparent: true, opacity: 0.75 }));
      line.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      line.frustumCulled = false;
      linkLines.add(line);
    }
    line.visible = Boolean(link.craft?.pos);
    if (!line.visible) return;
    const a = rel(link.site.pos), b = rel(link.craft.pos);
    line.geometry.attributes.position.array.set([...a, ...b]);
    line.geometry.attributes.position.needsUpdate = true;
  });

  renderer.render(scene, camera);
  drawOverlay(now, cam, rel);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ the overlay: markers, labels, pulses, the scale
function project(p) {
  v3.set(p[0], p[1], p[2]).applyMatrix4(camera.matrixWorldInverse);
  if (v3.z >= 0) return null; // behind the camera
  const depth = -v3.z;
  v3.applyMatrix4(camera.projectionMatrix);
  const w = overlay.width / devicePixelRatio, h = overlay.height / devicePixelRatio;
  return { x: (v3.x + 1) / 2 * w, y: (1 - v3.y) / 2 * h, depth };
}
const pxPerKm = (depth) => (overlay.height / devicePixelRatio) / 2 / (depth * Math.tan(FOV * Math.PI / 360));

function drawOverlay(now, cam, rel) {
  const dpr = devicePixelRatio, w = overlay.width / dpr, h = overlay.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = '12px "Noto Sans", sans-serif';
  ctx.textBaseline = 'middle';
  const taken = [];
  const free = (x, y, width, lines = 1) => {
    const box = [x - 2, y - 9, x + width + 2, y + 9 + 15 * (lines - 1)];
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false;
    taken.push(box);
    return true;
  };
  const inView = (s) => s && s.x > -20 && s.x < w + 20 && s.y > -20 && s.y < h + 20;
  state.hits = [];

  // bodies: the centre first, then the Earth, Sun, Moon, planets, then craft nearest the Earth first
  const earthPos = state.bodies.get('399')?.pos;
  const order = [...state.bodies.values()].filter((b) => b.pos).sort((a, b) => rank(a) - rank(b));
  function rank(b) {
    if (b.id === state.centre) return -10;
    const first = { 399: -9, 10: -8, 301: -7 }[b.id];
    if (first != null) return first;
    if (b.kind === 'planet') return -6 + Number(b.id) / 1000;
    return earthPos ? sky.length(sky.sub(b.pos, earthPos)) : 0;
  }
  // markers first, each keeping its own place, then the names
  const shown = [];
  for (const body of order) {
    const s = project(rel(body.pos));
    if (!inView(s)) continue;
    const r = body.radius * pxPerKm(s.depth);
    if (r < 3) {
      ctx.strokeStyle = body.kind === 'craft' ? C.link.css : C.text.css;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (body.kind === 'craft') ctx.rect(s.x - 3.5, s.y - 3.5, 7, 7);
      else ctx.arc(s.x, s.y, 5, 0, 2 * Math.PI);
      ctx.stroke();
      taken.push([s.x - 6, s.y - 6, s.x + 6, s.y + 6]);
    }
    state.hits.push({ id: body.id, x: s.x, y: s.y, r: Math.max(r, 10) });
    if (r < Math.min(w, h) * 0.3) shown.push({ body, s, r }); // else the body itself fills the view
  }
  for (const { body, s, r } of shown) {
    const text = body.name;
    const x = s.x + Math.max(r, 5) + 6;
    if (free(x, s.y, ctx.measureText(text).width)) {
      ctx.fillStyle = body.id === state.centre ? C.text.css : C.dim.css;
      ctx.fillText(text, x, s.y);
    }
  }

  // the complexes, when the Earth is large enough to hold them
  if (earthPos) {
    const es = project(rel(earthPos));
    const er = es ? sky.EARTH_RADII[0] * pxPerKm(es.depth) : 0;
    if (er > 30) {
      const active = new Set(state.links.map((l) => l.site.name));
      for (const site of sitePositions(now, earthPos)) {
        const up = sky.sub(site.pos, earthPos), toCam = sky.sub(cam, site.pos);
        if (up[0] * toCam[0] + up[1] * toCam[1] + up[2] * toCam[2] <= 0) continue; // on the far side
        const s = project(rel(site.pos));
        if (!inView(s)) continue;
        const lit = active.has(site.name);
        if (lit) {
          const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 14);
          glow.addColorStop(0, C.link.css);
          glow.addColorStop(1, 'transparent');
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = glow;
          ctx.fillRect(s.x - 14, s.y - 14, 28, 28);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = lit ? C.link.css : C.faint.css;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3, 0, 2 * Math.PI);
        ctx.fill();
        const n = state.links.filter((l) => l.site.name === site.name).length;
        const text = `${site.friendlyName}${n ? ` · ${n} link${n > 1 ? 's' : ''}` : ''}`;
        if (free(s.x + 9, s.y, ctx.measureText(text).width)) {
          ctx.fillStyle = lit ? C.text.css : C.dim.css;
          ctx.fillText(text, s.x + 9, s.y);
        }
      }
    }
  }

  // links: pulses at the speed of light, and a label where the line leaves the view
  for (const link of state.links) {
    if (!link.craft?.pos) continue;
    const from = link.site.pos, to = link.craft.pos;
    const along = sky.sub(to, from), L = sky.length(along), u = sky.scale(along, 1 / L);
    const lt = L / sky.C;
    const spacing = PULSE_SPACING.find((p) => p >= lt / 6) || PULSE_SPACING[PULSE_SPACING.length - 1];
    for (const dir of new Set(link.signals.map((s) => s.dir))) {
      const k0 = Math.ceil((now - lt) / spacing), k1 = Math.floor(now / spacing);
      for (let k = k0; k <= k1 && k - k0 < 12; k++) {
        const travelled = (now - k * spacing) * sky.C;
        const at = dir === 'up' ? sky.add(from, sky.scale(u, travelled)) : sky.add(to, sky.scale(u, -travelled));
        const s = project(rel(at));
        if (!inView(s)) continue;
        const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 7);
        glow.addColorStop(0, C.text.css);
        glow.addColorStop(0.35, C.link.css);
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.fillRect(s.x - 7, s.y - 7, 14, 14);
      }
    }
    // walking out from the dish: the last point still in view, or, if the dish is out of view, where the line comes in
    let spot = null, entered = false;
    for (let i = 0; i <= 80; i++) {
      const f = 10 ** (-12 + 12 * i / 80);
      const s = project(rel(sky.add(from, sky.scale(along, f))));
      const inside = s && s.x > 40 && s.x < w - 40 && s.y > 20 && s.y < h - 30;
      if (inside && i === 0) entered = true;
      if (inside) spot = s;
      if (inside && !entered) break;
    }
    if (!spot) continue;
    const lines = [`${link.dish} → ${link.name}`, linkWords(link)];
    const width = Math.max(...lines.map((t) => ctx.measureText(t).width));
    const x = spot.x + 8 + width < w - 4 ? spot.x + 8 : spot.x - 8 - width; // keep the words inside the view
    if (!free(x, spot.y, width, 2)) continue;
    ctx.fillStyle = C.text.css;
    ctx.fillText(lines[0], x, spot.y);
    ctx.fillStyle = C.dim.css;
    ctx.fillText(lines[1], x, spot.y + 15);
  }

  // the scale bar, at the distance of the centre
  const kmPerPx = 1 / pxPerKm(state.d);
  const bar = sky.scaleBar(kmPerPx, 220);
  $('scaleBar').style.width = `${bar.px.toFixed(1)}px`;
  $('scaleText').textContent = `${bar.text} · light crosses it in ${bar.light}`;
}

function linkWords(link) {
  const dirs = link.signals.map((s) => `${s.dir} ${s.band} ${sky.rate(s.rate)}`).join(', ');
  return `${dirs} · one-way ${sky.lightTime(link.oneWay)}`;
}

// ------------------------------------------------------------------ the panels
function renderPanels() {
  const now = state.now || Date.now() / 1000;
  const earthPos = state.bodies.get('399')?.pos;
  const fromEarth = (b) => (earthPos && b.pos ? sky.length(sky.sub(b.pos, earthPos)) : null);

  // the bodies
  const list = $('bodies');
  list.replaceChildren();
  const groups = [
    ['The Sun and planets', PLANETS.map((id) => state.bodies.get(id)).filter(Boolean)],
    ['The Moon', [state.bodies.get('301')].filter(Boolean)],
    ['Spacecraft', [...state.bodies.values()].filter((b) => b.kind === 'craft').sort((a, b) => (fromEarth(a) ?? 1e99) - (fromEarth(b) ?? 1e99))],
  ];
  for (const [title, bodies] of groups) {
    list.append(li('group', title));
    for (const b of bodies) {
      const item = li(b.id === state.centre ? 'on' : b.pos ? '' : 'absent');
      const d = fromEarth(b);
      item.append(span('', b.name), span('lt', b.id === '399' ? '' : b.pos ? sky.lightTime(d / sky.C) : ''));
      item.append(span('what', !b.pos ? 'no position now: outside Horizons’ table' : b.id === '399' ? 'home' : `${sky.distance(d)}${b.by !== 'JPL Horizons' && b.kind === 'craft' ? ' · placed by dish pointing' : ''}`));
      if (b.pos) item.addEventListener('pointerdown', () => centreOn(b.id)); // the list is rebuilt every second, so act on the press
      list.append(item);
    }
  }
  for (const [id, why] of Object.entries(state.data.positions?.absent || {})) {
    if (state.bodies.get(id)?.pos) continue;
    const code = state.data.dsn?.dishes.flatMap((d) => d.targets).find((t) => String(t.id) === id)?.name;
    const item = li('absent');
    item.append(span('', code ? craftName(code) : id), span('lt', ''), span('what', `not placed: Horizons has no table (${why.toLowerCase()}), and no active link to place it by`));
    list.append(item);
  }

  // the centred body
  const c = state.bodies.get(state.centre);
  $('centreTitle').textContent = c ? c.name : 'Centred';
  const d = c ? fromEarth(c) : null;
  $('centreLight').textContent = c?.id === '399' ? '0 s (home)' : sky.lightTime(d / sky.C);
  const kv = $('centreKv');
  kv.replaceChildren();
  const pair = (k, v) => kv.append(el('dt', k), el('dd', v));
  if (c?.pos) {
    pair('From the Earth', c.id === '399' ? '—' : sky.distance(d));
    pair('From the Sun', c.id === '10' ? '—' : sky.distance(sky.length(c.pos)));
    if (c.radius) pair('Radius', `${c.radius.toLocaleString('en-GB')} km`);
    pair('Placed by', c.by);
  }

  // links
  const links = $('links');
  links.replaceChildren();
  for (const link of state.links) {
    const item = el('li');
    item.append(el('div', `${link.name}`, 'head'));
    item.append(el('div', `${link.site.friendlyName}, ${link.dish} (${state.data.sites?.sites.find((s) => s.name === link.site.name)?.dishes?.[link.dish] || 'dish'})`, 'sub'));
    for (const s of link.signals) item.append(el('div', `${s.dir === 'up' ? 'up to the craft' : 'down to the Earth'} · ${s.band} band · ${sky.rate(s.rate)}`, 'sub'));
    item.append(el('div', `one-way light-time ${sky.lightTime(link.oneWay)}${link.oneWayBy === 'DSN' ? ' (half the DSN’s round trip)' : ''}`, 'sub'));
    item.append(el('div', link.pointingError != null ? `the dish points ${link.pointingError.toFixed(1)}° from where Horizons puts it` : link.craft?.pos ? 'placed by the dish’s own pointing' : 'no position: not drawn', 'sub'));
    item.addEventListener('pointerdown', () => centreOn(String(link.target.id)));
    links.append(item);
  }
  const dsn = state.data.dsn;
  $('linksNote').textContent = !dsn ? 'No DSN Now file: no links are drawn.'
    : `As DSN Now reported at ${clock(dsn.time / 1000)}. Light-time is from the dish to where the craft is now; the DSN’s ranges are rounded to 3 figures, and its pointing to whole degrees.${state.links.length ? '' : ' No dish was carrying a signal.'}`;

  // sources, each with its own freshness
  const rows = [
    source('DSN Now, live state', 'dsn', dsn && dsn.time / 1000, 'state at'),
    source('DSN Now, sites and names', 'sites', state.data.sites && Date.parse(state.data.sites.fetchedAt) / 1000, 'asked at'),
    positionsSource(),
    { cls: state.coast === 'drawn' ? 'fresh' : 'absent', text: 'Coastlines (Natural Earth)', note: state.coast || 'loading' },
  ];
  const ul = $('sources');
  ul.replaceChildren();
  for (const r of rows) {
    const item = el('li', '', `st-${r.cls}`);
    item.append(el('span', r.cls === 'fresh' ? '●' : r.cls === 'stale' ? '◐' : '○', 'ic'), document.createTextNode(`${r.text} `), el('em', r.note));
    ul.append(item);
  }

  function source(text, name, t, word) {
    const file = state.data[name];
    if (!file) return { cls: 'absent', text, note: `absent (${state.failed[name] || 'not loaded'})` };
    const a = now - t;
    const failed = file.ok === false ? ` · the job’s last visit failed (${file.error}); showing the last good state` : '';
    return { cls: a < FRESH[name] && file.ok !== false ? 'fresh' : 'stale', text, note: `${word} ${clock(t)} UTC, ${sky.age(a)}${a < FRESH[name] ? '' : ' · stale'}${failed}` };
  }
  function positionsSource() {
    const file = state.data.positions;
    const text = 'JPL Horizons, positions';
    if (!file) return { cls: 'absent', text, note: `absent (${state.failed.positions || 'not loaded'})` };
    if (!earthPos) return { cls: 'absent', text, note: 'absent now: the job’s table does not reach this hour' };
    const t = Date.parse(file.fetchedAt) / 1000;
    const a = now - t;
    const n = Object.keys(file.bodies || {}).length;
    return { cls: a < FRESH.positions && file.ok !== false ? 'fresh' : 'stale', text, note: `asked at ${clock(t)} UTC, ${sky.age(a)} · ${n} bodies, interpolated to now${a < FRESH.positions ? '' : ' · stale, still within its table'}` };
  }

  // a banner only when something the view depends on is absent
  const banner = $('banner');
  const missing = !earthPos ? 'Positions from JPL Horizons are absent, so nothing is placed but the Earth, alone.' : null;
  banner.hidden = !missing;
  banner.textContent = missing || '';
  $('clock').textContent = `${new Date(now * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

const clock = (t) => new Date(t * 1000).toISOString().slice(11, 16);
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
const li = (cls, text) => el('li', text, cls);
const span = (cls, text) => el('span', text, cls);

// ------------------------------------------------------------------ hands: drag, scroll, pinch, keys, click
const pointers = new Map();
let dragged = 0;
stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragged = 0;
});
stage.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (pointers.size === 1) {
    state.yaw -= (e.clientX - p.x) * 0.005;
    state.pitch = Math.max(-1.55, Math.min(1.55, state.pitch + (e.clientY - p.y) * 0.005));
    dragged += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    const after = Math.hypot(a.x - b.x, a.y - b.y);
    if (before > 0 && after > 0) zoom(before / after);
    dragged += 10;
  }
  p.x = e.clientX; p.y = e.clientY;
});
const release = (e) => {
  if (pointers.size === 1 && dragged < 4) pick(e);
  pointers.delete(e.pointerId);
};
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0015)); }, { passive: false });

function pick(e) {
  const box = stage.getBoundingClientRect();
  const x = e.clientX - box.left, y = e.clientY - box.top;
  let best = null, bestD = 16;
  for (const hit of state.hits) {
    const d = Math.hypot(hit.x - x, hit.y - y) - (hit.r > 16 ? hit.r - 16 : 0);
    if (d < bestD) { best = hit; bestD = d; }
  }
  if (best && best.id !== state.centre) centreOn(best.id);
}

function cycle(step) {
  const order = [...PLANETS, '301', ...[...state.bodies.values()].filter((b) => b.kind === 'craft' && b.pos).map((b) => b.id)].filter((id) => state.bodies.get(id)?.pos);
  const i = order.indexOf(state.centre);
  centreOn(order[(i + step + order.length) % order.length]);
}
addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === '+' || k === '=') zoom(1 / 1.25);
  else if (k === '-' || k === '_') zoom(1.25);
  else if (k === 'PageUp') zoom(1 / 3);
  else if (k === 'PageDown') zoom(3);
  else if (k === 'ArrowLeft') state.yaw += 0.08;
  else if (k === 'ArrowRight') state.yaw -= 0.08;
  else if (k === 'ArrowUp') state.pitch = Math.min(1.55, state.pitch + 0.08);
  else if (k === 'ArrowDown') state.pitch = Math.max(-1.55, state.pitch - 0.08);
  else if (k === ']') cycle(1);
  else if (k === '[') cycle(-1);
  else if (k === 'Home') centreOn('399');
  else return;
  e.preventDefault();
});

// A view can be named in the address: #c=<Horizons id>&d=<km>&yaw=<deg>&pitch=<deg>, or &over=<complex> to look down on a complex.
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.get('c')) state.centre = q.get('c');
  if (q.get('yaw')) state.yaw = Number(q.get('yaw')) * Math.PI / 180;
  if (q.get('pitch')) state.pitch = Number(q.get('pitch')) * Math.PI / 180;
  const over = q.get('over') || (!location.hash && busiestSite());
  const earthPos = state.bodies.get('399')?.pos;
  const site = over && earthPos && sitePositions(Date.now() / 1000, earthPos).find((s) => s.name === over || s.friendlyName.toLowerCase() === String(over).toLowerCase());
  if (site) lookFrom(sky.sub(site.pos, earthPos));
  if (q.get('d')) state.d = Number(q.get('d'));
  zoom(1);
}
function busiestSite() {
  const count = {};
  for (const l of state.links) count[l.site.name] = (count[l.site.name] || 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ------------------------------------------------------------------ OpenBridge, then start
async function loadOpenBridge() {
  for (const path of ['components/top-bar/top-bar.js', 'components/card/card.js']) {
    try { await import(`${OB}${path}/+esm`); } catch (error) { state.obError = error.message; }
  }
}

// the top bar's menu button shows or hides the docked list of bodies
document.getElementById('topbar').addEventListener('menu-button-clicked', () => {
  const open = !document.querySelector('.app').classList.toggle('no-left');
  $('topbar').toggleAttribute('menubuttonactivated', open);
});

async function start() {
  readTokens();
  paint();
  resize();
  loadOpenBridge();
  loadCoast().then(paint);
  await loadAll();
  const now = Date.now() / 1000;
  state.bodies = placeBodies(now);
  state.links = makeLinks(now, state.bodies.get('399')?.pos);
  readHash();
  addEventListener('hashchange', readHash);
  requestAnimationFrame(frame);
  renderPanels();
  setInterval(renderPanels, 1000);
  setInterval(loadAll, 5 * 60 * 1000); // the job's files, not the sources: they change every 8 minutes at most
  addEventListener('load', () => { readTokens(); paint(); });
}
start();
