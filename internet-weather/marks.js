// Marks: the one renderer for streams of small, short-lived lights. Each mark
// appears where it is placed, may fall a few pixels, and fades. Rain is
// streaks that fall; sparks and plucks are soft round lights that stay, each
// sized by what it stands for. Marks live in a ring buffer drawn as one points
// object; the shader does the motion, so a frame costs one uniform. The page
// renders only while marks are alive, at about 30 frames a second. With
// reduced motion, nothing falls: marks appear and fade in place.

import * as THREE from 'three';
import { ink, accent, rgb } from './palette.js';
import { reducedMotion } from './motion.js';

const CAPACITY = 2048;

const vertexShader = /* glsl */ `
  uniform float uTime, uLife, uFall, uPixelRatio, uPxPerUnit;
  attribute float aBirth;
  attribute float aTint;
  attribute float aSize;
  varying float vAlpha;
  varying float vTint;
  varying float vSize;
  void main() {
    float k = (uTime - aBirth) / uLife;
    vAlpha = k < 0.0 || k > 1.0 ? 0.0 : sin(3.14159265 * k);
    vTint = aTint;
    vSize = aSize;
    vec3 p = position;
    p.y -= uFall * k / uPxPerUnit;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = vAlpha > 0.0 ? aSize * uPixelRatio : 0.0;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uInk, uCool;
  uniform float uOpacity, uRound;
  varying float vAlpha;
  varying float vTint;
  varying float vSize;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float shape;
    if (uRound > 0.5) {
      shape = 1.0 - smoothstep(0.1, 0.5, length(c)); // a soft round light
    } else {
      float across = 1.0 - smoothstep(0.2 / vSize, 0.8 / vSize, abs(c.x)); // under a pixel wide
      float along = 1.0 - smoothstep(0.15, 0.5, abs(c.y));
      shape = across * along * (0.6 + 0.4 * (0.5 - c.y)); // a streak, heavier at the foot
    }
    float a = vAlpha * uOpacity * shape;
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(uInk, uCool, vTint), a);
  }
`;

/**
 * @param ground   the ground (ground.js)
 * @param life     seconds a mark lives
 * @param fall     pixels a mark falls over its life (0: it stays)
 * @param size     pixels, the default size of a mark
 * @param opacity  at the peak of its life
 * @param round    true: soft round lights; false: falling streaks
 */
export function createMarks(ground, { life = 1.2, fall = 6, size = 6, opacity = 0.2, round = false } = {}) {
  const position = new Float32Array(CAPACITY * 3);
  const birth = new Float32Array(CAPACITY).fill(-1e6);
  const tint = new Float32Array(CAPACITY);
  const sizes = new Float32Array(CAPACITY).fill(size);
  const geometry = new THREE.BufferGeometry();
  const attributes = {
    position: new THREE.BufferAttribute(position, 3),
    aBirth: new THREE.BufferAttribute(birth, 1),
    aTint: new THREE.BufferAttribute(tint, 1),
    aSize: new THREE.BufferAttribute(sizes, 1),
  };
  for (const [name, attribute] of Object.entries(attributes)) {
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  const uniforms = {
    uTime: { value: 0 },
    uLife: { value: life },
    uFall: { value: fall },
    uPixelRatio: { value: ground.renderer.getPixelRatio() },
    uPxPerUnit: { value: ground.view.scale },
    uOpacity: { value: opacity },
    uRound: { value: round ? 1 : 0 },
    uInk: { value: new THREE.Vector3(...rgb(ink.text)) },
    uCool: { value: new THREE.Vector3(...rgb(accent.cool)) },
  };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false }),
  );
  points.frustumCulled = false;
  ground.weather.add(points);
  // Marks are sized in CSS px at desk size and grow with the house's root, as the type does.
  const root = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
  const layout = () => {
    uniforms.uPxPerUnit.value = ground.view.scale / root();
    uniforms.uPixelRatio.value = ground.renderer.getPixelRatio() * root();
  };
  ground.onLayout(layout);
  layout();

  const t0 = performance.now();
  const seconds = () => (performance.now() - t0) / 1000;
  let next = 0;
  let aliveUntil = 0;
  let timer = null;
  const xyz = [0, 0, 0];

  function frame() {
    timer = null;
    const t = seconds();
    uniforms.uTime.value = t;
    uniforms.uFall.value = reducedMotion() ? 0 : fall;
    ground.requestRender();
    if (t < aliveUntil + 0.1) timer = setTimeout(frame, 33);
  }

  /** A mark at a point in the ground's world space. cool: more than usual; size: pixels. */
  function at(x, y, { cool = false, size: px = size } = {}) {
    const i = next;
    next = (next + 1) % CAPACITY;
    position[i * 3] = x;
    position[i * 3 + 1] = y;
    position[i * 3 + 2] = 0;
    const t = seconds();
    birth[i] = t;
    tint[i] = cool ? 1 : 0;
    sizes[i] = px;
    for (const attribute of Object.values(attributes)) attribute.needsUpdate = true; // 48 KB a frame at most
    aliveUntil = t + life;
    if (!timer) frame();
  }

  return {
    at,
    /** A mark at a place (lon, lat). */
    drop(lon, lat, options) {
      ground.projector.project(lon, lat, xyz);
      at(xyz[0], xyz[1], options);
    },
  };
}
