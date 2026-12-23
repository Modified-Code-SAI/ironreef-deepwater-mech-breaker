// Ironreef: Calibrated 6-Plate LookDev Studio Diorama & Named ?scene= QA Bookmarks.
// Preserves exact Plate 1..6 framing, multi-biome seabed decks, alpha-feathered curved vistas,
// studio turnaround cyclorama, and live UI composite staging.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { createCalibratedLookDevCyclorama } from '../engine/aaa_render_kernel.mjs';
import {
  applyUnderwaterFoliageShader,
  applyUnderwaterObjectShader,
  applyUnderwaterSeabedShader,
} from '../rendering/underwater_shader.mjs';
import { createMechContactShadow } from '../rendering/ocean_vfx.mjs';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';
import {
  createGiantKelpRibbonGeometry,
  createSculptedReefFishGeometry,
  createSeaFanGeometry,
  createSeagrassTuftGeometry,
} from '../world/ocean_flora_kit.mjs';

export function createLookDevStage({
  pipeline,
  renderer,
  scene,
  camera,
  sunLight,
  hemiLight,
  bounceLight,
  heroFrontFill,
  heroWarmRim,
  worldRoot,
  oceanDomeMesh,
  syncOceanDomeFromAtmosphere,
  floatingOrigin,
  sharedUniforms,
  vfx,
  chunkManager,
  assetLoader,
  targetDpr,
  defaults,
  getContext,
  actions,
} = {}) {
  const lookdevStageGroup = new THREE.Group();
  lookdevStageGroup.name = 'IronreefLookDevStage';
  lookdevStageGroup.visible = false;
  scene.add(lookdevStageGroup);

  let activeLookDevPreset = null;
  let lookdevCyclorama = null;
  let lookdevActiveVents = [];
  let lookdevStageGeometries = null;

  function getLookDevFloraGeometries() {
    if (!lookdevStageGeometries) {
      lookdevStageGeometries = {
        kelp: createGiantKelpRibbonGeometry(THREE),
        seagrass: createSeagrassTuftGeometry(THREE),
        seafan: createSeaFanGeometry(THREE),
        fish: createSculptedReefFishGeometry(THREE),
      };
    }
    return lookdevStageGeometries;
  }

  function makeTexturedSeabedDeck(
    width,
    depth,
    texBase = 'coral_sand',
    repeat = 10,
    applyUnderwater = true,
    { normalScale = 1.55, causticIntensity = 0.72, causticScale = 0.16, vertexColorFn = null, heightFn = null } = {}
  ) {
    const geo = new THREE.PlaneGeometry(width, depth, 72, 72);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = vertexColorFn ? new Float32Array(pos.count * 3) : null;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = heightFn
        ? heightFn(x, z)
        : Math.sin(x * 0.16) * Math.cos(z * 0.13) * 1.45 +
          Math.sin(x * 0.52 + z * 0.44) * 0.46 +
          Math.cos(x * 1.15 - z * 0.95) * 0.16 +
          Math.max(0, -z * 0.08 - 1.5) * -1.35;
      pos.setY(i, h);
      if (colors) {
        const c = vertexColorFn(x, h, z);
        colors[i * 3 + 0] = c[0];
        colors[i * 3 + 1] = c[1];
        colors[i * 3 + 2] = c[2];
      }
    }
    if (colors) {
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    geo.computeVertexNormals();
    const matOpts = {
      map: assetLoader.loadTex(`./assets/textures/${texBase}_albedo.png`, true, repeat),
      normalMap: assetLoader.loadTex(`./assets/textures/${texBase}_normal.png`, false, repeat),
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: assetLoader.loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat),
      roughness: 0.9,
      metalness: 0.04,
      vertexColors: Boolean(colors),
    };
    if (applyUnderwater) {
      matOpts.aoMap = assetLoader.loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat);
    }
    const mat = new THREE.MeshStandardMaterial(matOpts);
    if (applyUnderwater) {
      const biomeTextures = {
        tKelpRockMap: { value: assetLoader.loadTex('./assets/textures/kelp_rock_albedo.png', true, 1) },
        tKelpRockNormal: { value: assetLoader.loadTex('./assets/textures/kelp_rock_normal.png', false, 1) },
        tBasaltMap: { value: assetLoader.loadTex('./assets/textures/basalt_cliff_albedo.png', true, 1) },
        tBasaltNormal: { value: assetLoader.loadTex('./assets/textures/basalt_cliff_normal.png', false, 1) },
        tObsidianMap: { value: assetLoader.loadTex('./assets/textures/vent_obsidian_albedo.png', true, 1) },
        tObsidianNormal: { value: assetLoader.loadTex('./assets/textures/vent_obsidian_normal.png', false, 1) },
        uBiomeTexReady: { value: new THREE.Vector3(1, 1, 1) },
      };
      mat.userData.biomeTextures = biomeTextures;
      applyUnderwaterSeabedShader(mat, sharedUniforms, {
        isSeabedTerrain: true,
        biomeTextures,
        causticIntensity,
        causticScale,
      });
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  function makeBackdropPanel(width, height, url, normalUrl = null, repeatX = 1, repeatY = 1) {
    const geo = new THREE.PlaneGeometry(width, height, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: assetLoader.loadTex(url, true, repeatX, repeatY),
      normalMap: normalUrl ? assetLoader.loadTex(normalUrl, false, repeatX, repeatY) : null,
      roughness: 0.78,
      metalness: 0.22,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.isVistaLayer = true;
    return mesh;
  }

  function makeCurvedFeatheredVistaArc({
    radius = 58,
    height = 76,
    arcDeg = 116,
    url,
    normalUrl = null,
    repeatX = 2,
    repeatY = 1,
    normalScale = 1.45,
    opacity = 0.88,
    additive = false,
    featherEdges = [0.18, 0.18, 0.22, 0.24],
    fogMix = 0.16,
    colorHex = '#ffffff',
    segU = 36,
    segV = 8,
  } = {}) {
    const arcRad = THREE.MathUtils.degToRad(arcDeg);
    const halfArc = arcRad * 0.5;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const y = (v - 0.5) * height;
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const theta = -halfArc + u * arcRad;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        positions.push(sinT * radius, y, -cosT * radius);
        normals.push(-sinT, 0, cosT);
        uvs.push(u, v);
      }
    }
    const rowStride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const i00 = iv * rowStride + iu;
        const i10 = i00 + 1;
        const i01 = i00 + rowStride;
        const i11 = i01 + 1;
        indices.push(i00, i10, i11, i00, i11, i01);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    const mapTex = assetLoader.loadTex(url, true, repeatX, repeatY);
    const normTex = normalUrl ? assetLoader.loadTex(normalUrl, false, repeatX, repeatY) : null;

    const mat = additive
      ? new THREE.MeshBasicMaterial({
          map: mapTex,
          color: new THREE.Color(colorHex),
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          map: mapTex,
          normalMap: normTex,
          normalScale: normTex ? new THREE.Vector2(normalScale, normalScale) : undefined,
          color: new THREE.Color(colorHex),
          transparent: true,
          opacity,
          roughness: 0.82,
          metalness: 0.06,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide,
        });

    const featherVec = new THREE.Vector4(
      Math.max(featherEdges[0] ?? 0.18, 0.20),
      Math.max(featherEdges[1] ?? 0.18, 0.20),
      Math.max(featherEdges[2] ?? 0.22, 0.24),
      Math.max(featherEdges[3] ?? 0.36, 0.38)
    );
    mat.customProgramCacheKey = () => (additive ? 'ironreef_vista_arc_add_v2' : 'ironreef_vista_arc_std_v2');
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uVistaFeather = { value: featherVec };
      shader.uniforms.uVistaFogColor = sharedUniforms.uFogColor;
      shader.uniforms.uVistaFogMix = { value: fogMix };
      shader.uniforms.uVistaIsAdditive = { value: additive ? 1.0 : 0.0 };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vVistaRawUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVistaRawUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vVistaRawUv;
           uniform vec4 uVistaFeather;
           uniform vec3 uVistaFogColor;
           uniform float uVistaFogMix;
           uniform float uVistaIsAdditive;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float vfL = smoothstep(0.0, max(uVistaFeather.x, 0.001), vVistaRawUv.x);
           float vfR = 1.0 - smoothstep(1.0 - max(uVistaFeather.y, 0.001), 1.0, vVistaRawUv.x);
           float vfB = smoothstep(0.0, max(uVistaFeather.z, 0.001), vVistaRawUv.y);
           float vfT = pow(max(1.0 - smoothstep(1.0 - max(uVistaFeather.w, 0.001), 1.0, vVistaRawUv.y), 0.0001), 1.85);
           float vistaEdgeMask = clamp(vfL * vfR * vfB * vfT, 0.0, 1.0);
           diffuseColor.a *= vistaEdgeMask;
           if (diffuseColor.a < 0.003) discard;`
        )
        .replace(
          '#include <opaque_fragment>',
          `if (uVistaIsAdditive < 0.5) {
             float vistaFogT = clamp(uVistaFogMix + (1.0 - vistaEdgeMask) * (1.0 - uVistaFogMix), 0.0, 1.0);
             outgoingLight = mix(outgoingLight, uVistaFogColor, vistaFogT);
           } else {
             outgoingLight *= vistaEdgeMask;
           }
           #include <opaque_fragment>`
        );
    };
    mat.needsUpdate = true;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `IronreefCurvedVista_${additive ? 'Caustics' : 'Horizon'}`;
    mesh.userData.isVistaLayer = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  function addStageFloraCluster(kind, items) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const geos = getLookDevFloraGeometries();
    let geo = geos.seagrass;
    let spriteBase = 'seagrass_eelgrass';
    let tintHex = '#cceea8';
    let sssHex = '#98e69a';
    let swaySpeed = 1.35;
    let swayAmplitude = 0.24;
    let emissiveHex = null;
    let emissiveIntensity = 0.0;

    if (kind === 'kelp') {
      geo = geos.kelp;
      spriteBase = 'kelp_giant_frond';
      tintHex = '#d9e89c';
      sssHex = '#c4e878';
      swaySpeed = 1.0;
      swayAmplitude = 0.34;
    } else if (kind === 'seafan') {
      geo = geos.seafan;
      spriteBase = 'gorgonian_seafan';
      tintHex = '#ffd8cc';
      sssHex = '#fb7185';
      swaySpeed = 0.85;
      swayAmplitude = 0.16;
    } else if (kind === 'deep_flora') {
      geo = geos.seafan;
      spriteBase = 'deep_whip_tubeworm';
      tintHex = '#cffafe';
      sssHex = '#22d3ee';
      swaySpeed = 0.72;
      swayAmplitude = 0.18;
      emissiveHex = '#0ea5e9';
      emissiveIntensity = 0.78;
    }

    const matOpts = {
      map: assetLoader.loadSpriteTex(`./assets/sprites/${spriteBase}_albedo.png`, true),
      normalMap: assetLoader.loadSpriteTex(`./assets/sprites/${spriteBase}_normal.png`, false),
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: new THREE.Color(tintHex),
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.74,
      metalness: 0.03,
    };
    if (emissiveHex) {
      matOpts.emissive = new THREE.Color(emissiveHex);
      matOpts.emissiveIntensity = emissiveIntensity;
    }
    const mat = new THREE.MeshStandardMaterial(matOpts);
    applyUnderwaterFoliageShader(mat, sharedUniforms, {
      swaySpeed,
      swayAmplitude,
      subsurfaceColor: sssHex,
      subsurfaceStrength: 0.62,
      bendRadius: 4.5,
      bendStrength: 0.9,
      sightlineFadeRadius: 0.0,
      causticIntensity: 0.68,
      sonarBoost: 0.14,
    });

    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.name = `LookDevFlora_${kind}`;
    inst.castShadow = false;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.pos[0], it.pos[1], it.pos[2]);
      dummy.rotation.set(it.tiltX || 0, it.yaw || 0, it.tiltZ || 0);
      if (kind === 'kelp') {
        const h = it.height || 14.0;
        const sx = it.scaleXZ || 1.15;
        dummy.scale.set(sx, h, sx);
      } else if (Array.isArray(it.scale)) {
        dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      } else {
        dummy.scale.setScalar(it.scale || 1.0);
      }
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    lookdevStageGroup.add(inst);
    return inst;
  }

  function addStageFishSchool(items) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const geos = getLookDevFloraGeometries();
    const mat = new THREE.MeshStandardMaterial({
      map: assetLoader.loadSpriteTex('./assets/sprites/reef_fish_atlas_albedo.png', true),
      alphaTest: 0.18,
      side: THREE.DoubleSide,
      roughness: 0.34,
      metalness: 0.24,
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.18,
    });
    applyUnderwaterObjectShader(mat, sharedUniforms, { causticIntensity: 0.55, sonarBoost: 0.6 });

    const inst = new THREE.InstancedMesh(geos.fish, mat, items.length);
    inst.name = 'LookDevReefFishSchool';
    inst.castShadow = false;
    inst.receiveShadow = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.pos[0], it.pos[1], it.pos[2]);
      dummy.rotation.set(it.pitch || 0, it.yaw || 0, it.roll || 0);
      dummy.scale.setScalar(it.scale || 0.75);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    lookdevStageGroup.add(inst);
    return inst;
  }

  function clearVentPlumePuffs() {
    if (!vfx || !vfx._puffMaxAge) return;
    for (let i = 0; i < vfx._maxVentPuffs; i++) {
      vfx._puffAge[i] = 0;
      vfx._puffMaxAge[i] = 0;
      vfx._puffPos[i * 3 + 1] = -99999;
      vfx._puffParams[i * 4 + 0] = 1.0;
    }
    if (vfx.ventPlumePoints?.geometry?.attributes?.position) {
      vfx.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
      vfx.ventPlumePoints.geometry.attributes.aPuff.needsUpdate = true;
    }
  }

  function applyLookDevBufferSize(isLookDev169) {
    if (isLookDev169) {
      renderer.setPixelRatio(1);
      renderer.setSize(1344, 756, false);
      pipeline.composer.setSize(1344, 756);
      pipeline.finishPass?.uniforms?.uResolution?.value.set(1344, 756);
      camera.aspect = 1344 / 756;
      camera.updateProjectionMatrix();
    } else {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setPixelRatio(targetDpr);
      renderer.setSize(w, h, false);
      pipeline.composer.setSize(w, h);
      pipeline.finishPass?.uniforms?.uResolution?.value.set(w * targetDpr, h * targetDpr);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }
  }

  function clearLookDevStage() {
    while (lookdevStageGroup.children.length > 0) {
      lookdevStageGroup.remove(lookdevStageGroup.children[0]);
    }
    lookdevActiveVents = [];
    clearVentPlumePuffs();
    if (lookdevCyclorama) lookdevCyclorama.setVisible(false);
    lookdevStageGroup.visible = false;
    worldRoot.visible = true;
    oceanDomeMesh.visible = true;
    sharedUniforms.uEnableSightlineFade.value = 1.0;
    sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
    if (vfx?.root) vfx.root.visible = true;
    const ctx = getContext();
    vfx?.setTacticalVfxVisible?.(!ctx.inTitleMode);
    vfx?.setSurfaceCanopySuppressed(false);
    if (chunkManager?.root) chunkManager.root.visible = true;
    scene.environmentIntensity = defaults.envIntensity;
    if (hemiLight) hemiLight.intensity = defaults.hemiIntensity;
    if (sunLight) {
      sunLight.intensity = defaults.sunIntensity;
      sunLight.position.set(36, 95, 28);
    }
    if (bounceLight) bounceLight.intensity = 1.15;
    heroFrontFill.color.set('#ccefff');
    heroFrontFill.intensity = 2.4;
    heroWarmRim.color.set('#ffcb77');
    heroWarmRim.intensity = 1.65;
    camera.fov = 62;
    applyLookDevBufferSize(false);
  }

  function addStageProp(key, pos, rotY = 0, scale = 1, opts = {}) {
    const isActor = opts.isActor ?? false;
    const isFloatingProp = key === 'prop_harpoon_torpedo';
    let propMicroNormalUrl = null;
    if (!isActor && !isFloatingProp) {
      if (key === 'prop_sunken_wreck' || key === 'prop_salvage_beacon') {
        propMicroNormalUrl = './assets/textures/rusted_hull_normal.png';
      } else if (key === 'prop_basalt_arch' || key === 'prop_hydrothermal_vent' || key === 'prop_scatter_basalt_slab') {
        propMicroNormalUrl = './assets/textures/basalt_cliff_normal.png';
      } else if (key === 'prop_coral_outcrop' || key.startsWith('prop_scatter_')) {
        propMicroNormalUrl = './assets/textures/kelp_rock_normal.png';
      }
    }
    const inst = assetLoader.instantiateModel(key, {
      isActor,
      applyUnderwater: opts.applyUnderwater ?? true,
      sandSkirtHeight: !isActor && !isFloatingProp ? (opts.sandSkirtHeight ?? 0.65) : 0.0,
      propMicroNormalUrl,
      ...opts,
    });
    if (!inst) return null;
    inst.root.position.set(pos[0], pos[1], pos[2]);
    inst.root.rotation.y = rotY;
    if (Array.isArray(scale)) inst.root.scale.set(scale[0], scale[1], scale[2]);
    else inst.root.scale.setScalar(scale);
    lookdevStageGroup.add(inst.root);
    return inst;
  }

  function syncLookDevWaterUniforms({ waterHex = '#0e8194', fogHex = '#0b3559', fogDensity = 0.0052, causticStrength = 0.72 } = {}) {
    sharedUniforms.uCameraWorldPos.value.copy(camera.position);
    sharedUniforms.uOriginOffset.value.set(0, 0, 0);
    sharedUniforms.uWaterColor.value.set(waterHex);
    sharedUniforms.uFogColor.value.set(fogHex);
    sharedUniforms.uFogDensity.value = fogDensity;
    sharedUniforms.uCausticStrength.value = causticStrength;
    sharedUniforms.uSonarAlpha.value = 0.0;
    sharedUniforms.uSonarRadius.value = 0.0;
    sharedUniforms.uEnableSightlineFade.value = 0.0;
    sharedUniforms.setFocusMechState([9999, 9999, 9999], [0, 0, 0]);
    scene.fog = new THREE.FogExp2(fogHex, fogDensity);
    scene.background = new THREE.Color(fogHex);
    syncOceanDomeFromAtmosphere({
      fogColor: scene.fog.color,
      waterColor: sharedUniforms.uWaterColor.value,
      causticStrength,
    });
    if (vfx?.sonarShellMesh) vfx.sonarShellMesh.visible = false;
  }

  function setupLookDevPreset(presetId) {
    activeLookDevPreset = presetId;
    clearLookDevStage();

    sharedUniforms.setOriginOffset(0, 0, 0);
    sharedUniforms.uSonarAlpha.value = 0.0;
    sharedUniforms.uSonarRadius.value = 0.0;
    if (vfx?.sonarShellMesh) vfx.sonarShellMesh.visible = false;

    const ctx = getContext();
    if (!presetId) {
      ctx.ui?.setScreen(ctx.inTitleMode ? 'TITLE' : ctx.isPaused ? 'PAUSED' : 'PLAYING');
      return;
    }

    if (!ctx.matchState) actions.ensureMatch();

    worldRoot.visible = false;
    if (chunkManager?.root) chunkManager.root.visible = false;
    lookdevStageGroup.visible = true;
    vfx?.setSurfaceCanopySuppressed(true);
    vfx?.setTacticalVfxVisible?.(false);
    if (vfx?.root) {
      vfx.root.visible = presetId !== 'character_hero' && presetId !== 'character_action_roster';
    }
    applyLookDevBufferSize(presetId !== 'ui_hud_and_menu');

    if (presetId === 'overall_gameplay') {
      actions.setModes({ inTitleMode: false, isPaused: false });
      ctx.ui?.setScreen('PLAYING');
      oceanDomeMesh.visible = true;

      scene.environmentIntensity = 1.75;
      if (hemiLight) hemiLight.intensity = 1.40;
      if (bounceLight) bounceLight.intensity = 0.72;
      heroFrontFill.intensity = 1.55;
      heroWarmRim.intensity = 1.45;
      if (sunLight) {
        sunLight.intensity = 3.8;
        sunLight.position.set(34, 42, -16);
      }

      const floor = makeTexturedSeabedDeck(125, 125, 'coral_sand', 36, true, {
        normalScale: 2.35,
        causticIntensity: 1.35,
        causticScale: 0.27,
      });
      floor.material.color.set('#b8d0d5');
      floor.position.set(6, -19.5, -28);
      lookdevStageGroup.add(floor);

      addStageProp('prop_coral_outcrop', [-14.5, -15.4, -15.5], 0.4, 1.05);
      addStageProp('prop_coral_outcrop', [-8.8, -15.8, -20.5], 1.7, 1.02);
      addStageProp('prop_coral_outcrop', [-2.2, -16.2, -24.5], 2.4, 0.95);
      addStageProp('prop_coral_outcrop', [15.5, -15.4, -26.5], 0.9, 1.15);
      addStageProp('prop_basalt_arch', [-17.5, -16.8, -25.0], 0.65, 1.35);
      addStageProp('prop_basalt_arch', [19.5, -17.2, -35.0], -0.45, 1.32);

      addStageProp('prop_scatter_coral_cluster', [-10.8, -15.8, -10.5], 0.7, 1.05);
      addStageProp('prop_scatter_basalt_slab', [-12.6, -16.8, -12.8], 1.4, 1.12);
      addStageProp('prop_scatter_sponge_rubble', [-6.4, -16.4, -14.8], 1.9, 1.02);
      addStageProp('prop_scatter_reef_boulder', [-13.4, -16.8, -16.5], 2.5, 1.08);
      addStageProp('prop_scatter_basalt_slab', [-3.6, -17.0, -19.2], 0.35, 1.05);
      addStageProp('prop_scatter_coral_cluster', [13.2, -17.4, -16.2], 2.1, 1.12);
      addStageProp('prop_scatter_reef_boulder', [15.4, -17.8, -19.8], 0.85, 1.16);
      addStageProp('prop_scatter_basalt_slab', [9.2, -18.4, -13.2], 1.3, 1.05);
      addStageProp('prop_scatter_sponge_rubble', [11.8, -18.4, -11.4], 0.5, 0.98);
      addStageProp('prop_scatter_reef_boulder', [6.4, -18.6, -10.8], 2.6, 0.85);
      addStageProp('prop_scatter_coral_cluster', [14.8, -18.2, -13.8], 1.8, 1.04);
      addStageProp('prop_scatter_basalt_slab', [17.4, -18.2, -17.0], 0.4, 1.18);

      addStageFloraCluster('seagrass', [
        { pos: [-10.6, -16.0, -9.8], yaw: 0.4, scale: 1.30 },
        { pos: [-6.8, -16.4, -14.2], yaw: 1.6, scale: 1.22 },
        { pos: [-2.8, -16.8, -20.5], yaw: 2.3, scale: 1.25 },
        { pos: [12.4, -17.8, -15.4], yaw: 0.9, scale: 1.22 },
        { pos: [8.4, -18.5, -11.8], yaw: 1.9, scale: 1.15 },
        { pos: [14.2, -18.2, -12.6], yaw: 2.8, scale: 1.28 },
      ]);
      addStageFloraCluster('seafan', [
        { pos: [-9.2, -15.8, -11.4], yaw: 0.8, scale: 1.28 },
        { pos: [-4.6, -16.5, -17.2], yaw: 2.1, scale: 1.22 },
        { pos: [14.0, -16.4, -22.2], yaw: -0.6, scale: 1.25 },
        { pos: [10.6, -18.3, -12.4], yaw: 1.4, scale: 1.18 },
        { pos: [15.8, -18.0, -15.2], yaw: 0.3, scale: 1.22 },
      ]);
      addStageFloraCluster('kelp', [
        { pos: [-15.2, -17.8, -28.5], yaw: 0.5, height: 15.5, scaleXZ: 1.15 },
        { pos: [17.2, -18.0, -30.5], yaw: 2.2, height: 16.0, scaleXZ: 1.18 },
      ]);
      addStageFishSchool([
        { pos: [-1.2, -5.2, -22.5], yaw: 1.15, scale: 0.62 },
        { pos: [0.4, -4.6, -23.8], yaw: 1.22, scale: 0.56 },
        { pos: [1.8, -5.4, -24.5], yaw: 1.10, scale: 0.66 },
        { pos: [-2.4, -5.8, -24.2], yaw: 1.18, scale: 0.54 },
        { pos: [3.2, -4.9, -26.0], yaw: 1.25, scale: 0.58 },
        { pos: [4.6, -5.6, -25.2], yaw: 1.12, scale: 0.52 },
      ]);

      addStageProp('prop_sunken_wreck', [8.4, -18.4, -22.5], Math.PI * 0.68, 1.18);

      const vistaBack = makeCurvedFeatheredVistaArc({
        radius: 56, height: 76, arcDeg: 118, repeatX: 2, normalScale: 1.45,
        url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
        normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
        opacity: 0.90, featherEdges: [0.16, 0.16, 0.22, 0.28], fogMix: 0.14,
      });
      vistaBack.position.set(12, -3, 6);
      lookdevStageGroup.add(vistaBack);

      const vistaFar = makeCurvedFeatheredVistaArc({
        radius: 74, height: 92, arcDeg: 126, repeatX: 2, normalScale: 1.45,
        url: './assets/vistas/vista_far_trench_albedo.png',
        normalUrl: './assets/vistas/vista_far_trench_normal.png',
        opacity: 0.88, featherEdges: [0.16, 0.16, 0.20, 0.26], fogMix: 0.20,
      });
      vistaFar.position.set(16, -2, 8);
      lookdevStageGroup.add(vistaFar);

      const vistaCaustics = makeCurvedFeatheredVistaArc({
        radius: 44, height: 82, arcDeg: 128,
        url: './assets/vistas/vista_surface_caustics_albedo.png',
        repeatX: 3, repeatY: 2, opacity: 0.58, additive: true, featherEdges: [0.24, 0.24, 0.34, 0.42],
      });
      vistaCaustics.position.set(18, 16, 4);
      lookdevStageGroup.add(vistaCaustics);

      const hero = addStageProp('breaker', [-7.2, -7.8, -6.2], -0.58, 1.14, { isActor: true });
      if (hero) {
        hero.root.rotation.order = 'YXZ';
        hero.root.rotation.set(-0.22, -0.58, -0.24);
        hero.animCtrl?.play('move', { fadeSec: 0.01 });
        hero.animCtrl?.mixer.update(0.18);
        hero.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.50);
            if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.34);
            if (m.normalMap) m.normalScale = new THREE.Vector2(0.75, 0.75);
            if (m.color) m.color.multiplyScalar(1.16);
          }
        });
      }
      const mechBackFill = new THREE.PointLight('#b4e6f8', 38, 16);
      mechBackFill.position.set(-9.5, -5.2, -2.5);
      lookdevStageGroup.add(mechBackFill);

      const crab = addStageProp('dredge_walker', [7.8, -13.2, -20.5], Math.PI * 0.85, 1.22, { isActor: true });
      if (crab) {
        crab.animCtrl?.play('hit_stagger', { fadeSec: 0.01 });
        crab.animCtrl?.mixer.update(0.2);
      }

      const torp = addStageProp('prop_harpoon_torpedo', [0.8, -9.8, -13.5], -0.56, 1.15, { isActor: false });
      if (torp) {
        torp.root.rotation.order = 'YXZ';
        torp.root.rotation.set(-0.18, -0.56, 0);
      }

      const sonarField = createSoftFresnelFieldMesh(5.25, '#38e8ff', sharedUniforms, {
        opacity: 0.72, pulseSpeed: 2.2, dashFreq: 10.0, ringRadius: 0.88, ringWidth: 0.06,
      });
      if (sonarField?.mesh) {
        sonarField.mesh.position.set(7.6, -13.0, -20.0);
        lookdevStageGroup.add(sonarField.mesh);
      }

      const blastLight = new THREE.PointLight('#ff9f2e', 58, 32);
      blastLight.position.set(6.6, -11.4, -18.2);
      lookdevStageGroup.add(blastLight);

      camera.fov = 52;
      camera.updateProjectionMatrix();
      camera.position.set(-7.6, -4.6, 2.8);
      camera.lookAt(3.2, -8.8, -16.5);
      syncLookDevWaterUniforms({ waterHex: '#1ea0b5', fogHex: '#136884', fogDensity: 0.0052, causticStrength: 0.82 });
      return;
    }

    if (presetId === 'environment_vista') {
      actions.setModes({ inTitleMode: false });
      ctx.ui?.setScreen('PLAYING');
      oceanDomeMesh.visible = true;

      scene.environmentIntensity = 0.80;
      if (hemiLight) hemiLight.intensity = 0.66;
      if (bounceLight) bounceLight.intensity = 0.32;
      heroFrontFill.intensity = 0.42;
      heroWarmRim.intensity = 0.62;
      if (sunLight) {
        sunLight.intensity = 2.35;
        sunLight.position.set(-34, 46, -12);
      }

      const floor = makeTexturedSeabedDeck(160, 160, 'coral_sand', 34, true, {
        normalScale: 2.3,
        causticIntensity: 1.25,
        causticScale: 0.25,
        heightFn: (x, z) => {
          const wz = z - 40.0;
          const shelfLeft = 1.0 - THREE.MathUtils.smoothstep(x, -12, 2);
          const rightVentRise = THREE.MathUtils.smoothstep(x, 6, 18) * THREE.MathUtils.smoothstep(wz, -34, -14);
          const canyonDrop = THREE.MathUtils.smoothstep(x, -5, 8) * (1.0 - rightVentRise * 0.72) * -4.5;
          const micro = Math.sin(x * 0.18) * Math.cos(wz * 0.15) * 1.1 + Math.sin(x * 0.48 + wz * 0.42) * 0.35;
          return shelfLeft * 2.4 + canyonDrop + rightVentRise * 2.5 + micro;
        },
        vertexColorFn: (x, _h, z) => {
          const wz = z - 40.0;
          const darkT = THREE.MathUtils.smoothstep(x, -9.5, 3.5);
          const deepBackT = THREE.MathUtils.smoothstep(-wz, 24.0, 60.0) * 0.38;
          const k = Math.min(1.0, Math.max(darkT, deepBackT));
          return [
            THREE.MathUtils.lerp(1.00, 0.30, k),
            THREE.MathUtils.lerp(1.02, 0.37, k),
            THREE.MathUtils.lerp(1.00, 0.43, k),
          ];
        },
      });
      floor.material.color.set('#3a5c6a');
      floor.position.set(0, -23.5, -40);
      lookdevStageGroup.add(floor);

      addStageProp('prop_coral_outcrop', [-16.8, -21.2, -16.5], 0.35, 0.98);
      addStageProp('prop_coral_outcrop', [-13.5, -21.6, -24.5], 2.2, 1.02);
      addStageProp('prop_scatter_coral_cluster', [-11.5, -21.0, -11.2], 0.6, 0.92);
      addStageProp('prop_scatter_sponge_rubble', [-8.8, -21.5, -12.4], 2.1, 0.88);
      addStageProp('prop_scatter_reef_boulder', [-13.8, -21.2, -12.8], 1.3, 0.95);
      addStageProp('prop_scatter_coral_cluster', [-5.8, -22.2, -13.2], 2.8, 0.88);
      addStageProp('prop_scatter_sponge_rubble', [-12.2, -21.6, -18.5], 0.9, 0.96);
      addStageProp('prop_scatter_basalt_slab', [-2.4, -23.4, -14.2], 0.7, 1.15);
      addStageProp('prop_scatter_reef_boulder', [0.8, -24.0, -13.5], 2.1, 1.05);
      addStageProp('prop_scatter_basalt_slab', [4.8, -24.4, -17.5], 1.1, 1.25);
      addStageProp('prop_scatter_basalt_slab', [6.2, -24.5, -23.0], 0.45, 1.32);
      addStageProp('prop_scatter_basalt_slab', [10.4, -23.4, -17.5], 1.95, 1.22);
      addStageProp('prop_scatter_basalt_slab', [16.8, -22.6, -18.5], 0.9, 1.24);
      addStageProp('prop_scatter_reef_boulder', [15.4, -23.0, -14.8], 1.6, 1.02);

      addStageFloraCluster('kelp', [
        { pos: [-8.6, -21.8, -19.5], yaw: 0.4, height: 22.5, scaleXZ: 1.25 },
        { pos: [-6.4, -22.2, -22.5], yaw: 2.3, height: 20.0, scaleXZ: 1.15 },
        { pos: [-11.0, -21.6, -22.2], yaw: 4.1, height: 19.5, scaleXZ: 1.14 },
        { pos: [-13.6, -21.8, -28.0], yaw: 1.2, height: 19.0, scaleXZ: 1.20 },
      ]);
      addStageFloraCluster('seagrass', [
        { pos: [-11.8, -21.0, -12.0], yaw: 0.5, scale: 1.22 },
        { pos: [-9.2, -21.4, -13.8], yaw: 1.9, scale: 1.18 },
        { pos: [-6.4, -22.0, -12.4], yaw: 3.2, scale: 1.14 },
        { pos: [-14.4, -21.2, -15.5], yaw: 4.5, scale: 1.25 },
        { pos: [-3.8, -22.8, -13.0], yaw: 1.2, scale: 1.08 },
      ]);
      addStageFloraCluster('seafan', [
        { pos: [-10.8, -21.0, -14.2], yaw: 0.8, scale: 1.18 },
        { pos: [-7.0, -21.8, -15.6], yaw: 2.4, scale: 1.12 },
        { pos: [-13.6, -21.0, -14.8], yaw: 1.1, scale: 1.20 },
      ]);
      addStageProp('prop_scatter_coral_cluster', [10.6, -23.4, -16.8], 0.4, 1.08);
      addStageProp('prop_scatter_sponge_rubble', [16.2, -23.1, -17.2], 2.2, 1.12);
      addStageProp('prop_scatter_coral_cluster', [12.4, -23.5, -15.6], 3.6, 0.96);
      addStageProp('prop_scatter_sponge_rubble', [17.8, -22.9, -19.8], 1.5, 1.04);
      addStageFishSchool([
        { pos: [-12.5, -11.2, -16.5], yaw: 1.35, scale: 0.65 },
        { pos: [-11.0, -10.5, -17.8], yaw: 1.28, scale: 0.58 },
        { pos: [-13.8, -11.8, -18.2], yaw: 1.42, scale: 0.62 },
        { pos: [-9.8, -11.4, -19.2], yaw: 1.30, scale: 0.54 },
        { pos: [-11.8, -12.3, -15.8], yaw: 1.38, scale: 0.56 },
        { pos: [-14.8, -10.9, -19.5], yaw: 1.25, scale: 0.60 },
        { pos: [-8.6, -12.0, -18.5], yaw: 1.32, scale: 0.52 },
      ]);

      const wreckInst = addStageProp('prop_sunken_wreck', [-5.4, -25.4, -31.2], Math.PI * 0.72, 0.95);
      if (wreckInst?.root) {
        wreckInst.root.rotation.z = -0.04;
        wreckInst.root.rotation.x = 0.03;
      }
      addStageProp('prop_basalt_arch', [12.0, -24.8, -34.5], 0.55, 1.22);
      addStageProp('prop_hydrothermal_vent', [13.5, -23.0, -18.8], 0.25, 1.22);

      const bossInst = addStageProp('charybdis_leviathan', [22, -7.8, -54], Math.PI * 0.65, 1.05, { isActor: true, rimHex: '#38bdf8' });
      if (bossInst?.root) {
        bossInst.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m.color) m.color.multiplyScalar(0.36);
            if (m.emissiveIntensity) m.emissiveIntensity *= 0.28;
          }
        });
      }

      const ventLight = new THREE.PointLight('#ff6b1c', 62, 24);
      ventLight.position.set(13.5, -17.2, -18.0);
      lookdevStageGroup.add(ventLight);

      const vistaSunbeams = makeCurvedFeatheredVistaArc({
        radius: 46, height: 76, arcDeg: 118,
        url: './assets/vistas/vista_surface_caustics_albedo.png',
        repeatX: 3, repeatY: 2, opacity: 0.34, additive: true, featherEdges: [0.20, 0.34, 0.36, 0.38],
      });
      vistaSunbeams.position.set(-10, 12, 4);
      lookdevStageGroup.add(vistaSunbeams);

      const vistaMid = makeCurvedFeatheredVistaArc({
        radius: 54, height: 74, arcDeg: 118, repeatX: 2, normalScale: 1.45,
        url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
        normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
        opacity: 0.80, featherEdges: [0.16, 0.16, 0.22, 0.26], fogMix: 0.16,
      });
      vistaMid.position.set(-6, -8, 6);
      lookdevStageGroup.add(vistaMid);

      const vistaFar = makeCurvedFeatheredVistaArc({
        radius: 86, height: 98, arcDeg: 126, repeatX: 2, normalScale: 1.45,
        url: './assets/vistas/vista_far_trench_albedo.png',
        normalUrl: './assets/vistas/vista_far_trench_normal.png',
        opacity: 0.86, featherEdges: [0.16, 0.16, 0.20, 0.24], fogMix: 0.20,
      });
      vistaFar.position.set(4, -12, 4);
      lookdevStageGroup.add(vistaFar);

      camera.fov = 56;
      camera.updateProjectionMatrix();
      camera.position.set(-3.2, -10.5, 4.2);
      camera.lookAt(3.5, -16.4, -27.0);
      syncLookDevWaterUniforms({ waterHex: '#0b4e68', fogHex: '#041c30', fogDensity: 0.0085, causticStrength: 0.54 });

      lookdevActiveVents = [{ id: 'lookdev_vent_main', x: 13.5, y: -23.0, z: -18.8, scale: 1.22 }];
      for (let step = 0; step < 30; step++) {
        vfx.syncHydrothermalVentPlumes(lookdevActiveVents, null, 0.055);
        vfx._updateVentPlumePuffs(0.055);
        vfx.vfxPool.update(0.055);
      }
      return;
    }

    if (presetId === 'environment_detail') {
      actions.setModes({ inTitleMode: false });
      ctx.ui?.setScreen('PLAYING');
      oceanDomeMesh.visible = true;

      scene.environmentIntensity = 1.25;
      if (hemiLight) hemiLight.intensity = 1.15;
      if (bounceLight) bounceLight.intensity = 0.65;
      heroFrontFill.intensity = 1.15;
      heroWarmRim.intensity = 1.25;
      if (sunLight) {
        sunLight.intensity = 3.05;
        sunLight.position.set(-28, 36, -10);
      }

      const floor = makeTexturedSeabedDeck(84, 84, 'coral_sand', 38, true, {
        normalScale: 2.35, causticIntensity: 1.40, causticScale: 0.28,
      });
      floor.material.color.set('#7b9ca6');
      floor.position.set(0, -14, -16);
      lookdevStageGroup.add(floor);

      addStageProp('prop_coral_outcrop', [-7.8, -14.2, -11.5], 0.5, 0.88);
      addStageProp('prop_coral_outcrop', [-7.0, -14.4, -18.5], 2.2, 0.96);
      addStageProp('prop_basalt_arch', [-8.4, -15.0, -23.5], 0.25, 0.95);
      addStageProp('prop_basalt_arch', [-2.2, -15.4, -27.5], 1.1, 1.0);
      const wreckInst = addStageProp('prop_sunken_wreck', [9.0, -15.0, -19.2], Math.PI * 0.62, 0.96);
      if (wreckInst?.root) {
        // v7 wreck now carries baked heavy corrosion & rust-drip PBR; warm neutral lift prevents double-darkening
        const rustTint = new THREE.Color('#d8cec2');
        wreckInst.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m.color && !m.emissiveIntensity) m.color.multiply(rustTint);
          }
        });
      }
      const vaultInst = addStageProp('prop_salvage_beacon', [1.15, -13.8, -8.5], Math.PI * 0.26, 1.12);
      if (vaultInst?.root) {
        vaultInst.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m.color) m.color.multiplyScalar(1.18);
          }
        });
      }

      addStageProp('prop_scatter_basalt_slab', [-3.4, -13.9, -4.4], 0.4, 0.78);
      addStageProp('prop_scatter_reef_boulder', [-2.0, -14.0, -5.6], 1.7, 0.46);
      addStageProp('prop_scatter_basalt_slab', [-0.7, -14.0, -3.6], 2.4, 0.42);
      addStageProp('prop_scatter_reef_boulder', [0.8, -14.0, -4.8], 0.8, 0.32);
      addStageProp('prop_scatter_coral_cluster', [4.2, -13.9, -4.4], 2.5, 0.68);
      addStageProp('prop_scatter_sponge_rubble', [2.8, -13.9, -4.2], 1.3, 0.54);
      addStageProp('prop_scatter_sponge_rubble', [-4.8, -13.9, -7.8], 0.9, 0.68);
      addStageProp('prop_scatter_reef_boulder', [2.8, -14.0, -6.5], 3.1, 0.38);
      addStageProp('prop_scatter_basalt_slab', [-1.8, -14.0, -9.8], 1.1, 0.45);
      addStageProp('prop_scatter_coral_cluster', [-3.6, -13.9, -11.2], 0.3, 0.65);

      addStageFloraCluster('kelp', [
        { pos: [-5.8, -14.1, -6.6], yaw: 0.6, height: 8.5, scaleXZ: 0.78 },
        { pos: [-5.0, -14.2, -13.2], yaw: 2.1, height: 10.0, scaleXZ: 0.85 },
        { pos: [7.2, -14.4, -17.0], yaw: 1.4, height: 9.5, scaleXZ: 0.82 },
      ]);
      addStageProp('prop_scatter_coral_cluster', [-3.4, -14.0, -10.8], 0.8, 0.72);
      addStageProp('prop_scatter_sponge_rubble', [3.2, -14.0, -9.8], 2.1, 0.64);
      addStageProp('prop_scatter_reef_boulder', [-5.0, -14.0, -8.8], 1.1, 0.42);
      addStageProp('prop_scatter_coral_cluster', [4.5, -14.0, -6.2], 2.6, 0.52);

      const vistaDetailFar = makeCurvedFeatheredVistaArc({
        radius: 44, height: 52, arcDeg: 112, repeatX: 2, normalScale: 1.45,
        url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
        normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
        opacity: 0.78, featherEdges: [0.18, 0.18, 0.24, 0.26], fogMix: 0.18,
      });
      vistaDetailFar.position.set(0, -4, 4);
      lookdevStageGroup.add(vistaDetailFar);

      const beaconGlow = new THREE.PointLight('#0ea5e9', 3.4, 11);
      beaconGlow.position.set(0.15, -11.45, -7.85);
      lookdevStageGroup.add(beaconGlow);

      // Subtle rising cyan bioluminescent beacon glow matching deep reef ambient balance
      const plumeGeo = new THREE.CylinderGeometry(0.85, 0.36, 2.75, 20, 1, true);
      plumeGeo.translate(0, 1.375, 0);
      const plumeMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color('#0891b2') } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec3 n = normalMatrix * normal;
            vN = n / max(length(n), 0.0001);
            vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
            float fadeY = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.28, 1.0, vUv.y));
            float alpha = clamp(pow(max(ndotv, 0.0001), 2.35) * fadeY * 0.16, 0.0, 0.20);
            if (alpha < 0.004) discard;
            gl_FragColor = vec4(uColor * 1.1, alpha);
          }
        `,
      });
      const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
      plumeMesh.position.set(1.15, -12.4, -8.5);
      plumeMesh.userData.isVFX = true;
      lookdevStageGroup.add(plumeMesh);

      camera.fov = 50;
      camera.updateProjectionMatrix();
      camera.position.set(-1.35, -9.8, 0.25);
      camera.lookAt(0.95, -12.8, -10.5);
      syncLookDevWaterUniforms({ waterHex: '#0d7388', fogHex: '#08324c', fogDensity: 0.0048, causticStrength: 0.92 });
      return;
    }

    if (presetId === 'character_hero') {
      oceanDomeMesh.visible = false;
      scene.fog = null;

      if (hemiLight) hemiLight.intensity = 1.65;
      heroFrontFill.color.set('#e2e8f0');
      heroFrontFill.intensity = 1.25;
      heroWarmRim.color.set('#fde68a');
      heroWarmRim.intensity = 1.05;

      if (!lookdevCyclorama) {
        lookdevCyclorama = createCalibratedLookDevCyclorama(scene, {
          topLinear: [0.278, 0.278, 0.28],
          midLinear: [0.266, 0.266, 0.269],
          floorLinear: [0.276, 0.276, 0.278],
          exposureCompensation: 1.0,
        });
      }
      if (lookdevCyclorama?.mesh?.material?.uniforms) {
        lookdevCyclorama.mesh.material.uniforms.uTop.value.set(0.278, 0.278, 0.28);
        lookdevCyclorama.mesh.material.uniforms.uMid.value.set(0.266, 0.266, 0.269);
        lookdevCyclorama.mesh.material.uniforms.uFloor.value.set(0.276, 0.276, 0.278);
      }
      lookdevCyclorama.setVisible(true, { x: 0, y: 2.34, z: 0 });

      const studioKey = new THREE.DirectionalLight('#fff3e0', 2.45);
      studioKey.position.set(-11, 14, 9);
      lookdevStageGroup.add(studioKey);
      const studioFill = new THREE.DirectionalLight('#dbeafe', 1.25);
      studioFill.position.set(11, 6, 12);
      lookdevStageGroup.add(studioFill);

      const views = [
        { x: -4.35, yaw: Math.PI },
        { x: -1.45, yaw: -Math.PI * 0.5 },
        { x: 1.45, yaw: 0 },
        { x: 4.35, yaw: Math.PI * 0.78 },
      ];
      for (const vw of views) {
        const inst = addStageProp('breaker', [vw.x, 0, 0], vw.yaw, 0.96, {
          isActor: true, rimHex: '#cbd5e1', applyUnderwater: false,
        });
        if (inst?.root) {
          inst.root.traverse((o) => {
            if (!o.isMesh || !o.material) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              const isV6Pbr = /_(Chassis|Hardware|OpticGlass)_PBR/i.test(String(m.name || ''));
              if (isV6Pbr) {
                // Preserve true 2K Cycles-baked PBR maps, bare titanium sheen & glossy optic glass
                m.envMapIntensity = /OpticGlass/i.test(String(m.name || '')) ? 1.25 : 0.96;
                continue;
              }
              if (m.color) m.color.multiplyScalar(0.95);
              if (m.normalMap) m.normalScale = new THREE.Vector2(0.85, 0.85);
              if (typeof m.roughness === 'number') m.roughness = 0.50;
              if (typeof m.metalness === 'number') m.metalness = 0.36;
              if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.18;
              if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
                const prevCompile = m.onBeforeCompile;
                const prevKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey.bind(m) : () => '';
                m.customProgramCacheKey = () => `${prevKey()}_hero_micro_v3`;
                m.onBeforeCompile = (shader, rdr) => {
                  if (typeof prevCompile === 'function') prevCompile(shader, rdr);
                  shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', '#include <common>\nvarying vec3 vHeroWPos;')
                    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvHeroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
                  shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nvarying vec3 vHeroWPos;')
                    .replace(
                      '#include <map_fragment>',
                      `#include <map_fragment>
                       float rw1 = sin(vHeroWPos.x * 28.0 + vHeroWPos.z * 19.0) * cos(vHeroWPos.y * 28.0 - vHeroWPos.x * 17.0);
                       float rw2 = sin(vHeroWPos.x * 54.0 - vHeroWPos.y * 48.0) * cos(vHeroWPos.z * 51.0 + vHeroWPos.y * 39.0);
                       diffuseColor.rgb *= (1.0 + 0.06 * rw1 + 0.03 * rw2);`
                    );
                };
                m.needsUpdate = true;
              }
            }
          });
        }
        const sh = createMechContactShadow(1.4, { opacity: 0.38, yOffset: 0.02 });
        if (sh?.mesh) {
          sh.mesh.position.set(vw.x, 0.02, 0);
          lookdevStageGroup.add(sh.mesh);
        }
      }
      camera.fov = 30;
      camera.updateProjectionMatrix();
      camera.position.set(0, 2.36, 14.0);
      camera.lookAt(0, 2.32, 0);
      return;
    }

    if (presetId === 'character_action_roster') {
      oceanDomeMesh.visible = false;
      scene.environmentIntensity = 0.65;
      if (hemiLight) hemiLight.intensity = 0.52;
      if (bounceLight) bounceLight.intensity = 0.28;
      scene.background = new THREE.Color('#091e30');
      scene.fog = new THREE.FogExp2('#091e30', 0.0065);

      heroFrontFill.color.set('#ccefff');
      heroFrontFill.intensity = 0.42;

      const hangarFloor = makeTexturedSeabedDeck(54, 36, 'rusted_hull', 16, false);
      hangarFloor.material.color.set('#18364c');
      hangarFloor.material.emissive = new THREE.Color('#05121d');
      hangarFloor.material.emissiveIntensity = 0.24;
      hangarFloor.material.normalScale.set(3.2, 3.2);
      hangarFloor.material.roughness = 0.48;
      hangarFloor.position.set(0, -0.1, -4);
      lookdevStageGroup.add(hangarFloor);

      const hangarBack = makeBackdropPanel(64, 34, './assets/textures/rusted_hull_albedo.png', './assets/textures/rusted_hull_normal.png', 14, 7);
      hangarBack.material.color.set('#112a3e');
      hangarBack.material.emissive = new THREE.Color('#061420');
      hangarBack.material.emissiveIntensity = 0.28;
      hangarBack.material.normalScale = new THREE.Vector2(3.2, 3.2);
      hangarBack.position.set(0, 10.5, -13.5);
      lookdevStageGroup.add(hangarBack);

      const keyL = new THREE.DirectionalLight('#fff5e4', 1.95);
      keyL.position.set(-13, 14, 5);
      lookdevStageGroup.add(keyL);
      const rimL = new THREE.DirectionalLight('#38bdf8', 1.55);
      rimL.position.set(13, 9, 4);
      lookdevStageGroup.add(rimL);
      const amberGlow = new THREE.PointLight('#ff9436', 28, 22);
      amberGlow.position.set(1.8, 2.4, 2.8);
      lookdevStageGroup.add(amberGlow);

      const rosterActors = [
        addStageProp('goliath', [-4.75, 0, 1.2], Math.PI - 0.24, 0.98, { isActor: true, applyUnderwater: false }),
        addStageProp('specter', [-2.0, 0, 1.85], Math.PI - 0.12, 0.98, { isActor: true, applyUnderwater: false }),
        addStageProp('dredge_walker', [1.6, 0, 1.55], Math.PI + 0.14, 0.98, { isActor: true, applyUnderwater: false }),
        addStageProp('manta_drone', [1.5, 3.35, -0.2], Math.PI + 0.24, 0.92, { isActor: true, applyUnderwater: false }),
        addStageProp('siren_angler', [4.75, 0.1, 1.2], Math.PI + 0.32, 1.0, { isActor: true, applyUnderwater: false }),
        addStageProp('charybdis_leviathan', [0.4, 4.1, -3.4], Math.PI * 0.78, 0.85, { isActor: true, applyUnderwater: false }),
      ];
      for (let idx = 0; idx < rosterActors.length; idx++) {
        const inst = rosterActors[idx];
        if (!inst?.root) continue;
        inst.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            const isV6Pbr = /_(Chassis|Hardware|OpticGlass)_PBR/i.test(String(m.name || ''));
            if (isV6Pbr) {
              m.envMapIntensity = /OpticGlass/i.test(String(m.name || '')) ? 1.25 : 0.96;
              continue;
            }
            if (idx === 5 && m.color) m.color.multiplyScalar(0.86);
            if (m.normalMap && m.normalScale) {
              const ns = Math.min(1.15, Math.max(0.65, Number(m.normalScale.x) || 0.95));
              m.normalScale = new THREE.Vector2(ns, ns);
            }
            if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
              const prevCompile = m.onBeforeCompile;
              const prevKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey.bind(m) : () => '';
              m.customProgramCacheKey = () => `${prevKey()}_roster_micro_v1`;
              m.onBeforeCompile = (shader, rdr) => {
                if (typeof prevCompile === 'function') prevCompile(shader, rdr);
                shader.vertexShader = shader.vertexShader
                  .replace('#include <common>', '#include <common>\nvarying vec3 vRosterWPos;')
                  .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRosterWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
                shader.fragmentShader = shader.fragmentShader
                  .replace('#include <common>', '#include <common>\nvarying vec3 vRosterWPos;')
                  .replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                     float rw1 = sin(vRosterWPos.x * 34.0 + vRosterWPos.z * 21.0) * cos(vRosterWPos.y * 34.0 - vRosterWPos.x * 19.0);
                     float rw2 = sin(vRosterWPos.x * 74.0 - vRosterWPos.y * 68.0) * cos(vRosterWPos.z * 71.0 + vRosterWPos.y * 53.0);
                     diffuseColor.rgb *= (1.0 + 0.11 * rw1 + 0.09 * rw2);`
                  );
              };
              m.needsUpdate = true;
            }
          }
        });
      }

      camera.fov = 36;
      camera.updateProjectionMatrix();
      camera.position.set(0, 3.35, 13.8);
      camera.lookAt(0, 2.95, -0.9);
      return;
    }

    if (presetId === 'ui_hud_and_menu') {
      actions.setModes({ inTitleMode: true, isPaused: false });
      ctx.ui?.setScreen('LOOKDEV_COMPOSITE');
      oceanDomeMesh.visible = true;

      const floor = makeTexturedSeabedDeck(96, 96, 'coral_sand', 16, true);
      floor.position.set(4, -18, -22);
      lookdevStageGroup.add(floor);

      addStageProp('prop_coral_outcrop', [-4.5, -16.5, -12.5], 0.6, 1.55);
      addStageProp('prop_coral_outcrop', [1.5, -17.0, -16.5], 1.4, 1.4);
      addStageProp('prop_coral_outcrop', [8.5, -17.0, -19.5], 2.0, 1.55);
      addStageProp('prop_basalt_arch', [11.5, -18.5, -32.0], -0.3, 1.15);

      addStageProp('prop_scatter_coral_cluster', [-3.4, -16.2, -9.5], 0.9, 1.12);
      addStageProp('prop_scatter_reef_boulder', [-6.2, -16.6, -10.4], 2.2, 1.25);
      addStageProp('prop_scatter_sponge_rubble', [-1.8, -16.8, -11.8], 1.4, 1.05);
      addStageFloraCluster('kelp', [
        { pos: [-5.4, -16.8, -13.8], yaw: 0.5, height: 12.5, scaleXZ: 1.05 },
        { pos: [-2.4, -17.2, -16.4], yaw: 2.3, height: 11.5, scaleXZ: 0.95 },
      ]);
      addStageFloraCluster('seagrass', [
        { pos: [-3.8, -16.4, -10.6], yaw: 0.7, scale: 1.15 },
        { pos: [-1.4, -16.9, -13.2], yaw: 1.9, scale: 1.10 },
        { pos: [6.8, -17.2, -16.5], yaw: 3.1, scale: 1.18 },
      ]);
      addStageFloraCluster('seafan', [
        { pos: [-4.9, -16.0, -11.2], yaw: 0.4, scale: 1.18 },
        { pos: [0.4, -16.8, -14.8], yaw: 2.0, scale: 1.12 },
      ]);
      addStageFishSchool([
        { pos: [-0.8, -8.8, -16.2], yaw: 1.25, scale: 0.55 },
        { pos: [0.5, -8.3, -17.5], yaw: 1.18, scale: 0.52 },
        { pos: [1.6, -9.1, -18.0], yaw: 1.30, scale: 0.58 },
        { pos: [-1.8, -9.4, -17.2], yaw: 1.22, scale: 0.50 },
      ]);

      const vistaUiMid = makeCurvedFeatheredVistaArc({
        radius: 50, height: 62, arcDeg: 142,
        url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
        normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
        opacity: 0.78, featherEdges: [0.20, 0.20, 0.24, 0.24], fogMix: 0.34,
      });
      vistaUiMid.position.set(1, -6, 2);
      lookdevStageGroup.add(vistaUiMid);

      const vistaUiCaustics = makeCurvedFeatheredVistaArc({
        radius: 38, height: 44, arcDeg: 120,
        url: './assets/vistas/vista_surface_caustics_albedo.png',
        repeatX: 3, repeatY: 2, opacity: 0.56, additive: true, featherEdges: [0.22, 0.22, 0.32, 0.16],
      });
      vistaUiCaustics.position.set(1, 2.5, 2);
      lookdevStageGroup.add(vistaUiCaustics);

      const hero = addStageProp('breaker', [3.3, -13.1, -8.8], Math.PI - 0.38, 1.06, { isActor: true });
      if (hero) {
        hero.animCtrl?.play('idle', { fadeSec: 0.01 });
        hero.animCtrl?.mixer.update(0.1);
      }

      camera.fov = 50;
      camera.updateProjectionMatrix();
      camera.position.set(-0.6, -10.2, 0.0);
      camera.lookAt(0.5, -11.0, -9.2);
      syncLookDevWaterUniforms({ waterHex: '#0e8598', fogHex: '#0b4462', fogDensity: 0.0052, causticStrength: 0.72 });
    }
  }

  function loadBookmarkScene(sceneId) {
    actions.ensureMatch();
    const ctx = getContext();
    const lp = ctx.lp;
    if (!lp || !ctx.matchState) return;

    activeLookDevPreset = null;
    clearLookDevStage();
    actions.setModes({ inTitleMode: false, isPaused: false });
    ctx.ui?.setScreen('PLAYING');

    if (sceneId === 'initial_spawn') {
      actions.setMood(0);
      lp.pos = [0, -16, 0];
      lp.yaw = 0;
      lp.pitch = -0.06;
    } else if (sceneId === 'kelp_ambush') {
      actions.setMood(0);
      const y = sampleSeabedHeight(18, -98, ctx.matchState.seed) + 12;
      lp.pos = [18, y, -98];
      lp.yaw = -0.15;
    } else if (sceneId === 'wreck_salvage') {
      actions.setMood(1);
      const mines = ctx.matchState.seaMines?.filter((m) => !m.detonated) || [];
      const targetMine = mines[0];
      if (targetMine?.pos) {
        lp.pos = [targetMine.pos[0] - 12, targetMine.pos[1] + 5.5, targetMine.pos[2] + 18];
        lp.yaw = Math.atan2(-(targetMine.pos[0] - lp.pos[0]), -(targetMine.pos[2] - lp.pos[2]));
        lp.pitch = -0.22;
      } else {
        const y = sampleSeabedHeight(42, -162, ctx.matchState.seed) + 12;
        lp.pos = [42, y, -162];
        lp.yaw = -0.25;
        lp.pitch = -0.22;
      }
    } else if (sceneId === 'canyon_2v2_clash') {
      actions.restartMatch({ mode: 'pvpve_2v2', operationId: 'pvpve_2v2', seed: 1337, roomCode: '2V2Q' });
      const nextCtx = getContext();
      const p = nextCtx.lp;
      const y = sampleSeabedHeight(110, -235, nextCtx.matchState.seed) + 16;
      p.pos = [110, y, -235];
      actions.setMood(1);
    } else if (sceneId === 'abyssal_leviathan_hunt') {
      actions.setMood(2);
      const boss = ctx.matchState.enemies.find((e) => e.archetype === 'charybdis_leviathan');
      if (boss) {
        lp.pos = [boss.pos[0] - 28, boss.pos[1] + 6, boss.pos[2] + 34];
        lp.yaw = Math.atan2(-(boss.pos[0] - lp.pos[0]), -(boss.pos[2] - lp.pos[2]));
        sharedUniforms.triggerSonarPulse(lp.pos, 320, 4.0);
      }
    } else if (sceneId === 'hero_closeup') {
      setupLookDevPreset('character_hero');
      return;
    }

    const activeP = getContext().lp;
    if (activeP) {
      chunkManager.ensureImmediateChunks(activeP.pos);
      chunkManager.update(activeP.pos, getContext().elapsedSec);
    }
  }

  return {
    getActivePreset: () => activeLookDevPreset,
    getActiveVents: () => lookdevActiveVents,
    clearActivePreset: () => {
      activeLookDevPreset = null;
      clearLookDevStage();
    },
    applyLookDevBufferSize,
    setupLookDevPreset,
    loadBookmarkScene,
  };
}
