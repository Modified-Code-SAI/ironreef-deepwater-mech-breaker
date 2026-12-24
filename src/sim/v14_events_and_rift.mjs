// Ironreef v14.0: Dynamic Mid-Dive World Events & Endless Abyssal Rift Endgame Engine.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Seeded PRNG only; <= 350 LOC).

import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';
import { spawnWorldLootDrop } from './v13_dopamine_combo_engine.mjs';

export const V14_WORLD_EVENTS = Object.freeze([
  Object.freeze({
    id: 'evt_convoy_raid', kind: 'kill_targets', title: 'CARTEL SUPPLY CONVOY',
    subtitle: 'Destroy the armored Salvage Convoy for Sovereign Loot & Alloy',
    durationSec: 85, targetCount: 3, rewardCr: 520, rewardAlloy: 24, rewardXp: 240,
    factionId: 'deep_salvagers', repGain: 140, colorHex: '#F59E0B',
  }),
  Object.freeze({
    id: 'evt_sos_defense', kind: 'hold_zone', title: 'SURVEY POD DISTRESS SOS',
    subtitle: 'Stay within 55m of the Pelagic distress pod for 20s',
    durationSec: 70, holdTargetSec: 20, rewardCr: 480, rewardAlloy: 16, rewardXp: 220,
    factionId: 'pelagic_union', repGain: 180, colorHex: '#22D3EE',
  }),
  Object.freeze({
    id: 'evt_lure_spire', kind: 'kill_targets', title: 'ACOUSTIC LURE SABOTAGE',
    subtitle: 'Neutralize Kestrel’s Siren Lure Guardian before the swarm arrives',
    durationSec: 75, targetCount: 2, rewardCr: 440, rewardAlloy: 20, rewardXp: 230,
    factionId: 'archivist_circle', repGain: 160, colorHex: '#F43F5E',
  }),
  Object.freeze({
    id: 'evt_biolum_bloom', kind: 'bloom_buff', title: 'BIOLUMINESCENT BLOOM SURGE',
    subtitle: 'Harmonic plankton bloom: +45% Cap Regen · +20% Cooling · 2x Alloy',
    durationSec: 40, rewardCr: 220, rewardAlloy: 12, rewardXp: 140,
    factionId: 'archivist_circle', repGain: 90, colorHex: '#34D399',
  }),
]);

export const V14_RIFT_AFFIXES = Object.freeze([
  Object.freeze({ id: 'overcharged', label: 'OVERCHARGED SWARM', desc: 'Hostiles +18% fire tempo · +35% Alloy loot', alloyMult: 1.35 }),
  Object.freeze({ id: 'golden_frenzy', label: 'GOLDEN SALVAGE FRENZY', desc: '+50% Credit & Style payouts · Armored elites', alloyMult: 1.25 }),
  Object.freeze({ id: 'resonance_surge', label: 'RESONANCE OVERDRIVE', desc: '+30% Stagger buildup · Heavy Breach Rip rewards', alloyMult: 1.30 }),
  Object.freeze({ id: 'apex_breach', label: 'APEX LEVIATHAN BREACH', desc: 'Boss-class champion leads every Rift wave', alloyMult: 1.55 }),
  Object.freeze({ id: 'abyssal_calm', label: 'HARMONIC SURGE', desc: '+30% Capacitor regen · High-density elite packs', alloyMult: 1.40 }),
]);

export function createDefaultV14EventAndRiftState(saved = null) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    cooldownSec: Number.isFinite(s.cooldownSec) ? Math.max(0, s.cooldownSec) : 48,
    eventSeq: Math.max(0, Math.floor(Number(s.eventSeq) || 0)),
    activeEvent: null,
    totalEventsCleared: Math.max(0, Math.floor(Number(s.totalEventsCleared) || 0)),
    riftActive: false,
    riftFloor: Math.max(1, Math.floor(Number(s.riftFloor) || 1)),
    bestRiftFloor: Math.max(0, Math.floor(Number(s.bestRiftFloor) || 0)),
    riftKills: 0,
    riftGoalKills: 4,
    riftTimerSec: 0,
    riftAffixId: 'overcharged',
    riftSpawnIds: [],
    bloomBuffRemSec: 0,
  };
}

export function extractV14SaveData(st) {
  if (!st) return { totalEventsCleared: 0, bestRiftFloor: 0 };
  return {
    totalEventsCleared: Math.max(0, Math.floor(Number(st.totalEventsCleared) || 0)),
    bestRiftFloor: Math.max(0, Math.floor(Number(st.bestRiftFloor) || 0)),
  };
}

function spawnPackEnemy(state, { id, archetype, pos, hpScale = 1.0, mutator = null, tag = 'v14_evt' }) {
  if (!Array.isArray(state.enemies)) return null;
  if (state.enemies.some((e) => e.id === id && e.alive)) return null;
  const e = createEnemyEntity(id, archetype || 'manta_drone', pos, state._rng, { isElite: true });
  e.maxHp = Math.round(e.maxHp * hpScale);
  e.hp = e.maxHp;
  e.isElite = true;
  e._v14Tag = tag;
  if (mutator) assignEliteMutator(e, mutator);
  state.enemies.push(e);
  return e;
}

export function triggerV14WorldEvent(state, eventId = null) {
  const v14 = state?.v14Events;
  const lp = state?.players?.[0];
  if (!v14 || !lp || v14.activeEvent) return { ok: false, reason: 'busy' };

  const rng = mulberry32(hashStringSeed(`v14evt_${state.seed || 1337}_${v14.eventSeq}`) >>> 0);
  const meta = eventId
    ? V14_WORLD_EVENTS.find((e) => e.id === eventId) || V14_WORLD_EVENTS[0]
    : V14_WORLD_EVENTS[Math.floor(rng() * V14_WORLD_EVENTS.length)];

  v14.eventSeq += 1;
  const angle = rng() * Math.PI * 2;
  const dist = 42 + rng() * 18;
  const ex = lp.pos[0] + Math.cos(angle) * dist;
  const ez = lp.pos[2] + Math.sin(angle) * dist;
  const gy = sampleSeabedHeight(ex, ez, state.seed || 1337);
  const ey = Math.min(-14, Math.max(gy + 6.5, lp.pos[1]));
  const anchorPos = [Math.round(ex * 10) / 10, Math.round(ey * 10) / 10, Math.round(ez * 10) / 10];
  const spawnIds = [];

  if (meta.id === 'evt_convoy_raid') {
    const archetypes = ['dredge_walker', 'manta_drone', 'manta_drone'];
    for (let i = 0; i < archetypes.length; i++) {
      const sid = `v14_convoy_${v14.eventSeq}_${i}`;
      const offX = (i - 1) * 11;
      const e = spawnPackEnemy(state, {
        id: sid, archetype: archetypes[i],
        pos: [anchorPos[0] + offX, anchorPos[1], anchorPos[2] - i * 6],
        hpScale: i === 0 ? 1.45 : 1.05, mutator: i === 0 ? 'brine_carapace' : null, tag: `evt_${v14.eventSeq}`,
      });
      if (e) spawnIds.push(sid);
    }
  } else if (meta.id === 'evt_lure_spire') {
    const archs = ['siren_angler', 'manta_drone'];
    for (let i = 0; i < archs.length; i++) {
      const sid = `v14_lure_${v14.eventSeq}_${i}`;
      const e = spawnPackEnemy(state, {
        id: sid, archetype: archs[i],
        pos: [anchorPos[0] + i * 10, anchorPos[1], anchorPos[2]],
        hpScale: i === 0 ? 1.55 : 1.1, mutator: 'sonar_jammer', tag: `evt_${v14.eventSeq}`,
      });
      if (e) spawnIds.push(sid);
    }
  } else if (meta.id === 'evt_sos_defense') {
    const sid = `v14_sos_${v14.eventSeq}_0`;
    const e = spawnPackEnemy(state, {
      id: sid, archetype: 'manta_drone',
      pos: [anchorPos[0] + 12, anchorPos[1], anchorPos[2] + 8],
      hpScale: 1.1, tag: `evt_${v14.eventSeq}`,
    });
    if (e) spawnIds.push(sid);
  } else if (meta.id === 'evt_biolum_bloom') {
    v14.bloomBuffRemSec = meta.durationSec;
  }

  v14.activeEvent = {
    id: meta.id, kind: meta.kind, title: meta.title, subtitle: meta.subtitle,
    colorHex: meta.colorHex, anchorPos, remainingSec: meta.durationSec,
    progress: 0, goal: meta.kind === 'hold_zone' ? meta.holdTargetSec : (meta.targetCount || meta.durationSec),
    spawnIds, rewardCr: meta.rewardCr, rewardAlloy: meta.rewardAlloy,
    rewardXp: meta.rewardXp, factionId: meta.factionId, repGain: meta.repGain,
  };
  return { ok: true, event: v14.activeEvent };
}

export function startV14EndlessRift(state, floorNum = null) {
  const v14 = state?.v14Events;
  const lp = state?.players?.[0];
  if (!v14 || !lp) return { ok: false, reason: 'no_state' };

  const floor = Math.max(1, Math.floor(Number(floorNum ?? v14.riftFloor) || 1));
  const affix = V14_RIFT_AFFIXES[(floor - 1) % V14_RIFT_AFFIXES.length];
  v14.riftActive = true;
  v14.riftFloor = floor;
  v14.riftKills = 0;
  v14.riftGoalKills = clamp(3 + Math.floor(floor * 0.8), 3, 10);
  v14.riftTimerSec = 110 + floor * 8;
  v14.riftAffixId = affix.id;
  v14.riftSpawnIds = [];

  const rng = mulberry32(hashStringSeed(`v14rift_${state.seed || 1337}_f${floor}`) >>> 0);
  const pool = floor >= 3 ? ['manta_drone', 'siren_angler', 'dredge_walker'] : ['manta_drone', 'siren_angler', 'dredge_walker'];
  const hpScale = 1.0 + (floor - 1) * 0.22;
  const riftCx = lp.pos[0] + 2.4, riftCz = lp.pos[2] - 18.0;
  for (let i = 0; i < v14.riftGoalKills; i++) {
    const spread = (i - (v14.riftGoalKills - 1) * 0.5);
    const wx = riftCx + spread * 5.2 + (rng() - 0.5) * 1.6;
    const wz = riftCz + Math.abs(spread) * 1.6 + (rng() - 0.5) * 2.2;
    const gy = sampleSeabedHeight(wx, wz, state.seed || 1337);
    const isBoss = (i === 0 && (floor % 3 === 0 || affix.id === 'apex_breach'));
    const arch = isBoss ? 'kraken_core' : pool[i % pool.length];
    const wy = arch === 'dredge_walker' ? gy + 0.15 : Math.min(-14, Math.max(gy + 3.4, lp.pos[1] + 1.4 + (i % 2) * 1.2));
    const sid = `v14_rift_f${floor}_${i}`;
    const e = spawnPackEnemy(state, {
      id: sid, archetype: arch, pos: [wx, wy, wz],
      hpScale: isBoss ? 0.65 + floor * 0.14 : hpScale,
      mutator: i % 2 === 0 ? 'overcharged_capacitor' : 'brine_carapace',
      tag: `rift_f${floor}`,
    });
    if (e) v14.riftSpawnIds.push(sid);
  }
  return { ok: true, floor, affix, goalKills: v14.riftGoalKills };
}

export function stopV14EndlessRift(state) {
  if (!state?.v14Events) return;
  state.v14Events.riftActive = false;
  state.v14Events.riftSpawnIds = [];
}

export function stepV14EventsAndRift(state, dt, events = [], { isHumanPlay = true } = {}) {
  const v14 = state?.v14Events;
  const lp = state?.players?.[0];
  if (!v14 || !lp || !state?.v8Campaign?.active) return;

  // 1. Bioluminescent Bloom active ocean buff
  if (v14.bloomBuffRemSec > 0) {
    v14.bloomBuffRemSec = Math.max(0, v14.bloomBuffRemSec - dt);
    lp.capacitor = Math.min(lp.maxCapacitor || 100, (lp.capacitor || 0) + 14.0 * dt);
    if (lp.weaponHeat > 0) lp.weaponHeat = Math.max(0, lp.weaponHeat - 8.5 * dt);
  }

  // 2. Step Active Mid-Dive World Event
  const ae = v14.activeEvent;
  if (ae) {
    ae.remainingSec = Math.max(0, ae.remainingSec - dt);
    let completed = false;
    if (ae.kind === 'kill_targets') {
      const aliveCount = ae.spawnIds.filter((sid) => state.enemies?.some((e) => e.id === sid && e.alive)).length;
      ae.progress = Math.max(0, ae.spawnIds.length - aliveCount);
      if (ae.spawnIds.length > 0 && aliveCount === 0) completed = true;
    } else if (ae.kind === 'hold_zone') {
      const d = Math.hypot(lp.pos[0] - ae.anchorPos[0], lp.pos[1] - ae.anchorPos[1], lp.pos[2] - ae.anchorPos[2]);
      if (d <= 62) ae.progress = Math.min(ae.goal, ae.progress + dt);
      if (ae.progress >= ae.goal) completed = true;
    } else if (ae.kind === 'bloom_buff') {
      ae.progress = Math.min(ae.goal, ae.goal - ae.remainingSec);
      if (ae.remainingSec <= 0) completed = true;
    }

    if (completed) {
      v14.totalEventsCleared += 1;
      v14.cooldownSec = 95;
      if (state.v13Campaign?.factionRep && ae.factionId) {
        state.v13Campaign.factionRep[ae.factionId] = (state.v13Campaign.factionRep[ae.factionId] || 0) + ae.repGain;
      }
      if (state.v13Skills) state.v13Skills.refinedAlloy = (state.v13Skills.refinedAlloy || 0) + ae.rewardAlloy;
      if (state.v13Combo && ae.kind !== 'bloom_buff') {
        spawnWorldLootDrop(state.v13Combo, state.v13Skills, {
          pos: [lp.pos[0], lp.pos[1] + 1.2, lp.pos[2] - 8],
          sourceKind: ae.id === 'evt_convoy_raid' ? 'boss' : 'elite',
          depthM: lp.depthM || 45, seed: (state.seed || 1337) + v14.eventSeq * 17,
        });
      }
      events.push({
        kind: 'v14_event_complete', id: ae.id, title: ae.title,
        rewardCr: ae.rewardCr, rewardAlloy: ae.rewardAlloy, rewardXp: ae.rewardXp, colorHex: ae.colorHex,
      });
      v14.activeEvent = null;
    } else if (ae.remainingSec <= 0) {
      v14.cooldownSec = 85;
      events.push({ kind: 'v14_event_expired', id: ae.id, title: ae.title });
      v14.activeEvent = null;
    }
  } else if (isHumanPlay && !v14.riftActive) {
    v14.cooldownSec = Math.max(0, v14.cooldownSec - dt);
    if (v14.cooldownSec <= 0 && (state.timeSec || 0) > 65) {
      const res = triggerV14WorldEvent(state);
      if (res.ok) {
        events.push({ kind: 'v14_event_started', id: res.event.id, title: res.event.title, subtitle: res.event.subtitle, colorHex: res.event.colorHex });
      }
    }
  }

  // 3. Step Endless Abyssal Rift Dungeon
  if (v14.riftActive) {
    v14.riftTimerSec = Math.max(0, v14.riftTimerSec - dt);
    const alive = v14.riftSpawnIds.filter((sid) => state.enemies?.some((e) => e.id === sid && e.alive)).length;
    v14.riftKills = Math.max(0, v14.riftSpawnIds.length - alive);
    if (v14.riftSpawnIds.length > 0 && alive === 0) {
      const clearedFloor = v14.riftFloor;
      v14.bestRiftFloor = Math.max(v14.bestRiftFloor, clearedFloor);
      const rewardCr = 420 + clearedFloor * 190;
      const rewardAlloy = 18 + clearedFloor * 8;
      if (state.v13Skills) {
        state.v13Skills.refinedAlloy = (state.v13Skills.refinedAlloy || 0) + rewardAlloy;
        if (clearedFloor % 2 === 0) state.v13Skills.bonusSkillPoints = (state.v13Skills.bonusSkillPoints || 0) + 1;
      }
      if (state.v13Combo) {
        spawnWorldLootDrop(state.v13Combo, state.v13Skills, {
          pos: [lp.pos[0], lp.pos[1] + 1.0, lp.pos[2] - 7],
          sourceKind: 'boss', depthM: 450 + clearedFloor * 140,
          seed: (state.seed || 1337) + clearedFloor * 91, qualityBonus: 0.25 + clearedFloor * 0.08,
        });
      }
      events.push({
        kind: 'v14_rift_floor_cleared', floor: clearedFloor, rewardCr, rewardAlloy,
        bonusSkillPt: clearedFloor % 2 === 0 ? 1 : 0,
      });
      startV14EndlessRift(state, clearedFloor + 1);
    } else if (v14.riftTimerSec <= 0) {
      v14.riftActive = false;
      events.push({ kind: 'v14_rift_ended', floor: v14.riftFloor, bestFloor: v14.bestRiftFloor });
    }
  }
}
