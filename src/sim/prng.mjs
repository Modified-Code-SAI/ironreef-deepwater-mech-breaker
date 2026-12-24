// Deterministic seeded PRNG and continuous 2D Simplex / Ridge / Worley noise
// Zero DOM / Zero Three.js dependencies.

export function mulberry32(seed) {
  let a = (seed >>> 0) || 0x6d2b79f5;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? 'IRONREEF');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 133742;
}

export function hash2i(ix, iz, seed = 1337) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function grad2(ix, iz, dx, dz, seed) {
  const r = hash2i(ix, iz, seed) * Math.PI * 2;
  return Math.cos(r) * dx + Math.sin(r) * dz;
}

// Smooth 2D gradient noise in [-1, 1]
export function noise2D(x, z, seed = 1337) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const u = fade(fx);
  const v = fade(fz);

  const n00 = grad2(x0, z0, fx, fz, seed);
  const n10 = grad2(x0 + 1, z0, fx - 1, fz, seed);
  const n01 = grad2(x0, z0 + 1, fx, fz - 1, seed);
  const n11 = grad2(x0 + 1, z0 + 1, fx - 1, fz - 1, seed);

  const nx0 = lerp(n00, n10, u);
  const nx1 = lerp(n01, n11, u);
  return lerp(nx0, nx1, v) * 1.41421356;
}

export function fbm2D(x, z, seed = 1337, octaves = 4, lacunarity = 2.02, gain = 0.5) {
  let sum = 0;
  let amp = 1.0;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2D(x * freq, z * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridge2D(x, z, seed = 4242, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(noise2D(x * freq, z * freq, seed + i * 1997));
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return norm > 0 ? sum / norm : 0;
}

// Worley cellular distance F1 and F2-F1 (canyon fractures / tectonic trenches)
export function worley2D(x, z, seed = 9001) {
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  let f1 = 1e9;
  let f2 = 1e9;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx;
      const iz = cz + dz;
      const ox = hash2i(ix, iz, seed);
      const oz = hash2i(ix, iz, seed + 7919);
      const px = ix + ox - x;
      const pz = iz + oz - z;
      const d2 = px * px + pz * pz;
      if (d2 < f1) {
        f2 = f1;
        f1 = d2;
      } else if (d2 < f2) {
        f2 = d2;
      }
    }
  }
  const d1 = Math.sqrt(f1);
  const d2 = Math.sqrt(f2);
  return { f1: d1, edge: d2 - d1 };
}

export function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
