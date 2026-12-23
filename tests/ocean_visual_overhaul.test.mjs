import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getSectorFeatures,
  sampleOceanWorld,
  sampleSeabedHeight,
} from '../src/sim/world_gen.mjs';
import {
  OCEAN_LOD_SPECS,
  SCATTER_GLB_PATHS,
  buildChunkGeometryData,
} from '../src/world/ocean_chunk_worker.mjs';
import {
  QUALITY_SCATTER_TIERS,
  createDeepFloraFallbackTexture,
  createGiantKelpRibbonGeometry,
  createKelpFrondFallbackTexture,
  createMedusaJellyfishFallbackTexture,
  createMedusaJellyfishGeometry,
  createReefFishFallbackTexture,
  createSculptedReefFishGeometry,
  createSeaFanFallbackTexture,
  createSeaFanGeometry,
  createSeagrassFallbackTexture,
  createSeagrassTuftGeometry,
} from '../src/world/ocean_flora_kit.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('26. Terraced bathymetry stays within [-1850, -12], shapes spawn coral plateau -> -Z kelp sightline & keeps normal[1] >= 0.20', () => {
  // Curated scenic Title/spawn reef plateau around (0, 0) in [-30, -24]
  const origin = sampleOceanWorld(0, 0, 1337);
  assert.ok(origin.seabedY <= -24 && origin.seabedY >= -30, `Expected spawn plateau in [-30,-24], got ${origin.seabedY}`);
  assert.equal(origin.biomeId, 'coral_shelf');

  // Stepping down toward -Z at 55..135m into lush kelp_forest sightline
  let sawKelpSightline = false;
  for (const wz of [-60, -85, -110, -130]) {
    const s = sampleOceanWorld(0, wz, 1337);
    assert.ok(s.seabedY <= -12 && s.seabedY >= -1850);
    if (s.biomeId === 'kelp_forest' && s.kelpDensity > 0.2) {
      sawKelpSightline = true;
    }
  }
  assert.equal(sawKelpSightline, true, 'Expected lush kelp_forest sightline toward -Z at 55..135m');

  // Sector (0, 0) framing coral_outcrops must leave spawn (0, -18, 0) unobstructed
  const sec00 = getSectorFeatures(0, 0, 1337);
  const framingOutcrops = sec00.filter((f) => f.type === 'coral_outcrop');
  assert.ok(framingOutcrops.length >= 2, 'Expected scenic framing coral_outcrop placements in sector (0,0)');
  for (const f of sec00) {
    const distOrigin = Math.hypot(f.x, f.z);
    assert.ok(distOrigin >= 18.0, `Feature ${f.id} at (${f.x},${f.z}) too close to spawn (0,-18,0)`);
  }

  // Dense local grid + 50 km far-ocean normal[1] >= 0.18 (and >= 0.20) invariant
  let minNy = 1.0;
  for (let z = -600; z <= 600; z += 20) {
    for (let x = -600; x <= 600; x += 20) {
      const s = sampleOceanWorld(x, z, 1337);
      assert.ok(s.seabedY >= -1850 && s.seabedY <= -12);
      if (s.normal[1] < minNy) minNy = s.normal[1];
    }
  }
  assert.ok(minNy >= 0.20, `Expected local min normal[1] >= 0.20, got ${minNy}`);

  let minFarNy = 1.0;
  for (let i = 0; i < 600; i++) {
    const wx = 50000 + ((i * 1973) % 40000) - 20000;
    const wz = -50000 + ((i * 3517) % 40000) - 20000;
    const s = sampleOceanWorld(wx, wz, 2026);
    assert.ok(Number.isFinite(s.seabedY) && s.seabedY >= -1850 && s.seabedY <= -12);
    assert.ok(Number.isFinite(s.normal[1]) && s.normal[1] >= 0.18, `Far normal[1] too steep (${s.normal[1]}) at (${wx},${wz})`);
    if (s.normal[1] < minFarNy) minFarNy = s.normal[1];
  }
  assert.ok(minFarNy >= 0.18, `Expected 50km min normal[1] >= 0.18, got ${minFarNy}`);
});

test('27. All 6 non-volcanic biomes and 4 new ecological density fields (seagrass, seaFan, deepFlora, rock) populate across [-1400..1400]', () => {
  const seenBiomes = new Set();
  let maxSeagrass = 0;
  let maxSeaFan = 0;
  let maxDeepFlora = 0;
  let maxRock = 0;

  for (let z = -1400; z <= 1400; z += 50) {
    for (let x = -1400; x <= 1400; x += 50) {
      const s = sampleOceanWorld(x, z, 1337);
      seenBiomes.add(s.biomeId);

      for (const field of ['seagrassDensity', 'seaFanDensity', 'deepFloraDensity', 'rockDensity']) {
        assert.equal(typeof s[field], 'number', `Missing numeric ${field}`);
        assert.ok(Number.isFinite(s[field]) && s[field] >= 0 && s[field] <= 1, `${field} out of [0,1]: ${s[field]}`);
      }
      if (s.seagrassDensity > maxSeagrass) maxSeagrass = s.seagrassDensity;
      if (s.seaFanDensity > maxSeaFan) maxSeaFan = s.seaFanDensity;
      if (s.deepFloraDensity > maxDeepFlora) maxDeepFlora = s.deepFloraDensity;
      if (s.rockDensity > maxRock) maxRock = s.rockDensity;
    }
  }

  for (const b of ['coral_shelf', 'kelp_forest', 'sunken_wreck', 'basalt_canyon', 'abyssal_trench', 'hadal_void']) {
    assert.ok(seenBiomes.has(b), `Expected biome ${b} on [-1400..1400] grid`);
  }
  assert.ok(maxSeagrass > 0.4, `Expected vibrant seagrass shelves, max=${maxSeagrass}`);
  assert.ok(maxSeaFan > 0.35, `Expected gorgonian sea-fan ledges, max=${maxSeaFan}`);
  assert.ok(maxDeepFlora > 0.35, `Expected abyssal whip-corals/tube-worms, max=${maxDeepFlora}`);
  assert.ok(maxRock > 0.5, `Expected boulder/talus rock scatter across biomes, max=${maxRock}`);
});

test('28. Ocean chunk worker upgrades segments to [36, 24, 16, 12], preserves relative SCATTER_GLB_PATHS, and outputs deterministic flora/rock buffers', () => {
  assert.deepEqual(OCEAN_LOD_SPECS.map((s) => s.size), [64, 128, 256, 512]);
  assert.deepEqual(OCEAN_LOD_SPECS.map((s) => s.segments), [36, 24, 16, 12]);

  // SCATTER_GLB_PATHS must expose all 4 scatter props with relative ./assets/models/ URLs
  for (const key of ['reef_boulder', 'coral_cluster', 'basalt_slab', 'sponge_rubble']) {
    const url = SCATTER_GLB_PATHS[key];
    assert.ok(typeof url === 'string' && url.startsWith('./assets/models/') && url.endsWith('.glb'), `Invalid scatter GLB URL for ${key}: ${url}`);
  }

  // Deterministic parity check on LOD0 kelp drop-off chunk
  const spec0 = OCEAN_LOD_SPECS[0];
  const a = buildChunkGeometryData({ key: '0:0:-2', cx: 0, cz: -2, size: spec0.size, segments: spec0.segments, lod: 0, seed: 1337 });
  const b = buildChunkGeometryData({ key: '0:0:-2', cx: 0, cz: -2, size: spec0.size, segments: spec0.segments, lod: 0, seed: 1337 });

  assert.deepEqual(a.kelpTransforms, b.kelpTransforms);
  assert.deepEqual(a.seagrassTransforms, b.seagrassTransforms);
  assert.deepEqual(a.seaFanTransforms, b.seaFanTransforms);
  assert.deepEqual(a.rockScatterTransforms, b.rockScatterTransforms);

  // Verify stride divisibility, finite values, caps, and variant indices across coral, kelp, and trench chunks
  const shallow = buildChunkGeometryData({ key: '0:0:0', cx: 0, cz: 0, size: 64, segments: 36, lod: 0, seed: 1337 });
  const trench = buildChunkGeometryData({ key: '0:3:-6', cx: 3, cz: -6, size: 64, segments: 36, lod: 0, seed: 1337 });
  const lod1 = buildChunkGeometryData({ key: '1:0:-1', cx: 0, cz: -1, size: 128, segments: 24, lod: 1, seed: 1337 });
  const lod2 = buildChunkGeometryData({ key: '2:0:0', cx: 0, cz: 0, size: 256, segments: 16, lod: 2, seed: 1337 });

  for (const chunk of [shallow, a, trench, lod1]) {
    assert.equal(chunk.kelpTransforms.length % 5, 0);
    assert.equal(chunk.seagrassTransforms.length % 5, 0);
    assert.equal(chunk.seaFanTransforms.length % 6, 0);
    assert.equal(chunk.rockScatterTransforms.length % 7, 0);
    assert.ok(chunk.kelpTransforms.length / 5 <= 54);
    assert.ok(chunk.seagrassTransforms.length / 5 <= 160);
    assert.ok(chunk.seaFanTransforms.length / 6 <= 75);
    assert.ok(chunk.rockScatterTransforms.length / 7 <= (chunk.lod === 0 ? 48 : 24));
    assert.ok(chunk.kelpTransforms.every(Number.isFinite));
    assert.ok(chunk.seagrassTransforms.every(Number.isFinite));
    assert.ok(chunk.seaFanTransforms.every(Number.isFinite));
    assert.ok(chunk.rockScatterTransforms.every(Number.isFinite));

    // Check rock variantIdx strictly in 0..3
    for (let i = 0; i < chunk.rockScatterTransforms.length; i += 7) {
      const vIdx = chunk.rockScatterTransforms[i + 6];
      assert.ok(Number.isInteger(vIdx) && vIdx >= 0 && vIdx <= 3, `Invalid rock variantIdx ${vIdx}`);
    }
  }

  // Shallow coral chunk produces seagrass + shallow sea-fans (kind01=0) + rocks
  assert.ok(shallow.seagrassTransforms.length > 0, 'Expected seagrass on shallow spawn reef');
  assert.ok(shallow.rockScatterTransforms.length > 0, 'Expected 3D rocks on shallow spawn reef');

  // Kelp chunk produces swaying giant kelp stalks
  assert.ok(a.kelpTransforms.length > 0, 'Expected giant kelp stalks along -Z drop-off');

  // Abyssal trench chunk produces deep flora (kind01=1) and zero shallow kelp/seagrass
  assert.equal(trench.kelpTransforms.length, 0);
  assert.equal(trench.seagrassTransforms.length, 0);
  assert.ok(trench.seaFanTransforms.length > 0, 'Expected abyssal whip-corals/tube-worms in trench');
  for (let i = 0; i < trench.seaFanTransforms.length; i += 6) {
    assert.equal(trench.seaFanTransforms[i + 5], 1.0, 'Trench flora should carry kind01 = 1');
  }

  // LOD2/LOD3 chunks emit empty scatter buffers (zero overhead on far horizon rings)
  assert.equal(lod2.kelpTransforms.length, 0);
  assert.equal(lod2.seagrassTransforms.length, 0);
  assert.equal(lod2.seaFanTransforms.length, 0);
  assert.equal(lod2.rockScatterTransforms.length, 0);
});

test('29. QUALITY_SCATTER_TIERS scales monotonically from balanced -> high/auto -> ultra', () => {
  const { balanced, high, auto, ultra } = QUALITY_SCATTER_TIERS;
  assert.ok(balanced && high && auto && ultra);

  assert.deepEqual(high, auto);
  assert.ok(balanced.floraMult < high.floraMult && high.floraMult < ultra.floraMult);
  assert.ok(balanced.rockMult < high.rockMult && high.rockMult < ultra.rockMult);
  assert.ok(balanced.fishCount < high.fishCount && high.fishCount < ultra.fishCount);
  assert.ok(balanced.jellyCount < high.jellyCount && high.jellyCount < ultra.jellyCount);
  assert.equal(balanced.lod1Scatter, false);
  assert.equal(high.lod1Scatter, true);
  assert.equal(auto.lod1Scatter, true);
  assert.equal(ultra.lod1Scatter, true);
});

test('30. Ocean flora & fauna BufferGeometry builders are valid, zero-primitive, root-grounded, and cleanly UV-encoded', () => {
  // Static check: ocean_flora_kit.mjs must contain zero Three.js primitive geometry constructors
  const kitSrc = fs.readFileSync(path.resolve(__dirname, '../src/world/ocean_flora_kit.mjs'), 'utf8');
  for (const banned of ['BoxGeometry', 'ConeGeometry', 'PlaneGeometry', 'SphereGeometry', 'CylinderGeometry']) {
    assert.equal(kitSrc.includes(banned), false, `Found banned primitive ${banned} in ocean_flora_kit.mjs`);
  }

  const assertValidIndexedGeo = (geo, label) => {
    assert.ok(geo && geo.isBufferGeometry, `${label} must be a BufferGeometry`);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const idx = geo.getIndex();
    assert.ok(pos && pos.count > 0 && pos.itemSize === 3, `${label} position attribute invalid`);
    assert.ok(nrm && nrm.count === pos.count && nrm.itemSize === 3, `${label} normal attribute invalid`);
    assert.ok(uv && uv.count === pos.count && uv.itemSize === 2, `${label} uv attribute invalid`);
    assert.ok(idx && idx.count > 0 && idx.count % 3 === 0, `${label} index attribute invalid`);
    assert.ok(pos.array.every(Number.isFinite), `${label} positions contain non-finite values`);
    assert.ok(nrm.array.every(Number.isFinite), `${label} normals contain non-finite values`);
    assert.ok(uv.array.every(Number.isFinite), `${label} UVs contain non-finite values`);
    for (let i = 0; i < idx.count; i++) {
      assert.ok(idx.array[i] >= 0 && idx.array[i] < pos.count, `${label} index out of bounds`);
    }
    assert.ok(geo.boundingSphere && Number.isFinite(geo.boundingSphere.radius) && geo.boundingSphere.radius > 0);
  };

  // 1. Giant Kelp multi-ribbon canopy: root locked at y=0, upper 25% arches outward
  const kelp = createGiantKelpRibbonGeometry();
  assertValidIndexedGeo(kelp, 'GiantKelp');
  const kPos = kelp.getAttribute('position').array;
  const kUv = kelp.getAttribute('uv').array;
  let kMinY = Infinity;
  let baseRMax = 0;
  let topRMax = 0;
  for (let i = 0; i < kelp.getAttribute('position').count; i++) {
    const x = kPos[i * 3];
    const y = kPos[i * 3 + 1];
    const z = kPos[i * 3 + 2];
    const v = kUv[i * 2 + 1];
    if (y < kMinY) kMinY = y;
    const r = Math.hypot(x, z);
    if (v <= 0.01) {
      assert.equal(y, 0.0, 'Kelp root vertices must lock cleanly at y=0');
      if (r > baseRMax) baseRMax = r;
    }
    if (v >= 0.99 && r > topRMax) topRMax = r;
  }
  assert.equal(kMinY, 0.0);
  assert.ok(topRMax > baseRMax * 2.0, `Expected upper 25% Macrocystis canopy arch (${topRMax} vs base ${baseRMax})`);

  // 2. Seagrass tuft: grounded at y=0
  const seagrass = createSeagrassTuftGeometry();
  assertValidIndexedGeo(seagrass, 'SeagrassTuft');
  const sgPos = seagrass.getAttribute('position').array;
  let sgMinY = Infinity;
  for (let i = 1; i < sgPos.length; i += 3) if (sgPos[i] < sgMinY) sgMinY = sgPos[i];
  assert.equal(sgMinY, 0.0);

  // 3. Sea-fan: grounded at y=0 with cupped 3D depth in both X & Z
  const fan = createSeaFanGeometry();
  assertValidIndexedGeo(fan, 'SeaFan');
  const fPos = fan.getAttribute('position').array;
  let fMinY = Infinity, fMaxX = 0, fMaxZ = 0;
  for (let i = 0; i < fPos.length; i += 3) {
    if (fPos[i + 1] < fMinY) fMinY = fPos[i + 1];
    if (Math.abs(fPos[i]) > fMaxX) fMaxX = Math.abs(fPos[i]);
    if (Math.abs(fPos[i + 2]) > fMaxZ) fMaxZ = Math.abs(fPos[i + 2]);
  }
  assert.equal(fMinY, 0.0);
  assert.ok(fMaxX > 0.4 && fMaxZ > 0.2, 'Sea-fan must cross in 3D with non-zero X and Z extents');

  // 4. Sculpted reef fish: 48..64 tris, nose at -Z, clean side-profile UVs u=0..1
  const fish = createSculptedReefFishGeometry();
  assertValidIndexedGeo(fish, 'SculptedReefFish');
  const fishTris = fish.getIndex().count / 3;
  assert.ok(fishTris >= 48 && fishTris <= 64, `Expected 48..64 reef fish tris, got ${fishTris}`);
  const fiPos = fish.getAttribute('position').array;
  const fiUv = fish.getAttribute('uv').array;
  let minZ = Infinity, maxZ = -Infinity, minU = Infinity, maxU = -Infinity;
  for (let i = 0; i < fish.getAttribute('position').count; i++) {
    const z = fiPos[i * 3 + 2];
    const u = fiUv[i * 2];
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
  }
  assert.ok(minZ < -0.5 && maxZ > 0.5, `Expected fish nose at -Z (${minZ}) and tail at +Z (${maxZ})`);
  assert.ok(minU <= 0.05 && maxU >= 0.95, `Expected clean side-profile u=0..1, got [${minU}, ${maxU}]`);

  // 5. Medusa jellyfish: scalloped bell (uv.y >= 0.55) + 4 trailing oral arms (uv.y <= 0.48)
  const jelly = createMedusaJellyfishGeometry();
  assertValidIndexedGeo(jelly, 'MedusaJellyfish');
  const jPos = jelly.getAttribute('position').array;
  const jUv = jelly.getAttribute('uv').array;
  let bellVerts = 0;
  let tentacleVerts = 0;
  for (let i = 0; i < jelly.getAttribute('position').count; i++) {
    const y = jPos[i * 3 + 1];
    const v = jUv[i * 2 + 1];
    if (v >= 0.55) {
      bellVerts++;
      assert.ok(y >= -0.15, `Bell vertex unexpectedly low: y=${y}`);
    } else if (v <= 0.48) {
      tentacleVerts++;
    }
  }
  assert.ok(bellVerts > 50 && tentacleVerts > 40, `Expected bell (${bellVerts}) and tentacle (${tentacleVerts}) UV bands`);

  // Headless Node CanvasTexture fallbacks must return null safely without throwing
  for (const texFn of [
    createKelpFrondFallbackTexture,
    createSeagrassFallbackTexture,
    createSeaFanFallbackTexture,
    createDeepFloraFallbackTexture,
    createReefFishFallbackTexture,
    createMedusaJellyfishFallbackTexture,
  ]) {
    assert.equal(texFn(256), null);
  }
});
