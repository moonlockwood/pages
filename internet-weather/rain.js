// Rain: the one renderer for a stream of fine marks. Each drop is a short,
// low-contrast vertical streak that appears where it is placed, falls a few
// pixels and fades, about two seconds in all. Drops live in a ring
// buffer drawn as one points object; the shader does the falling, so a frame
// costs one uniform. The page renders only while drops are alive, at about
// 30 frames a second. With reduced motion, drops appear and fade in place.

import * as THREE from 'three';
import { ink, accent, rgb } from './palette.js';
import { reducedMotion } from './motion.js';

const CAPACITY = 2048;
const LIFE = 2.2; // seconds
const FALL = 9; // pixels over a life
const SIZE = 9; // pixels: the streak's length
const OPACITY = 0.24;

const vertexShader = /* glsl */ `
  uniform float uTime, uLife, uFall, uSize, uPixelRatio, uPxPerUnit;
  attribute float aBirth;
  attribute float aTint;
  varying float vAlpha;
  varying float vTint;
  void main() {
    float k = (uTime - aBirth) / uLife;
    vAlpha = k < 0.0 || k > 1.0 ? 0.0 : sin(3.14159265 * k);
    vTint = aTint;
    vec3 p = position;
    p.y -= uFall * k / uPxPerUnit;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = vAlpha > 0.0 ? uSize * uPixelRatio : 0.0;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uInk, uCool;
  uniform float uOpacity, uSize;
  varying float vAlpha;
  varying float vTint;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float across = 1.0 - smoothstep(0.35 / uSize, 1.1 / uSize, abs(c.x)); // about a pixel wide
    float along = 1.0 - smoothstep(0.15, 0.5, abs(c.y)) ;
    float a = vAlpha * uOpacity * across * along * (0.6 + 0.4 * (0.5 - c.y)); // heavier at the foot
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(uInk, uCool, vTint), a);
  }
`;

export function createRain(ground) {
  const position = new Float32Array(CAPACITY * 3);
  const birth = new Float32Array(CAPACITY).fill(-1e6);
  const tint = new Float32Array(CAPACITY);
  const geometry = new THREE.BufferGeometry();
  const attributes = {
    position: new THREE.BufferAttribute(position, 3),
    aBirth: new THREE.BufferAttribute(birth, 1),
    aTint: new THREE.BufferAttribute(tint, 1),
  };
  for (const [name, attribute] of Object.entries(attributes)) {
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  const uniforms = {
    uTime: { value: 0 },
    uLife: { value: LIFE },
    uFall: { value: FALL },
    uSize: { value: SIZE },
    uPixelRatio: { value: ground.renderer.getPixelRatio() },
    uPxPerUnit: { value: ground.view.scale },
    uOpacity: { value: OPACITY },
    uInk: { value: new THREE.Vector3(...rgb(ink.text)) },
    uCool: { value: new THREE.Vector3(...rgb(accent.cool)) },
  };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false }),
  );
  points.frustumCulled = false;
  ground.weather.add(points);
  ground.onLayout(() => {
    uniforms.uPxPerUnit.value = ground.view.scale;
    uniforms.uPixelRatio.value = ground.renderer.getPixelRatio();
  });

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
    uniforms.uFall.value = reducedMotion() ? 0 : FALL;
    ground.requestRender();
    if (t < aliveUntil + 0.1) timer = setTimeout(frame, 33);
  }

  return {
    /** One drop at a place; cool = part of a squall. */
    drop(lon, lat, cool = false) {
      ground.projector.project(lon, lat, xyz);
      const i = next;
      next = (next + 1) % CAPACITY;
      position.set(xyz, i * 3);
      const t = seconds();
      birth[i] = t;
      tint[i] = cool ? 1 : 0;
      for (const attribute of Object.values(attributes)) attribute.needsUpdate = true; // 40 KB a frame at most
      aliveUntil = t + LIFE;
      if (!timer) frame();
    },
  };
}
