// The ground: the map every layer draws on. three.js, orthographic camera.
//
//   surface  a lon/lat grid projected through the projector. Its shader
//            colours sea and land from a land mask (Natural Earth, drawn once
//            into an equirectangular texture) and lightens the sunlit side
//            through a soft twilight, with no line at the terminator. The
//            sun's position comes from the clock (sun.js); setTime() moves it.
//            A second mask, set by a layer through shade(), sinks hurt
//            countries toward darkness: lightness only. Absence is hatched
//            on the land (setVeil): a hatched outline along the coasts while
//            a layer is stale or not yet heard; while it is dead the coasts
//            stay hatched and all the land beneath them is hatched more
//            quietly, at one angle per layer, as on the freshness line. The
//            hatching is the house's: 1 CSS px lines on a 5 CSS px pitch.
//            The page sets one layer's veil at a time (main.js). A veil and
//            a country's shade change by fading, never in one frame.
//   coast    hairline segments, from the same Natural Earth land.
//   weather  an empty group where layer renderers add their marks.
//
// No borders: a country's outline appears only while a layer speaks about
// it, drawn by that layer into the weather group. No submarine cables: the usual source, TeleGeography's
// map, is for subscribers only, so cables are left out until an open source
// is found (see README.md).
//
// The page renders on demand, never in a loop: when the clock moves the sun,
// when the window changes size, when a layer asks. The camera is fitted to
// the map and never moves by itself.

import * as THREE from 'three';
import { geoEquirectangular, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import { subsolarPoint, unitVector } from './sun.js';
import { ground as colours, accent, ink, rgb } from './palette.js';
import { surfaceGrid, coastSegments } from './geometry.js';

export const LAND_URL = '../vendor/world-atlas@2.0.2/land-50m.json';

const GRID_STEP = 1; // degrees per cell of the surface grid
const DENSIFY = 1; // degrees: longer coast segments are subdivided

const vertexShader = /* glsl */ `
  attribute vec2 lonlat;
  varying vec2 vLonLat;
  void main() {
    vLonLat = lonlat;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uLand;
  uniform vec3 uSun;
  uniform vec3 uSea;
  uniform vec3 uLandColour;
  uniform float uDayLift;
  uniform sampler2D uShade;
  uniform sampler2D uShadeWas; // the shade before the last change, fading out as uShadeMix goes to 1
  uniform float uShadeMix;
  uniform float uPixelRatio;
  uniform vec3 uDim;
  uniform vec4 uVeil; // per layer: 0 heard, 1 stale or waiting, 2 dead, and between while it fades
  uniform float uVeilLift;
  varying vec2 vLonLat;

  // One-pixel hatching lines every five pixels (CSS pixels), at an angle, fixed to the screen.
  float hatch(float angle) {
    float u = dot(gl_FragCoord.xy / uPixelRatio, vec2(cos(angle), sin(angle)));
    return 1.0 - step(1.0, mod(u, 5.0));
  }

  // Stale: the coastal band. Dead: the band, and beneath it the whole land at under half its strength,
  // so a silent layer reads as absence without weighing on every continent.
  float cover(float level, float land, float band) {
    return max(1.6 * band * min(level, 1.0), 0.45 * land * clamp(level - 1.0, 0.0, 1.0));
  }

  void main() {
    vec2 uv = vec2((vLonLat.x + 180.0) / 360.0, (vLonLat.y + 90.0) / 180.0);
    float land = texture2D(uLand, uv).r;
    vec3 colour = mix(uSea, uLandColour, land);
    float shade = mix(texture2D(uShadeWas, uv).r, texture2D(uShade, uv).r, uShadeMix);
    colour = mix(colour, uDim, shade * land);

    // The land's edge: within six pixels of a coast, on the land side.
    vec2 e = 6.0 * fwidth(uv);
    float edge = abs(land - texture2D(uLand, uv + vec2(e.x, 0.0)).r) + abs(land - texture2D(uLand, uv - vec2(e.x, 0.0)).r)
               + abs(land - texture2D(uLand, uv + vec2(0.0, e.y)).r) + abs(land - texture2D(uLand, uv - vec2(0.0, e.y)).r);
    float band = clamp(edge, 0.0, 1.0) * land;
    float veil = max(max(cover(uVeil.x, land, band) * hatch(2.356), cover(uVeil.y, land, band) * hatch(0.785)),
                     max(cover(uVeil.z, land, band) * hatch(0.0), cover(uVeil.w, land, band) * hatch(1.571)));
    colour += uVeilLift * veil;

    float lon = radians(vLonLat.x);
    float lat = radians(vLonLat.y);
    vec3 here = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
    float s = dot(here, uSun); // sine of the sun's elevation

    // Lighter in daylight, a soft gradient from -18 degrees (night) to the sun 7 degrees up.
    colour += uDayLift * smoothstep(-0.309, 0.122, s);

    // A fixed, per-pixel dither so the slow gradients do not band. It does not move.
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    colour += (n - 0.5) / 255.0;

    gl_FragColor = vec4(colour, 1.0);
  }
`;

/** A lon/lat grid, projected, with lon/lat kept as an attribute for the shader. */
function buildSurface(projector) {
  const { position, lonlat, index } = surfaceGrid(projector, GRID_STEP);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('lonlat', new THREE.BufferAttribute(lonlat, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/** Coast hairlines from lon/lat lines (cut edges at the antimeridian and pole left out). */
function buildCoast(lines, projector) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(coastSegments(lines, projector, DENSIFY), 3));
  return geometry;
}

/** Shapes drawn into an equirectangular mask, each at its amount 0..1 of white, on black. */
function equirectangularMask(shapes, width) {
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2])
    .precision(0.1);
  const path = geoPath(projection, ctx);
  for (const { shape, amount } of shapes) {
    const v = Math.round(255 * Math.max(0, Math.min(1, amount)));
    ctx.beginPath();
    path(shape);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fill();
  }
  return canvas;
}

function maskTexture(source, renderer) {
  const texture = new THREE.CanvasTexture(source);
  texture.colorSpace = THREE.NoColorSpace; // a mask, not a colour
  texture.wrapS = THREE.RepeatWrapping; // longitude wraps
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.needsUpdate = true;
  return texture;
}

/**
 * @param canvas     the <canvas> to draw into (sized by CSS)
 * @param projector  from projection.js
 * @param padding    (width, height) => { top, right, bottom, left } in CSS px kept clear for type
 */
export function createGround({ canvas, projector, padding = () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0); // the page's own background shows around the map
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  camera.position.set(0, 0, 5);

  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;

  const uniforms = {
    uLand: { value: blank },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uSea: { value: new THREE.Vector3(...rgb(colours.sea)) },
    uLandColour: { value: new THREE.Vector3(...rgb(colours.land)) },
    uDayLift: { value: colours.dayLift },
    uShade: { value: blank },
    uShadeWas: { value: blank },
    uShadeMix: { value: 1 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uDim: { value: new THREE.Vector3(...rgb(colours.dim)) },
    uVeil: { value: new THREE.Vector4(0, 0, 0, 0) },
    uVeilLift: { value: colours.veilLift },
  };
  const surface = new THREE.Mesh(
    buildSurface(projector),
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false }),
  );
  surface.renderOrder = 0;
  scene.add(surface);

  let coastLines = [];
  const coast = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: colours.coast, depthTest: false, depthWrite: false }),
  );
  coast.renderOrder = 1;
  scene.add(coast);

  const weather = new THREE.Group();
  weather.renderOrder = 2;
  scene.add(weather);

  let view = { scale: 1, left: 0, top: 0, width: 0, height: 0 };
  let sun = subsolarPoint(Date.now());
  const layoutListeners = new Set();
  let pending = false;

  function render() {
    pending = false;
    renderer.render(scene, camera);
  }

  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render);
  }

  // The camera never moves by itself. Where the map is wider than the stage (a phone, where it is
  // fitted to a height), a hand may pan it sideways; pan is the offset in CSS px from centred.
  let pan = 0;
  let panMax = 0;

  function fit() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const b = projector.bounds;
    const pad = padding(width, height);
    const availW = Math.max(1, width - pad.left - pad.right);
    const availH = Math.max(1, height - pad.top - pad.bottom);
    const fitted = Math.min(availW / (b.maxX - b.minX), availH / (b.maxY - b.minY));
    const scale = pad.height ? Math.max(fitted, pad.height / (b.maxY - b.minY)) : fitted;
    panMax = Math.max(0, ((b.maxX - b.minX) * scale - width) / 2);
    pan = Math.max(-panMax, Math.min(panMax, pan));
    const centreX = pad.left + availW / 2 + pan;
    const centreY = pad.top + availH / 2;
    camera.left = (b.minX + b.maxX) / 2 - centreX / scale;
    camera.right = camera.left + width / scale;
    camera.top = (b.minY + b.maxY) / 2 + centreY / scale;
    camera.bottom = camera.top - height / scale;
    camera.updateProjectionMatrix();
    view = { scale, left: camera.left, top: camera.top, width, height, pannable: panMax > 0 };
    for (const fn of layoutListeners) fn();
    requestRender();
  }

  /** Pan by dx CSS px (a hand's drag); clamped so the map's edge never leaves the stage's. */
  function panBy(dx) {
    if (!panMax) return false;
    const before = pan;
    pan = Math.max(-panMax, Math.min(panMax, pan + dx));
    if (pan !== before) fit();
    return pan !== before;
  }

  /** The place (lon, lat) under a screen point, or null off the map. */
  function fromScreen(x, y) {
    const wx = view.left + x / view.scale;
    const wy = view.top - y / view.scale;
    const place = projector.invert(wx, wy);
    if (!place || Math.abs(place[0]) > 180 || Math.abs(place[1]) > 90) return null;
    const back = projector.project(place[0], place[1]);
    return Math.hypot(back[0] - wx, back[1] - wy) < 1e-6 ? place : null;
  }

  new ResizeObserver(fit).observe(canvas);

  /** Screen position (CSS px, from the canvas's top left) of a place. */
  function toScreen(lon, lat) {
    const p = projector.project(lon, lat);
    return [(p[0] - view.left) * view.scale, (view.top - p[1]) * view.scale];
  }

  function setTime(ms) {
    sun = subsolarPoint(ms);
    uniforms.uSun.value.set(...unitVector(sun.lon, sun.lat));
    for (const fn of layoutListeners) fn();
    requestRender();
  }

  async function loadLand(url = LAND_URL) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`land data: HTTP ${response.status}`);
    const topology = await response.json();
    const land = feature(topology, topology.objects.land);
    coastLines = mesh(topology, topology.objects.land).coordinates;
    const width = Math.min(4096, renderer.capabilities.maxTextureSize);
    uniforms.uLand.value = maskTexture(equirectangularMask([{ shape: land, amount: 1 }], width), renderer);
    coast.geometry.dispose();
    coast.geometry = buildCoast(coastLines, projector);
    requestRender();
  }

  // A change of state or amount fades over one of the house's durations (0 with reduced motion):
  // fn(t) is called with t from 0 to 1 on the house's symmetrical curve, a frame at a time.
  const duration = (token) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token)) || 0;
  const both = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  function fade(token, fn) {
    const ms = duration(token);
    const start = performance.now();
    const step = (now) => {
      const t = ms > 0 ? Math.min(1, (now - start) / ms) : 1;
      fn(both(t));
      requestRender();
      if (t < 1) requestAnimationFrame(step);
    };
    step(start);
  }

  /** Sink places toward the dim tone: [{ shape (GeoJSON), amount 0..1 }]; [] clears. The change swells over --d-swell. */
  let shadeFade = 0;
  function shade(shapes) {
    const was = uniforms.uShadeWas.value;
    if (was !== blank && was !== uniforms.uShade.value) was.dispose();
    uniforms.uShadeWas.value = uniforms.uShade.value;
    uniforms.uShade.value = shapes.length ? maskTexture(equirectangularMask(shapes, 2048), renderer) : blank;
    const mine = ++shadeFade;
    fade('--d-swell', (t) => mine === shadeFade && (uniforms.uShadeMix.value = t));
  }

  /** How absent the layer in a slot (0..3, the page's layer order) is: 0 heard, 1 stale or waiting, 2 dead. It fades over --d-move. */
  const veilTo = [0, 0, 0, 0];
  const veilFades = [0, 0, 0, 0];
  function setVeil(slot, level) {
    if (slot > 3 || veilTo[slot] === level) return;
    veilTo[slot] = level;
    const v = uniforms.uVeil.value;
    const from = v.getComponent(slot);
    const mine = ++veilFades[slot];
    fade('--d-move', (t) => mine === veilFades[slot] && v.setComponent(slot, from + (level - from) * t));
  }

  /** A place's outline as hairlines in the weather group, in an accent ('warm' or 'cool') or in ink for focus ('ink'). Returns it with dispose() and dashed(on). */
  function outline(rings, tone) {
    const colour = accent[tone] ?? ink.text;
    const geometry = buildCoast(rings, projector);
    const solid = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false });
    const line = new THREE.LineSegments(geometry, solid);
    let dashes = null; // the stale form: 2 px on, 3 px off, kept in pixels as the layout changes
    const size = () => dashes && Object.assign(dashes, { dashSize: 2 / view.scale, gapSize: 3 / view.scale });
    const off = () => layoutListeners.delete(size);
    line.renderOrder = 3;
    line.dashed = (on) => {
      if (on && !dashes) {
        line.computeLineDistances();
        dashes = new THREE.LineDashedMaterial({ color: colour, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false });
        size();
        layoutListeners.add(size);
      }
      line.material = on ? dashes : solid;
      requestRender();
    };
    line.dispose = () => {
      line.removeFromParent();
      geometry.dispose();
      solid.dispose();
      dashes?.dispose();
      off();
      requestRender();
    };
    weather.add(line);
    requestRender();
    return line;
  }

  /** The seam for the globe: rebuild everything from lon/lat through another projector. */
  function setProjector(next) {
    projector = next;
    surface.geometry.dispose();
    surface.geometry = buildSurface(projector);
    coast.geometry.dispose();
    coast.geometry = buildCoast(coastLines, projector);
    fit();
  }

  fit();
  setTime(Date.now());

  return {
    loadLand,
    shade,
    setVeil,
    outline,
    setTime,
    setProjector,
    panBy,
    fromScreen,
    requestRender,
    toScreen,
    onLayout(fn) {
      layoutListeners.add(fn);
      return () => layoutListeners.delete(fn);
    },
    get projector() {
      return projector;
    },
    get sun() {
      return sun;
    },
    get view() {
      return view;
    },
    /** Where layer renderers add their objects (built from lon/lat through ground.projector). */
    weather,
    renderer,
    scene,
    camera,
  };
}
