// Plate I — the instrument, renderer: the renderer, the scene, the camera, the shaders' uniforms, and mounting a generation of data.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
const canvas = $('#c');
// ------------------------------------------------------------------ renderer
const renderer = new T3.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: DRIVEN });
const scene = new T3.Scene();
const camera = new T3.PerspectiveCamera(FOV, 1, 0.02, 400);
const U = {
  uT: { value: 0 }, uGrow: { value: 1 }, uPx: { value: 1 }, uPpu1: { value: 1 }, uPpuRef: { value: 1 }, uFocus: { value: HOME.dist },
  uDof: { value: qs.has('dof') ? parseFloat(qs.get('dof')) : 0.0020 }, tMem: { value: null }, uMemH: { value: 1 }, uEmM: { value: new T3.Vector3(0, 0, 0) }, uHiKey: { value: -9 }, uSelKey: { value: -9 }, uHiWho: { value: -1 },
  uRes: { value: new T3.Vector2(1, 1) },
};
const multiply = { blending: T3.CustomBlending, blendEquation: T3.AddEquation, blendSrc: T3.DstColorFactor, blendDst: T3.ZeroFactor, depthTest: false, depthWrite: false, transparent: true };
const paper = new T3.Mesh(new T3.PlaneGeometry(2, 2), new T3.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uRes: U.uRes }, vertexShader: P.shaders.paper.vertex, fragmentShader: P.shaders.paper.fragment }));
paper.frustumCulled = false; paper.renderOrder = 0; scene.add(paper);
const ribbonMat = new T3.ShaderMaterial({ uniforms: U, ...multiply, side: T3.DoubleSide, vertexShader: P.shaders.ribbon.vertex, fragmentShader: P.shaders.ribbon.fragment });
const pointMat = new T3.ShaderMaterial({ uniforms: U, ...multiply, vertexShader: P.shaders.point.vertex, fragmentShader: P.shaders.point.fragment });
let ribbons = null, points = null, A = null, D = null, lemIdx = null;

function mount(data) {
  D = data; A = P.build(D);
  lemIdx = D.fams.map(() => new Map());
  D.lem.forEach((c, f) => c.n.forEach((n, i) => lemIdx[f].set(n, i)));
  if (ribbons) { scene.remove(ribbons); ribbons.geometry.dispose(); scene.remove(points); points.geometry.dispose(); }
  const g = new T3.InstancedBufferGeometry();
  g.setAttribute('position', new T3.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const ib = new T3.InstancedInterleavedBuffer(A.seg, A.SEG);
  g.setAttribute('iA', new T3.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('iB', new T3.InterleavedBufferAttribute(ib, 3, 3));
  g.setAttribute('iW', new T3.InterleavedBufferAttribute(ib, 2, 6)); g.setAttribute('iT', new T3.InterleavedBufferAttribute(ib, 3, 8));
  g.setAttribute('iC', new T3.InterleavedBufferAttribute(ib, 3, 11)); g.setAttribute('iK', new T3.InterleavedBufferAttribute(ib, 2, 14));
  g.instanceCount = A.nSeg;
  ribbons = new T3.Mesh(g, ribbonMat); ribbons.frustumCulled = false; ribbons.renderOrder = 2; scene.add(ribbons);
  const pg = new T3.BufferGeometry(), pb = new T3.InterleavedBuffer(A.pts, A.PT);
  pg.setAttribute('position', new T3.InterleavedBufferAttribute(pb, 3, 0)); pg.setAttribute('aT', new T3.InterleavedBufferAttribute(pb, 3, 3));
  pg.setAttribute('aS', new T3.InterleavedBufferAttribute(pb, 3, 6)); pg.setAttribute('aK', new T3.InterleavedBufferAttribute(pb, 3, 9));
  points = new T3.Points(pg, pointMat); points.frustumCulled = false; points.renderOrder = 3; scene.add(points);
  buildLabels(); buildKey(); drawScale(); srcLine();
  dirty = true;
}
