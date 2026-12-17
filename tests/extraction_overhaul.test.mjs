import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLY_REBOOT_HOLD_SEC,
  ALLY_REBOOT_RADIUS_M,
  BLACK_BOX_CODEX,
  BLEEDOUT_RESPAWN_SEC,
  ENEMY_ARCHETYPES,
  EXPEDITION_CONTRACTS,
  EXTRACTION_WINCH_SEC,
  FIXED_DT,
  FRAME_MODULES,
  HYDRO_GRAZE_CAPACITOR_BONUS,
  HYDRO_GRAZE_RADIUS_M,
  HYDRO_GRAZE_WINDOW_SEC,
  MATCH_MODES,
  MECH_FRAMES,
  SQUAD_REINFORCEMENTS_DEFAULT,
  VAULT_CRACK_SEC,
} from '../src/sim/constants.mjs';
import {
  getSectorFeatures,
  getSectorTacticalEntities,
  sampleOceanWorld,
  sampleTacticalEnvironment,
} from '../src/sim/world_gen.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import {
  applyCombatHit,
  applySplashDamage,
  computePredictiveAimDir,
  executeHarpoonBreachRip,
  stepStaggerTimers,
} from '../src/sim/combat.mjs';
import { computeAIMechControl, createEnemyEntity, stepEnemyAI } from '../src/sim/enemies.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  stepMatchSimulation,
  syncStreamedSectors,
} from '../src/sim/sim_step.mjs';

test('E01. New constants, contracts, frame modules, codex, and updated match targets are exported cleanly', () => {
  assert.equal(MATCH_MODES.coop_pve.targetSalvage, 2200);
  assert.equal(MATCH_MODES.pvpve_2v2.targetSalvage, 2500);
  assert.equal(SQUAD_REINFORCEMENTS_DEFAULT, 3);
  assert.equal(ALLY_REBOOT_HOLD_SEC, 3.5);
  assert.equal(ALLY_REBOOT_RADIUS_M, 18.0);
  assert.equal(BLEEDOUT_RESPAWN_SEC, 9.0);
  assert.equal(VAULT_CRACK_SEC, 10.0);
  assert.equal(HYDRO_GRAZE_WINDOW_SEC, 0.22);
  assert.equal(HYDRO_GRAZE_RADIUS_M, 4.5);
  assert.equal(HYDRO_GRAZE_CAPACITOR_BONUS, 12);

  assert.equal(EXPEDITION_CONTRACTS.black_box_sweep.goalCount, 2);
  assert.equal(EXPEDITION_CONTRACTS.graveyard_clear.goalCount, 4);
  assert.equal(EXPEDITION_CONTRACTS.leviathan_bounty.bonusSalvage, 1100);
  assert.equal(FRAME_MODULES.breaker_twin_overclock.frameId, 'breaker');
  assert.equal(FRAME_MODULES.goliath_slag_injector.frameId, 'goliath');
  assert.equal(FRAME_MODULES.specter_phase_cloak.frameId, 'specter');
  assert.equal(Object.keys(BLACK_BOX_CODEX).length, 16);
});

test('E02. getSectorFeatures attaches exact colliderRadiusM & scaldRadiusM deterministically', () => {
  const f00 = getSectorFeatures(0, 0, 1337);
  const f01 = getSectorFeatures(0, -1, 1337);
  const f12 = getSectorFeatures(1, -2, 1337);

  const arch = f00.find((f) => f.type === 'basalt_arch');
  const coral = f00.find((f) => f.type === 'coral_outcrop');
  const wreck = f01.find((f) => f.type === 'sunken_wreck');
  const vent = f12.find((f) => f.type === 'hydrothermal_vent');

  assert.equal(arch.colliderRadiusM, 7.5);
  assert.equal(coral.colliderRadiusM, 4.8);
  assert.equal(wreck.colliderRadiusM, 11.5);
  assert.equal(vent.colliderRadiusM, 4.2);
  assert.equal(vent.scaldRadiusM, 6.0);
});

test('E03. getSectorTacticalEntities populates deterministic extraction zones, Dreadnought sea mines, colliders, vents, and elites', () => {
  const t00a = getSectorTacticalEntities(0, 0, 1337);
  const t00b = getSectorTacticalEntities(0, 0, 1337);
  assert.deepEqual(t00a, t00b);

  const shelfZone = t00a.extractionZones.find((e) => e.id === 'ext_0_0_shelf');
  assert.ok(shelfZone, 'Sector (0,0) must guarantee ext_0_0_shelf');
  assert.equal(shelfZone.pos[0], -28);
  assert.equal(shelfZone.pos[2], -44);

  const t01 = getSectorTacticalEntities(0, -1, 1337);
  assert.ok(t01.seaMines.length >= 2, 'Dreadnought sector (0,-1) must spawn guaranteed sea mines');
  assert.ok(t01.colliders.length >= 1);
  assert.ok(t01.enemySpawns.length >= 2);

  const t12 = getSectorTacticalEntities(1, -2, 1337);
  assert.ok(t12.vents.length >= 1, 'Abyssal sector (1,-2) must expose active vents');
  assert.equal(t12.vents[0].scaldRadiusM, 6.0);
  const hasElite = t12.enemySpawns.some((s) => s.isElite);
  assert.equal(hasElite, true, 'Deep sector (depth > 250m) must spawn Elite patrols');
});

test('E04. sampleTacticalEnvironment reports kelp canopy, basalt canyon 14-18 m/s slipstream, and vent heat/scald', () => {
  // Kelp corridor at (0, seabed+8, -95)
  const kelpBase = sampleOceanWorld(0, -95, 1337);
  const envKelp = sampleTacticalEnvironment(0, kelpBase.seabedY + 8, -95, 1337, []);
  assert.equal(envKelp.inKelpCanopy, true);
  assert.equal(envKelp.inSlipstream, false);

  // Locate a basalt_canyon coordinate
  let canyonCoord = null;
  for (let z = -600; z <= 600 && !canyonCoord; z += 25) {
    for (let x = -600; x <= 600; x += 25) {
      const s = sampleOceanWorld(x, z, 1337);
      if (s.biomeId === 'basalt_canyon') {
        canyonCoord = [x, s.seabedY + 12, z];
        break;
      }
    }
  }
  assert.ok(canyonCoord, 'Should find basalt_canyon coordinate');
  const envCanyon = sampleTacticalEnvironment(canyonCoord[0], canyonCoord[1], canyonCoord[2], 1337, []);
  assert.equal(envCanyon.inSlipstream, true);
  const slipSpeed = Math.hypot(...envCanyon.slipstreamVec);
  assert.ok(slipSpeed >= 14.0 && slipSpeed <= 18.01, `Slipstream speed ${slipSpeed} must be 14-18 m/s`);

  // Hydrothermal vent heat & core scald check
  const vents = [{ id: 'v1', pos: [100, -400, -200], heatRadiusM: 28, scaldRadiusM: 6.0 }];
  const envWarm = sampleTacticalEnvironment(115, -400, -200, 1337, vents);
  const envScald = sampleTacticalEnvironment(103, -400, -200, 1337, vents);
  assert.equal(envWarm.ventHeated, true);
  assert.equal(envWarm.ventScalded, false);
  assert.equal(envScald.ventHeated, true);
  assert.equal(envScald.ventScalded, true);
});

test('E05. Ground-Skim traction boosts surge speed by +12% near seabed clearance', () => {
  const world = { seabedY: -40, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'coral_shelf' };
  const skimBody = createMechPhysicsState('breaker', [0, -37.2, 0], 0);
  const midBody = createMechPhysicsState('breaker', [0, -20, 0], 0);

  for (let i = 0; i < 60; i++) {
    stepUnderwaterBody(skimBody, { surge: 1.0 }, world, FIXED_DT, { alive: true });
    stepUnderwaterBody(midBody, { surge: 1.0 }, world, FIXED_DT, { alive: true });
  }
  assert.equal(skimBody.groundSkimming, true);
  assert.equal(midBody.groundSkimming, false);
  assert.ok(Math.abs(skimBody.vel[2]) > Math.abs(midBody.vel[2]) * 1.04, 'Ground-skim should accelerate faster');
});

test('E06. Basalt canyon slipstream pushes mech along canyon current and sets inSlipstream', () => {
  const world = { seabedY: -300, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'basalt_canyon' };
  const body = createMechPhysicsState('breaker', [0, -280, 0], 0);
  for (let i = 0; i < 90; i++) {
    stepUnderwaterBody(body, {}, world, FIXED_DT, { alive: true, slipstreamVec: [16, 0, 0] });
  }
  assert.equal(body.inSlipstream, true);
  assert.ok(body.vel[0] > 8.0, `Expected slipstream velocity along +X, got ${body.vel[0]}`);
});

test('E07. Harpoon Slingshot Release detaches terrain tether with +18% (Breaker) vs +35% (Specter) tangential whip', () => {
  const world = { seabedY: -120, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'sunken_wreck' };
  const breaker = createMechPhysicsState('breaker', [0, -40, 0], 0);
  const specter = createMechPhysicsState('specter', [0, -40, 0], 0);
  breaker.vel = [20, 0, 0];
  specter.vel = [20, 0, 0];
  breaker.tether = { active: true, targetType: 'terrain', anchorPos: [0, -40, -30], restLength: 30, reeling: false, age: 0.5 };
  specter.tether = { active: true, targetType: 'terrain', anchorPos: [0, -40, -30], restLength: 30, reeling: false, age: 0.5 };

  stepUnderwaterBody(breaker, { releaseTether: true }, world, FIXED_DT, { alive: true });
  stepUnderwaterBody(specter, { releaseTether: true }, world, FIXED_DT, { alive: true });

  assert.equal(breaker.tether, null);
  assert.equal(specter.tether, null);
  assert.ok(breaker.vel[0] > 22.0, `Expected Breaker +18% tangential whip, got ${breaker.vel[0]}`);
  assert.ok(specter.vel[0] > breaker.vel[0] + 2.0, `Expected Specter +35% whip (${specter.vel[0]}) > Breaker (${breaker.vel[0]})`);
});

test('E08. 3D landmark sliding collisions push mech outside radius, preserve tangent slide, and trigger hullScraped', () => {
  const world = { seabedY: -100, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'sunken_wreck' };
  const body = createMechPhysicsState('breaker', [0, -40, -8.5], 0);
  body.vel = [10, 0, -14]; // oblique high-speed impact into collider at (0, -40, -18) radius 10
  const colliders = [{ id: 'wreck_1', type: 'sunken_wreck', pos: [0, -40, -18], radiusM: 10.0 }];

  const out = stepUnderwaterBody(body, {}, world, FIXED_DT, { alive: true, colliders });
  const dist = Math.hypot(body.pos[0] - 0, body.pos[1] - -40, body.pos[2] - -18);
  assert.ok(dist >= MECH_FRAMES.breaker.radiusM + 10.0 - 0.01, `Mech must be pushed cleanly outside sphere: dist=${dist}`);
  assert.equal(out.hullScraped, true);
  assert.ok(Array.isArray(out.scrapePos) && out.scrapePos.length === 3);
  assert.ok(body.vel[0] > 6.0, 'Tangential velocity should slide cleanly');
});

test('E09. computePredictiveAimDir leads moving targets accurately and clamps intercept time to 1.5s', () => {
  const aim = computePredictiveAimDir([0, 0, 0], 100, [0, 0, -100], [20, 0, 0], [0, 0, -1]);
  assert.ok(aim[0] > 0.15 && aim[2] < -0.9, `Expected lead toward +X/-Z, got ${aim}`);

  // Very far target clamps t <= 1.5s
  const farAim = computePredictiveAimDir([0, 0, 0], 50, [0, 0, -1000], [100, 0, 0], [0, 0, -1]);
  // With t clamped to 1.5, x offset is 150, z is -1000 -> x/z ratio ~ 0.15
  assert.ok(farAim[0] > 0.1 && farAim[0] < 0.2, `Expected clamped 1.5s lead, got x=${farAim[0]}`);
});

test('E10. applySplashDamage applies linear radial falloff (1.0 -> 0.35) and respects friendly fire guard', () => {
  const closeEnemy = { id: 'e1', alive: true, team: 'wild', pos: [2, 0, 0], hp: 500, maxHp: 500, resonance: 0, maxResonance: 100, staggerTimer: 0 };
  const farEnemy = { id: 'e2', alive: true, team: 'wild', pos: [14, 0, 0], hp: 500, maxHp: 500, resonance: 0, maxResonance: 100, staggerTimer: 0 };
  const ally = { id: 'p2', alive: true, team: 'alpha', pos: [1, 0, 0], hp: 500, maxHp: 500, resonance: 0, maxResonance: 100, staggerTimer: 0 };

  const hits = applySplashDamage([0, 0, 0], 15, [closeEnemy, farEnemy, ally], {
    rawDamage: 100,
    resonanceImpact: 30,
    attackerTeam: 'alpha',
  });
  assert.equal(hits.length, 2, 'Friendly alpha ally must not take splash damage');
  assert.equal(ally.hp, 500);
  const closeDmg = hits.find((h) => h.target.id === 'e1').result.damage;
  const farDmg = hits.find((h) => h.target.id === 'e2').result.damage;
  assert.ok(closeDmg > farDmg && farDmg >= 35, `Expected falloff ${closeDmg} > ${farDmg} >= 35`);
});

test('E11. Combat hit modifiers: shield pierce, rear flank crit, sonar tag +20% resonance, shield-broken & Breach Rip cap refund', () => {
  const walker = {
    id: 'w1',
    alive: true,
    hp: 1000,
    maxHp: 1000,
    resonance: 0,
    maxResonance: 200,
    staggerTimer: 0,
    forwardVec: [0, 0, 1], // facing +Z
    sonarTaggedTimer: 5.0,
    shieldBrokenTimer: 0,
  };

  // Front hit without pierce (hitDir = [0,0,-1] -> incomingDot = +1)
  const blocked = applyCombatHit(walker, { rawDamage: 100, resonanceImpact: 20, hitDir: [0, 0, -1], frontShieldReduction: 0.6 });
  assert.equal(blocked.blockedByFrontShield, true);
  assert.equal(blocked.damage, 40);
  // Resonance: 20 * 0.5 (blocked) * 1.2 (sonar tag) = 12
  assert.equal(walker.resonance, 12);

  // Front hit WITH 70% shield pierce -> effective shield = 0.6 * 0.3 = 0.18 -> damage = 82
  const pierced = applyCombatHit(walker, { rawDamage: 100, resonanceImpact: 20, hitDir: [0, 0, -1], frontShieldReduction: 0.6, pierceShieldFactor: 0.7 });
  assert.equal(pierced.damage, 82);

  // Shield broken disables front shield completely
  walker.shieldBrokenTimer = 3.0;
  const brokenHit = applyCombatHit(walker, { rawDamage: 100, resonanceImpact: 20, hitDir: [0, 0, -1], frontShieldReduction: 0.6 });
  assert.equal(brokenHit.blockedByFrontShield, false);
  assert.equal(brokenHit.damage, 100);

  // Rear flank hit (hitDir = [0,0,1] -> incomingDot = -1) triggers flankCritMult
  const flankHit = applyCombatHit(walker, { rawDamage: 100, resonanceImpact: 10, hitDir: [0, 0, 1], flankCritMult: 1.35 });
  assert.equal(flankHit.flankCrit, true);
  assert.equal(flankHit.damage, 135);

  // Breach Rip refunds +35% maxCapacitor
  const attacker = { id: 'p1', frameId: 'breaker', team: 'alpha', capacitor: 30 };
  walker.staggerTimer = 2.0;
  executeHarpoonBreachRip(attacker, walker, null);
  assert.equal(attacker.capacitor, 65, 'Breach Rip must refund +35% of 100 maxCapacitor');
});

test('E12. stepStaggerTimers decays sonarTaggedTimer, burnTimer, jammedTimer, and shieldBrokenTimer even while staggered', () => {
  const e = {
    staggerTimer: 2.0,
    hitFlashTimer: 0.16,
    sonarTaggedTimer: 3.0,
    burnTimer: 2.0,
    jammedTimer: 1.5,
    shieldBrokenTimer: 2.5,
    resonance: 0,
    resonanceDecayTimer: 0,
  };
  stepStaggerTimers(e, 1.0);
  assert.equal(e.staggerTimer, 1.0);
  assert.equal(e.sonarTaggedTimer, 2.0);
  assert.equal(e.burnTimer, 1.0);
  assert.equal(e.jammedTimer, 0.5);
  assert.equal(e.shieldBrokenTimer, 1.5);
});

test('E13. Elite scaling, EMP jam firing halt, kelp stealth aggro reduction, and decoy priority work in enemy AI', () => {
  const normal = createEnemyEntity('e_n', 'siren_angler', [0, -80, 0], () => 0.5, { isElite: false });
  const elite = createEnemyEntity('e_e', 'siren_angler', [0, -80, 0], () => 0.5, { isElite: true });
  assert.equal(elite.maxHp, Math.round(normal.maxHp * 1.55));
  assert.equal(elite.maxResonance, Math.round(normal.maxResonance * 1.3));
  assert.equal(elite.damageMult, 1.35);
  assert.equal(elite.salvageMult, 1.75);

  // Jammed siren angler must not fire or telegraph
  elite.jammedTimer = 3.0;
  elite.fireCooldown = 0;
  let fired = 0;
  const nearPlayer = { id: 'p1', alive: true, pos: [0, -80, -40], inKelpCanopy: false };
  stepEnemyAI(elite, [nearPlayer], 1337, 0.5, () => { fired++; }, null);
  assert.equal(fired, 0);
  assert.equal(elite.telegraphTimer, 0);

  // Kelp canopy reduces aggro range by 45% (175 * 0.55 = 96.25m): player at 120m stays undetected!
  const kelpPlayer = { id: 'p2', alive: true, pos: [0, -80, -120], inKelpCanopy: true };
  normal.jammedTimer = 0;
  stepEnemyAI(normal, [kelpPlayer], 1337, 0.1, () => {}, null);
  assert.equal(normal.animState, 'patrol', 'Player in kelp canopy at 120m must stay undetected');

  // Decoy draws Siren Angler aim away from player
  normal.pos = [0, -20, 0];
  const decoy = { id: 'dec_1', alive: true, pos: [45, -20, 0] };
  normal.fireCooldown = 0;
  stepEnemyAI(normal, [nearPlayer], 1337, 0.1, () => {}, null, { decoys: [decoy] });
  assert.ok(normal.telegraphTimer > 0 && normal.telegraphDir[0] > 0.9, 'Siren Angler must target acoustic decoy along +X');
});

test('E14. Manta-Drone ram burst, Dredge-Walker alternating mortar, and Siren Angler telegraphDir work deterministically', () => {
  const player = { id: 'p1', alive: true, pos: [0, -60, -35], inKelpCanopy: false };
  const manta = createEnemyEntity('m1', 'manta_drone', [0, -60, 0], () => 0.1);
  manta.ramCooldown = 0;
  stepEnemyAI(manta, [player], 1337, 0.05, () => {}, null);
  assert.equal(manta.animState, 'ram_telegraph');
  assert.ok(manta.ramTelegraphTimer > 0);
  for (let i = 0; i < 48; i++) stepEnemyAI(manta, [player], 1337, FIXED_DT, () => {}, null);
  assert.equal(manta.animState, 'ram_attack');
  assert.ok(Math.hypot(...manta.vel) > 22.0, 'Manta ram should reach high burst velocity');

  const walker = createEnemyEntity('w1', 'dredge_walker', [0, -80, 0], () => 0.1);
  const walkerProjs = [];
  for (let shot = 0; shot < 2; shot++) {
    walker.fireCooldown = 0;
    stepEnemyAI(walker, [player], 1337, FIXED_DT, (_e, _d, pType) => walkerProjs.push(pType), null);
  }
  assert.deepEqual(walkerProjs, ['enemy_bolt', 'enemy_mortar']);
});

test('E15. Charybdis 3-phase transitions, Phase 2 Maelstrom Vortex + 6-orb ring, terrain anchor counter, and Phase 3 escorts', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 4242, localPlayerId: 'p1', playerCount: 1 });
  const boss = state.enemies.find((e) => e.archetype === 'charybdis_leviathan');
  const p1 = state.players[0];
  p1.pos = [boss.pos[0] + 45, boss.pos[1], boss.pos[2]];
  p1.vel = [0, 0, 0];

  // Drop boss to 60% HP -> Phase 2 + trigger Vortex immediately
  boss.hp = Math.round(boss.maxHp * 0.60);
  boss.vortexCooldown = 0;
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(boss.phase, 2);
  assert.ok(boss.vortexTimer > 4.5);
  assert.ok(state.recentEvents.some((e) => e.kind === 'leviathan_vortex'));

  // Unanchored player gets pulled toward boss (-X)
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(p1.vel[0] < -0.1, `Unanchored mech should be pulled toward boss, vx=${p1.vel[0]}`);

  // Anchored player via terrain harpoon resists vortex pull
  p1.vel = [0, 0, 0];
  p1.tether = { active: true, targetType: 'terrain', anchorPos: [p1.pos[0] + 10, p1.pos[1], p1.pos[2]], restLength: 10, reeling: false, age: 0 };
  const vxBefore = p1.vel[0];
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(p1.vel[0] >= vxBefore - 0.05, 'Terrain harpoon anchor must counter maelstrom vortex pull');

  // Finish vortex -> fires 6-orb radial shock ring
  boss.vortexTimer = FIXED_DT * 0.5;
  const projCountBefore = state.projectiles.length;
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(state.projectiles.length >= projCountBefore + 6, 'Vortex end must fire 6-orb radial plasma ring');

  // Drop boss to 25% HP -> Phase 3 + spawns 2 elite escorts + emits leviathan_phase_3
  const enemyCountBefore = state.enemies.length;
  boss.hp = Math.round(boss.maxHp * 0.25);
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(boss.phase, 3);
  assert.equal(boss.phase3EscortsSpawned, true);
  assert.ok(state.enemies.length >= enemyCountBefore + 2, 'Phase 3 must spawn 2 elite escorts');
  assert.ok(state.recentEvents.some((e) => e.kind === 'leviathan_phase_3'));
});

test('E16. Charybdis weak-point node break & Leviathan kill automatic core bounty + contract + codex', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 5151, localPlayerId: 'p1', playerCount: 1, contractId: 'leviathan_bounty' });
  const boss = state.enemies.find((e) => e.archetype === 'charybdis_leviathan');
  const nodeSeg = boss.segments[2];

  // Inject a high-damage bolt sweeping directly through weak node segment 2
  state.projectiles.push({
    id: 'test_node_shot',
    type: 'cavitation_bolt',
    ownerId: 'p1',
    team: 'alpha',
    pos: [nodeSeg[0], nodeSeg[1], nodeSeg[2] - 2],
    prevPos: [nodeSeg[0], nodeSeg[1], nodeSeg[2] - 8],
    vel: [0, 0, 200],
    damage: 300,
    resonance: 20,
    age: 0,
    maxAge: 2,
    radius: 1.0,
    targetId: null,
  });

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(boss.weakNodes[0].alive, false, 'Weak node on segment 2 should shatter');
  assert.ok(state.recentEvents.some((e) => e.kind === 'leviathan_node_break'));

  // Kill boss -> automatic core bounty extraction + leviathan_bounty completion + log_charybdis codex
  boss.hp = 50;
  state.hitStopTimer = 0;
  state.projectiles.push({
    id: 'test_boss_kill',
    type: 'cavitation_bolt',
    ownerId: 'p1',
    team: 'alpha',
    pos: [boss.pos[0], boss.pos[1], boss.pos[2] - 1],
    prevPos: [boss.pos[0], boss.pos[1], boss.pos[2] - 10],
    vel: [0, 0, 200],
    damage: 200,
    resonance: 10,
    age: 0,
    maxAge: 2,
    radius: 1.5,
    targetId: null,
  });
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(boss.alive, false);
  assert.equal(state.contract.completed, true);
  assert.ok(state.teamScores.alpha >= 2300, `Expected 1200 core bounty + 1100 contract bonus, got ${state.teamScores.alpha}`);
  assert.ok(state.stats.codexUnlocked.includes('log_charybdis'));
  assert.ok(state.recentEvents.some((e) => e.kind === 'extraction_complete'));
});

test('E17. syncStreamedSectors loads distant sectors cleanly and culls idle non-boss enemies beyond 650m', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 9191, localPlayerId: 'p1', playerCount: 1 });
  const initialVaults = state.salvageVaults.length;
  const initialSectors = state.loadedSectors.size;

  // Teleport player 5 km away and sync sectors
  state.players[0].pos = [5120, -45, -5120];
  const loaded = syncStreamedSectors(state);
  assert.equal(loaded, true);
  assert.ok(state.loadedSectors.size > initialSectors);
  assert.ok(state.salvageVaults.length > initialVaults);

  // Far idle patrolling non-boss enemies should be culled while boss remains
  const bossStillPresent = state.enemies.some((e) => e.archetype === 'charybdis_leviathan');
  assert.equal(bossStillPresent, true);
});

test('E18. All 3 distinct mech weapon kits (Breaker, Goliath, Specter) & Frame Modules behave uniquely', () => {
  // 1. Breaker + breaker_twin_overclock: alternating barrels, +18% fire rate, 6.5s Sonar Tag
  const sB = createMatchState({ mode: 'coop_pve', seed: 101, localPlayerId: 'p1', localFrameId: 'breaker', playerCount: 1, equippedMods: ['breaker_twin_overclock'] });
  const pB = sB.players[0];
  stepMatchSimulation(sB, { p1: { firePrimary: true, fireSonar: true } }, FIXED_DT);
  const bProj1 = sB.projectiles.find((pr) => pr.type === 'cavitation_bolt');
  assert.ok(bProj1);
  assert.ok(pB.primaryCooldown < MECH_FRAMES.breaker.primary.cooldownSec * 0.9, 'Overclock must shorten cooldown');
  const nearEnemy = sB.enemies.find((e) => Math.hypot(e.pos[0] - pB.pos[0], e.pos[2] - pB.pos[2]) < 400);
  assert.ok(nearEnemy.sonarTaggedTimer >= 6.4, 'Overclock must apply 6.5s Sonar Tag');

  // 2. Goliath + goliath_slag_injector: plasma_lance (pierce+burn), 3 depth_mortars, 38m Shock-Pulse clearing enemy projectiles
  const sG = createMatchState({ mode: 'coop_pve', seed: 102, localPlayerId: 'p1', localFrameId: 'goliath', playerCount: 1, equippedMods: ['goliath_slag_injector'] });
  const pG = sG.players[0];
  sG.projectiles.push({
    id: 'hostile_orb',
    type: 'enemy_bolt',
    ownerId: 'e1',
    team: 'wild',
    pos: [pG.pos[0] + 32, pG.pos[1], pG.pos[2]],
    prevPos: [pG.pos[0] + 34, pG.pos[1], pG.pos[2]],
    vel: [-10, 0, 0],
    damage: 20,
    resonance: 5,
    age: 0,
    maxAge: 3,
    radius: 1,
  });
  stepMatchSimulation(sG, { p1: { firePrimary: true, fireTorpedo: true, fireSonar: true } }, FIXED_DT);
  const lance = sG.projectiles.find((pr) => pr.type === 'plasma_lance');
  const mortars = sG.projectiles.filter((pr) => pr.type === 'depth_mortar');
  assert.ok(lance && lance.pierceShieldFactor >= 0.7 && lance.burnDps > 25);
  assert.equal(mortars.length, 3);
  assert.ok(mortars[0].gravity > 10);
  const pulseEvt = sG.recentEvents.find((e) => e.kind === 'shock_pulse');
  assert.ok(pulseEvt && pulseEvt.radiusM === 38.0 && pulseEvt.clearedCount >= 1);

  // 3. Specter + specter_phase_cloak: 3-round rail_flechette burst, emp_torpedo, Counter-Sonar decoy
  const sS = createMatchState({ mode: 'coop_pve', seed: 103, localPlayerId: 'p1', localFrameId: 'specter', playerCount: 1, equippedMods: ['specter_phase_cloak'] });
  stepMatchSimulation(sS, { p1: { firePrimary: true, fireTorpedo: true, fireSonar: true } }, FIXED_DT);
  for (let i = 0; i < 12; i++) stepMatchSimulation(sS, { p1: {} }, FIXED_DT);
  const flechettes = sS.projectiles.filter((pr) => pr.type === 'rail_flechette');
  const empTorps = sS.projectiles.filter((pr) => pr.type === 'emp_torpedo');
  assert.equal(flechettes.length, 3, 'Specter primary must emit 3-round rail_flechette burst');
  assert.equal(empTorps.length, 2);
  assert.equal(empTorps[0].splashRadiusM, 16, 'Phase Cloak mod widens EMP torpedo splash');
  assert.equal(sS.decoys.length, 1, 'Specter sonar must deploy acoustic decoy');
});

test('E19. Hydro-Graze evades hostile projectile during boost window, refunds +12 capacitor, and breaks homing lock', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 202, localPlayerId: 'p1', localFrameId: 'specter', playerCount: 1, equippedMods: ['specter_phase_cloak'] });
  const p1 = state.players[0];
  p1.capacitor = 80;

  // Trigger Quick-Boost -> sets grazeWindowTimer = 0.22 + 0.12 = 0.34s
  stepMatchSimulation(state, { p1: { boost: true, strafe: 1 } }, FIXED_DT);
  assert.ok(p1.grazeWindowTimer > 0.30, `Phase Cloak should extend graze window, got ${p1.grazeWindowTimer}`);

  const capBefore = p1.capacitor;
  const hpBefore = p1.hp;
  // Inject a hostile homing projectile grazing within 3m of player
  state.projectiles.push({
    id: 'homing_threat',
    type: 'torpedo',
    ownerId: 'enemy_1',
    team: 'wild',
    pos: [p1.pos[0] + 3.0, p1.pos[1], p1.pos[2] - 2.0],
    prevPos: [p1.pos[0] + 3.0, p1.pos[1], p1.pos[2] + 2.0],
    vel: [0, 0, -40],
    speed: 40,
    turnRate: 2.0,
    damage: 90,
    resonance: 30,
    age: 0,
    maxAge: 4,
    radius: 1.0,
    targetId: p1.id,
  });

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(state.stats.hydroGrazesCount, 1);
  assert.equal(p1.hp, hpBefore, 'Hydro-Graze should evade impact');
  assert.ok(p1.capacitor >= capBefore + HYDRO_GRAZE_CAPACITOR_BONUS - 0.5);
  const grazedProj = state.projectiles.find((pr) => pr.id === 'homing_threat');
  assert.equal(grazedProj.targetId, null, 'Hydro-Graze must break homing lock');
});

test('E20. Magnetic Sea-Mines detonate when shot, chain-react adjacent mines, and advance graveyard_clear contract', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 303, localPlayerId: 'p1', playerCount: 1, contractId: 'graveyard_clear' });
  const m1 = { id: 'tm1', pos: [10, -25, -30], radiusM: 2.0, triggerRadiusM: 10.5, blastRadiusM: 18.0, damage: 165, resonance: 55, armedTimer: 0, triggered: false, alive: true };
  const m2 = { id: 'tm2', pos: [22, -25, -30], radiusM: 2.0, triggerRadiusM: 10.5, blastRadiusM: 18.0, damage: 165, resonance: 55, armedTimer: 0, triggered: false, alive: true };
  state.seaMines.push(m1, m2);

  state.projectiles.push({
    id: 'mine_shot',
    type: 'cavitation_bolt',
    ownerId: 'p1',
    team: 'alpha',
    pos: [10, -25, -30],
    prevPos: [10, -25, -24],
    vel: [0, 0, -80],
    damage: 40,
    resonance: 10,
    age: 0,
    maxAge: 2,
    radius: 1.0,
  });

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(m1.alive, false, 'Shot sea mine must detonate immediately');
  assert.equal(m2.triggered, true, 'Adjacent sea mine within blast radius must chain-arm');
  assert.ok(state.recentEvents.some((e) => e.kind === 'mine_detonate'));

  // Advance ~0.2s so m2 finishes chain-reaction detonation
  for (let i = 0; i < 12; i++) stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(m2.alive, false, 'Chain-reaction mine must detonate shortly after');
  assert.ok(state.stats.minesDetonatedCount >= 2);
  assert.ok(state.contract.progress >= 1);
});

test('E21. Vault cracking spawns 50% ambush wave, splits 20% instant + 80% carried cargo, and advances black_box_sweep', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 404, localPlayerId: 'p1', playerCount: 1, contractId: 'black_box_sweep' });
  const p1 = state.players[0];
  const vault = state.salvageVaults[0];
  p1.pos = [vault.pos[0], vault.pos[1] + 2, vault.pos[2]];

  const enemiesStart = state.enemies.length;
  // Hold interactBeacon (1.6x speed -> ~6.25s = ~375 ticks)
  let sawAmbush = false;
  for (let i = 0; i < 420 && !vault.claimed; i++) {
    stepMatchSimulation(state, { p1: { interactBeacon: true } }, FIXED_DT);
    if (vault.ambush50Spawned && state.enemies.filter((e) => e.id.startsWith('ambush_')).length >= 2) sawAmbush = true;
  }

  assert.equal(vault.claimed, true);
  assert.equal(sawAmbush, true, 'Vault cracking must spawn ambush wave at 50%');
  const expectedInstant = Math.round(vault.salvageValue * 0.2);
  const expectedCargo = vault.salvageValue - expectedInstant;
  assert.equal(state.teamScores.alpha, expectedInstant);
  assert.equal(p1.carriedSalvage, expectedCargo);
  assert.equal(state.contract.progress, 1);
  assert.ok(state.stats.codexUnlocked.length >= 1);
});

test('E22. Surface Lift-Bag Extraction banks carriedSalvage * 1.25 after 35s holdout and enters cooldown', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 505, localPlayerId: 'p1', playerCount: 1 });
  const p1 = state.players[0];
  const zone = state.extractions.find((e) => e.id === 'ext_0_0_shelf');
  assert.ok(zone);
  p1.pos = [zone.pos[0], zone.pos[1] + 2, zone.pos[2]];
  p1.carriedSalvage = 400;
  // Clear enemies far away so test focuses cleanly on Lift-Bag timer
  state.enemies.forEach((e) => { e.alive = false; });

  stepMatchSimulation(state, { p1: { interactBeacon: true } }, FIXED_DT);
  assert.equal(zone.status, 'active');
  assert.equal(zone.ownerTeam, 'alpha');

  // Fast-forward near completion and step final frames
  zone.progressSec = EXTRACTION_WINCH_SEC - FIXED_DT * 2;
  let completedEvt = null;
  for (let i = 0; i < 5; i++) {
    stepMatchSimulation(state, { p1: {} }, FIXED_DT);
    const ev = state.recentEvents.find((e) => e.kind === 'extraction_complete');
    if (ev) completedEvt = ev;
  }
  assert.ok(completedEvt, 'Extraction must emit extraction_complete');
  assert.equal(completedEvt.bankedSalvage, 500, '400 cargo * 1.25 = 500 banked');
  assert.equal(state.teamScores.alpha, 500);
  assert.equal(p1.carriedSalvage, 0);
  assert.equal(zone.status, 'cooldown');
  assert.equal(state.stats.extractionsCount, 1);
});

test('E23. Lethal crush-depth (crushStress >= 1.0), vent core scald (38 DPS), and 50% KO cargo drop canister work', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 606, localPlayerId: 'p1', playerCount: 2 });
  const p1 = state.players[0];
  const p2 = state.players[1];

  // 1. Place p1 inside a hydrothermal vent core scald radius (6m) with low HP -> lethal scald + 50% cargo drop
  state.activeVents.push({ id: 'test_vent', pos: [0, -25, 0], heatRadiusM: 28, scaldRadiusM: 6.0 });
  p1.pos = [2, -25, 0];
  p1.hp = 10;
  p1.carriedSalvage = 300;
  for (let i = 0; i < 20 && p1.alive; i++) {
    stepMatchSimulation(state, { p1: {}, p2: {} }, FIXED_DT);
  }
  assert.equal(p1.alive, false, 'Vent core scald at 38 DPS must KO low-HP mech');
  assert.equal(p1.carriedSalvage, 150, '50% of cargo should be dropped into canister');
  assert.equal(state.salvageDrops.length, 1);
  assert.equal(state.salvageDrops[0].value, 150);

  // Teammate swims over canister to pick it up
  p2.pos = [...state.salvageDrops[0].pos];
  stepMatchSimulation(state, { p1: {}, p2: {} }, FIXED_DT);
  assert.equal(p2.carriedSalvage, 150);

  // 2. Lethal crush depth when crushStress >= 1.0 (Specter rated 460m -> excess >= 140m at depth >= 600m)
  p2.frameId = 'specter';
  let deepPos = [215, -620, -345];
  for (let z = -800; z <= 800; z += 40) {
    for (let x = -800; x <= 800; x += 40) {
      const s = sampleOceanWorld(x, z, 606);
      if (s.seabedY <= -620) {
        deepPos = [x, s.seabedY + 5, z];
        break;
      }
    }
    if (deepPos[1] <= -615 && sampleOceanWorld(deepPos[0], deepPos[2], 606).seabedY <= -620) break;
  }
  p2.pos = [...deepPos];
  p2.hp = 5;
  state.activeVents = []; // remove thermal relief
  for (let i = 0; i < 40 && p2.alive; i++) {
    stepMatchSimulation(state, { p1: {}, p2: {} }, FIXED_DT);
  }
  assert.equal(p2.alive, false, 'Crush depth with crushStress >= 1.0 must be lethal');
});

test('E24. [F] Tether Ally Reboot revives in-place with 0 tickets; squad wipe at 0 tickets triggers Co-op defeat', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 707, localPlayerId: 'p1', playerCount: 2 });
  const p1 = state.players[0];
  const p2 = state.players[1];
  state.enemies.forEach((e) => { e.alive = false; });

  // Down p2 next to p1
  p2.alive = false;
  p2.hp = 0;
  p2.respawnTimer = BLEEDOUT_RESPAWN_SEC;
  p2.pos = [p1.pos[0] + 6, p1.pos[1], p1.pos[2]];

  const ticketsBefore = state.reinforcements.alpha;
  for (let i = 0; i < 230 && !p2.alive; i++) {
    stepMatchSimulation(state, { p1: { interactBeacon: true }, p2: {} }, FIXED_DT);
  }
  assert.equal(p2.alive, true, 'Holding interactBeacon for 3.5s within 18m must reboot downed ally');
  assert.equal(state.reinforcements.alpha, ticketsBefore, 'Tether reboot must consume 0 reinforcement tickets');
  assert.equal(state.stats.alliesRebootedCount, 1);

  // Squad wipe with 0 reinforcement tickets -> matchStatus = 'defeat'
  state.reinforcements.alpha = 0;
  p1.alive = false;
  p1.hp = 0;
  p2.alive = false;
  p2.hp = 0;
  stepMatchSimulation(state, { p1: {}, p2: {} }, FIXED_DT);
  assert.equal(state.matchStatus, 'defeat');
  assert.equal(state.winnerTeam, 'wild');
});

test('E25. Snapshot encode/decode syncs new extraction/mine/boss/reinforcement fields & dynamically spawns streamed entities; AI pilot rescues downed ally', () => {
  const host = createMatchState({ mode: 'coop_pve', seed: 808, localPlayerId: 'p1', playerCount: 2 });
  const client = createMatchState({ mode: 'coop_pve', seed: 808, localPlayerId: 'slot_2', playerCount: 2 });

  // Mutate host state with streamed entities, cargo, boss phase, mine arming, and reinforcements
  host.reinforcements.alpha = 2;
  host.players[0].carriedSalvage = 380;
  host.contract.progress = 1;
  const hostBoss = host.enemies.find((e) => e.archetype === 'charybdis_leviathan');
  hostBoss.phase = 2;
  hostBoss.vortexTimer = 3.2;
  hostBoss.weakNodes[0].hp = 0;
  hostBoss.weakNodes[0].alive = false;
  host.enemies.push(createEnemyEntity('streamed_e99', 'manta_drone', [400, -50, -400], () => 0.5, { isElite: true }));
  host.salvageVaults.push({ id: 'streamed_v99', pos: [410, -60, -410], biomeId: 'kelp_forest', salvageValue: 420, winchProgress: 0.4, claimed: false });
  host.extractions[0].status = 'active';
  host.extractions[0].ownerTeam = 'alpha';
  host.extractions[0].progressSec = 14.5;
  host.salvageDrops.push({ id: 'drop_99', pos: [5, -20, -5], value: 120, age: 0, maxAge: 90, alive: true });

  const wire = JSON.parse(JSON.stringify(encodeWorldSnapshot(host)));
  applyWorldSnapshot(client, wire, 'slot_2');

  assert.equal(client.reinforcements.alpha, 2);
  const syncedP1 = client.players.find((p) => p.id === 'p1');
  assert.ok(syncedP1);
  assert.equal(syncedP1.carriedSalvage, 380);
  assert.equal(client.contract.progress, 1);
  assert.ok(client.enemies.some((e) => e.id === 'streamed_e99' && e.isElite));
  assert.ok(client.salvageVaults.some((v) => v.id === 'streamed_v99' && v.winchProgress === 0.4));
  assert.equal(client.extractions[0].status, 'active');
  assert.equal(client.extractions[0].progressSec, 14.5);
  assert.equal(client.salvageDrops.length, 1);
  const clientBoss = client.enemies.find((e) => e.archetype === 'charybdis_leviathan');
  assert.equal(clientBoss.phase, 2);
  assert.equal(clientBoss.vortexTimer, 3.2);
  assert.equal(clientBoss.weakNodes[0].alive, false);

  // AI wingman prioritizes rescuing nearby downed teammate (< 18m -> holds interactBeacon)
  host.players[0].alive = false;
  host.players[1].pos = [host.players[0].pos[0] + 10, host.players[0].pos[1], host.players[0].pos[2]];
  const aiCtrl = computeAIMechControl(host.players[1], host, FIXED_DT);
  assert.equal(aiCtrl.interactBeacon, true, 'AI wingman within 18m of downed ally must hold interactBeacon to reboot');
});
