// coast.js: a Natural Earth land file as the Earth's coastlines, off the main thread.
//
// Loaded as a module worker: { detail } in (110, 50 or 10, world-atlas's 1:110m,
// 1:50m and 1:10m), { detail, positions, index } out, the coast as indexed line
// segments on the WGS84 ellipsoid 2 km up, its buffers transferred, not copied.
// The 1:10m file is 3 MB and 409,000 points; read and built here, it never holds a
// frame. The page asks for it only once the globe is close enough to need it.

import { feature } from '../vendor/topojson-client@3.1.0/topojson-client.js';
import { geodetic } from './sky.js';

export async function coastLines(detail) {
  const response = await fetch(new URL(`../vendor/world-atlas@2.0.2/land-${detail}m.json`, import.meta.url));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const topo = await response.json();
  const land = feature(topo, topo.objects.land);
  let points = 0, segments = 0;
  const rings = [];
  for (const f of land.features) {
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      for (const ring of poly) { rings.push(ring); points += ring.length; segments += ring.length - 1; }
    }
  }
  const positions = new Float32Array(3 * points), index = new Uint32Array(2 * segments);
  let p = 0, s = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const g = geodetic(ring[i][1], ring[i][0], 2);
      positions.set(g, 3 * (p + i));
      if (i) { index[s++] = p + i - 1; index[s++] = p + i; }
    }
    p += ring.length;
  }
  return { positions, index };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { detail } }) => {
    try {
      const { positions, index } = await coastLines(detail);
      self.postMessage({ detail, positions, index }, [positions.buffer, index.buffer]);
    } catch (error) {
      self.postMessage({ detail, error: error.message });
    }
  };
}
