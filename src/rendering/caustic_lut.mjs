// Seamless tileable 256x256 Voronoi-ridge caustic LUT (baked once in ~2-4ms).
// Replaces the 54-iteration per-pixel nested Voronoi loop in ANGLE D3D11 FXC.

import * as THREE from 'three';

const LUT_SIZE = 256;
let _sharedLut = null;

function hash22Wrapped(ix, iy, cells, seed) {
  const wx = ((ix % cells) + cells) % cells;
  const wy = ((iy % cells) + cells) % cells;
  let n = Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  const hx = ((n ^ (n >>> 16)) >>> 0) / 0xffffffff;
  let m = Math.imul(wx + 17, 2246822519) + Math.imul(wy + 31, 3266489917) + Math.imul(seed + 7, 668265263);
  m = (m ^ (m >>> 15)) >>> 0;
  m = Math.imul(m, 2654435761) >>> 0;
  const hy = ((m ^ (m >>> 16)) >>> 0) / 0xffffffff;
  return [hx, hy];
}

function evalTileableVoronoiRidge(u, v, cells, seed) {
  const px = u * cells;
  const py = v * cells;
  const gx = Math.floor(px);
  const gy = Math.floor(py);
  const fx = px - gx;
  const fy = py - gy;
  let md1 = 8.0;
  let md2 = 8.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [hx, hy] = hash22Wrapped(gx + dx, gy + dy, cells, seed);
      const ox = 0.5 + 0.42 * Math.sin(seed * 0.71 + 6.2831853 * hx);
      const oy = 0.5 + 0.42 * Math.sin(seed * 1.13 + 6.2831853 * hy);
      const rx = dx + ox - fx;
      const ry = dy + oy - fy;
      const d = rx * rx + ry * ry;
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  const edge = Math.sqrt(Math.max(md2, 0.0001)) - Math.sqrt(Math.max(md1, 0.0001));
  const t = Math.max(0, Math.min(1, (edge - 0.01) / 0.20));
  return 1.0 - t * t * (3.0 - 2.0 * t);
}

export function createSharedCausticLutTexture(size = LUT_SIZE) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const rA = evalTileableVoronoiRidge(u, v, 8, 13);
      const rB = evalTileableVoronoiRidge(u, v, 12, 47);
      const rC = evalTileableVoronoiRidge(u, v, 6, 91);
      const i = (y * size + x) * 4;
      data[i] = Math.round(Math.max(0, Math.min(1, rA)) * 255);
      data[i + 1] = Math.round(Math.max(0, Math.min(1, rB)) * 255);
      data[i + 2] = Math.round(Math.max(0, Math.min(1, rC)) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.userData = { isShared: true, _irSharedCausticLut: true };
  return tex;
}

export function getSharedCausticLutTexture() {
  if (!_sharedLut) {
    _sharedLut = createSharedCausticLutTexture(LUT_SIZE);
  }
  return _sharedLut;
}
