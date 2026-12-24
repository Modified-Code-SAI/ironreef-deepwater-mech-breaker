// Pure deterministic v3.0 Tiered Deep-Dive Extraction & Physical Dive-Bell Gates.
// Bank (28s pressurized holdout @ 1.25x/1.45x/1.65x) vs Descend (35% repair, Augment draft,
// shelf/relic escalation, Depth-Tier Elite defenders) + 2-4P squad vote consensus. Zero DOM / Zero Three.js.

import {
  DEPTH_SHELVES, DEPTH_SHELF_ORDER, DIVE_BELL_HOLD_SEC, DIVE_BELL_RADIUS_M,
  EXPEDITION_OPERATIONS, MECH_FRAMES, getShelfTierForDepth,
} from './constants.mjs';
import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { computePlayerAugmentModifiers, rollFieldAugmentDraft } from './v2_augments.mjs';
import { createAcousticEvent } from './combat.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { clearPlayerCursedRelics } from './v3_cursed_relics.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';

export { DEPTH_SHELVES, DEPTH_SHELF_ORDER, DIVE_BELL_HOLD_SEC, DIVE_BELL_RADIUS_M, getShelfTierForDepth };

const BELL_ANCHOR_TEMPLATES = Object.freeze([
  { id: 'bell_shelf_1_2', v8BellId: 'bell_alpha', label: 'DIVE-BELL ALPHA', fromShelf: 'TIER_1_SHALLOW', toShelf: 'TIER_2_TWILIGHT', shelfTier: 1, targetDepthM: 112, cx: 20, cz: -135, bankMultiplier: 1.25 },
  { id: 'bell_shelf_2_3', v8BellId: 'bell_bravo', label: 'DIVE-BELL BRAVO', fromShelf: 'TIER_2_TWILIGHT', toShelf: 'TIER_3_HADAL', shelfTier: 2, targetDepthM: 265, cx: 110, cz: -245, bankMultiplier: 1.45 },
  { id: 'bell_shelf_3_apex', v8BellId: 'bell_apex', label: 'DIVE-BELL APEX', fromShelf: 'TIER_3_HADAL', toShelf: 'TIER_3_HADAL', shelfTier: 3, targetDepthM: 410, cx: 195, cz: -355, bankMultiplier: 1.65 },
]);

const round2 = (n) => Math.round(n * 100) / 100;
const makeEmptyVoteSummary = () => ({ bellId: null, bankVotes: 0, descendVotes: 0, requiredVotes: 1, voters: {}, pendingAction: null });

function locateBellSeabedAnchor(seed, targetDepthM, cx, cz) {
  let best = null;
  for (let r = 0; r <= 180; r += 12) {
    const steps = r === 0 ? 1 : 12;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(ang) * r), z = Math.round(cz + Math.sin(ang) * r);
      const y = sampleSeabedHeight(x, z, seed);
      const score = Math.abs(-y - targetDepthM) + r * 0.04;
      if (!best || score < best.score) best = { x, y, z, score };
    }
  }
  return [best.x, round2(best.y), best.z];
}

export function createDiveBellState(seed = 1337, operationId = null) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(seed);
  const op = operationId && EXPEDITION_OPERATIONS[operationId] ? EXPEDITION_OPERATIONS[operationId] : null;
  const startShelf = getShelfTierForDepth(op?.spawnPos ? Math.abs(op.spawnPos[1]) : 16);

  const diveBells = BELL_ANCHOR_TEMPLATES.map((tpl) => ({
    id: tpl.id, v8BellId: tpl.v8BellId || tpl.id, label: tpl.label, name: tpl.label, fromShelf: tpl.fromShelf, toShelf: tpl.toShelf,
    shelfTier: tpl.shelfTier, targetDepthM: tpl.targetDepthM, depthM: tpl.targetDepthM,
    pos: locateBellSeabedAnchor(numSeed, tpl.targetDepthM, tpl.cx, tpl.cz),
    radiusM: DIVE_BELL_RADIUS_M, interactRadiusM: DIVE_BELL_RADIUS_M + 2,
    bankMultiplier: tpl.bankMultiplier, bankBonusMult: tpl.bankMultiplier,
    status: 'idle', action: null, ownerTeam: null, ownerId: null,
    progressSec: 0, durationSec: DIVE_BELL_HOLD_SEC, cooldownSec: 0, voteTimer: 0, abandonTimer: 0, ascentAnimTimer: 0,
    votes: {}, ambushWavesSpawned: 0, lastPingStep: 0, descentTriggeredCount: 0,
  }));

  return {
    currentShelf: startShelf.id, shelfIndex: startShelf.tier, shelfName: startShelf.name,
    diveBells, activeBellId: null, bankBonusMult: startShelf.bankBonusMult,
    relicBonusMult: 1.0, shelfMultiplier: 1.0,
    descentCount: 0, voteSummary: makeEmptyVoteSummary(), totalBankedViaBell: 0, elitesSpawnedFromDescent: 0,
  };
}

export function getNearestDiveBell(stateOrBells, pos) {
  const bells = Array.isArray(stateOrBells) ? stateOrBells : stateOrBells?.v3Tier?.diveBells || [];
  if (!Array.isArray(bells) || bells.length === 0 || !Array.isArray(pos)) return null;
  let best = null, bestDist = Infinity;
  for (let i = 0; i < bells.length; i++) {
    const b = bells[i];
    if (!b || !Array.isArray(b.pos)) continue;
    const d = Math.hypot(pos[0] - b.pos[0], pos[1] - (b.pos[1] + 4.0), pos[2] - b.pos[2]);
    if (d < bestDist) { bestDist = d; best = b; }
  }
  if (!best) return null;
  return {
    bell: best, id: best.id, pos: best.pos, status: best.status, bankMultiplier: best.bankMultiplier,
    distanceM: round2(bestDist), inRange: bestDist <= (best.radiusM || DIVE_BELL_RADIUS_M) + 4.0,
  };
}

function getSquadVoteRequirement(state, team) {
  const aliveHumans = (state?.players || []).filter((p) => p && p.alive && p.team === team && p.isHuman);
  const voters = aliveHumans.length >= 2 ? aliveHumans.length : 1;
  return Math.floor(voters / 2) + 1;
}

function refreshVoteSummary(state) {
  const tier = state?.v3Tier;
  if (!tier) return;
  const bell = tier.diveBells.find((b) => b.status === 'voting') || null;
  if (!bell) { tier.voteSummary = makeEmptyVoteSummary(); return; }
  let bankVotes = 0, descendVotes = 0;
  for (const act of Object.values(bell.votes || {})) {
    if (act === 'bank') bankVotes++;
    else if (act === 'descend') descendVotes++;
  }
  tier.voteSummary = {
    bellId: bell.id, bankVotes, descendVotes, requiredVotes: getSquadVoteRequirement(state, bell.ownerTeam || 'alpha'),
    voters: { ...bell.votes }, pendingAction: bankVotes >= descendVotes ? 'bank' : 'descend',
  };
}

function pushBellEvent(state, evt) {
  state.recentEvents?.push(evt);
  if (evt.audio && state.stats) state.stats.audioEventsCount = (state.stats.audioEventsCount || 0) + 1;
}

function emitBellAcoustic(state, { type, origin, radiusM, sourceTeam, sourceId, strength }) {
  const id = `ac_${state.nextEntityId ? state.nextEntityId++ : Math.floor((state.timeSec || 0) * 1000)}`;
  const ac = createAcousticEvent(id, { type, origin, radiusM, sourceTeam, sourceId, strength, createdAt: state.timeSec || 0 });
  state.acousticEvents?.push(ac);
  pushBellEvent(state, { kind: 'acoustic', audio: true, event: ac });
}

function spawnDepthTierElites(state, bell, count, descentStage = 1) {
  const rng = state._rng || mulberry32((state.seed || 1337) ^ ((state.tick || 1) * 2654435761));
  const archetypes = bell.shelfTier >= 3 ? ['dredge_walker', 'siren_angler', 'shield_tender', 'leech_swarmer']
    : bell.shelfTier === 2 ? ['siren_angler', 'dredge_walker', 'manta_drone', 'shield_tender']
    : ['manta_drone', 'siren_angler', 'leech_swarmer'];
  const spawned = [];
  for (let k = 0; k < count; k++) {
    const ang = (k / Math.max(1, count)) * Math.PI * 2 + descentStage * 0.7;
    const dist = 38 + (k % 2) * 14;
    const ex = bell.pos[0] + Math.cos(ang) * dist, ez = bell.pos[2] + Math.sin(ang) * dist;
    const ey = Math.min(-14, Math.max(sampleSeabedHeight(ex, ez, state.seed || 1337) + 6.5, bell.pos[1] + 8.0));
    const eid = `bell_elite_${state.nextEntityId ? state.nextEntityId++ : `${bell.id}_${descentStage}_${k}`}`;
    const ent = createEnemyEntity(eid, archetypes[k % archetypes.length], [ex, ey, ez], rng, { isElite: true });
    assignEliteMutator(ent, (state.seed || 1337) + descentStage * 97 + k * 31);
    ent.useMutatorWindup = true;
    state.enemies?.push(ent);
    spawned.push(ent);
  }
  return spawned;
}

function commitDiveBellAction(state, bell, action, initiator) {
  const tier = state.v3Tier;
  const team = bell.ownerTeam || initiator?.team || 'alpha';
  bell.votes = {};
  bell.voteTimer = 0;

  if (action === 'bank') {
    bell.status = 'banking'; bell.action = 'bank'; bell.ownerTeam = team; bell.ownerId = initiator?.id || bell.ownerId;
    bell.progressSec = 0; bell.durationSec = DIVE_BELL_HOLD_SEC; bell.ambushWavesSpawned = 0; bell.lastPingStep = 0;
    tier.activeBellId = bell.id;
    emitBellAcoustic(state, { type: 'dive_bell_bank', origin: bell.pos, radiusM: 720, sourceTeam: team, sourceId: bell.ownerId, strength: 1.85 });
    pushBellEvent(state, {
      kind: 'dive_bell_started', type: 'dive_bell_started', audio: true, bellId: bell.id, action: 'bank',
      team, durationSec: bell.durationSec, bankMultiplier: bell.bankMultiplier, pos: [...bell.pos],
    });
    refreshVoteSummary(state);
    return { ok: true, committed: true, action: 'bank', bellId: bell.id, status: bell.status };
  }

  // Descend: 35% hull repair, Field Augment draft, bump shelf + relic mult, spawn Depth-Tier Elites
  const nextShelf = DEPTH_SHELVES[DEPTH_SHELF_ORDER[clamp(Math.max(tier.shelfIndex, bell.shelfTier) + 1, 1, 3) - 1]];
  tier.descentCount++;
  tier.currentShelf = nextShelf.id; tier.shelfIndex = nextShelf.tier; tier.shelfName = nextShelf.name;
  tier.bankBonusMult = nextShelf.bankBonusMult; tier.relicBonusMult = round2(1.0 + tier.descentCount * 0.35); tier.shelfMultiplier = tier.relicBonusMult;
  tier.activeBellId = null;

  const rng = state._rng || mulberry32((state.seed || 1337) + tier.descentCount * 4099);
  const healedPlayerIds = [], draftedPlayerIds = [];
  for (const p of (state.players || [])) {
    if (!p || !p.alive || p.team !== team) continue;
    p.hp = clamp(p.hp + Math.round(p.maxHp * 0.35), 1, p.maxHp);
    const fSpec = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
    if (typeof p.capacitor === 'number') p.capacitor = clamp(p.capacitor + Math.round(fSpec.maxCapacitor * 0.35), 0, fSpec.maxCapacitor + 30);
    healedPlayerIds.push(p.id);
    if (!p.pendingAugmentDraft) {
      const options = rollFieldAugmentDraft(rng, p, { depthM: Math.max(p.depthM || 0, bell.targetDepthM), count: 3 });
      if (options.length > 0) {
        p.pendingAugmentDraft = options;
        p.augmentDraftCount = (p.augmentDraftCount || 0) + 1;
        draftedPlayerIds.push(p.id);
        pushBellEvent(state, { kind: 'augment_draft_ready', type: 'augment_draft_ready', audio: true, playerId: p.id, options, draftNumber: p.augmentDraftCount, source: 'dive_bell_descend' });
      }
    }
  }

  const elites = spawnDepthTierElites(state, bell, 2 + Math.min(2, tier.descentCount), tier.descentCount);
  tier.elitesSpawnedFromDescent += elites.length;
  if (state.stats) state.stats.diveBellDescentsCount = (state.stats.diveBellDescentsCount || 0) + 1;

    bell.status = 'cooldown'; bell.action = 'descend'; bell.cooldownSec = 22.0; bell.descentTriggeredCount++;
    if (bell.v8BellId && state.v8Campaign && !state.v8Campaign.unlockedDiveBellIds.includes(bell.v8BellId)) state.v8Campaign.unlockedDiveBellIds.push(bell.v8BellId);
  emitBellAcoustic(state, { type: 'dive_bell_descend', origin: bell.pos, radiusM: 760, sourceTeam: team, sourceId: initiator?.id || bell.id, strength: 2.0 });
  pushBellEvent(state, {
    kind: 'dive_bell_descend', type: 'dive_bell_descend', audio: true, bellId: bell.id, team,
    newShelf: nextShelf.id, shelfName: nextShelf.name, descentCount: tier.descentCount,
    bankBonusMult: tier.bankBonusMult, relicBonusMult: tier.relicBonusMult,
    healedPlayerIds, draftedPlayerIds, elitesSpawned: elites.length, pos: [...bell.pos],
  });
  refreshVoteSummary(state);
  return { ok: true, committed: true, action: 'descend', bellId: bell.id, newShelf: nextShelf.id, elitesSpawned: elites.length };
}

export function interactDiveBellGate(state, playerId, mode = 'auto') {
  if (!state?.v3Tier) return { ok: false, reason: 'no_v3_tier' };
  const player = (state.players || []).find((p) => p.id === playerId && p.alive);
  if (!player) return { ok: false, reason: 'player_not_found' };
  const nearest = getNearestDiveBell(state, player.pos);
  if (!nearest || !nearest.inRange) return { ok: false, reason: 'out_of_range' };
  const bell = nearest.bell;
  if (bell.status === 'cooldown' || bell.status === 'banking') return { ok: false, reason: `bell_${bell.status}`, bellId: bell.id };
  let resolved = mode === 'bank' || mode === 'descend' ? mode : null;
  if (!resolved) {
    if (bell.status === 'voting') resolved = state.v3Tier.voteSummary?.pendingAction || 'bank';
    else {
      const teamCargo = (state.players || []).reduce((sum, p) => (p.alive && p.team === player.team ? sum + (p.carriedSalvage || 0) : sum), 0);
      resolved = teamCargo > 0 ? 'bank' : 'descend';
    }
  }
  bell.ownerTeam = bell.ownerTeam || player.team; bell.ownerId = bell.ownerId || player.id;
  bell.votes[player.id] = resolved; bell.status = 'voting'; state.v3Tier.activeBellId = bell.id;
  const reqVotes = getSquadVoteRequirement(state, bell.ownerTeam);
  const tally = Object.values(bell.votes).filter((v) => v === resolved).length;
  refreshVoteSummary(state);
  pushBellEvent(state, { kind: 'dive_bell_vote', type: 'dive_bell_vote', audio: true, bellId: bell.id, playerId: player.id, action: resolved, votes: tally, requiredVotes: reqVotes, pos: [...bell.pos] });
  if (tally >= reqVotes) return commitDiveBellAction(state, bell, resolved, player);
  return { ok: true, committed: false, voting: true, action: resolved, bellId: bell.id, votes: tally, requiredVotes: reqVotes };
}

export function stepDiveBellGates(state, dt = 1 / 60) {
  const tier = state?.v3Tier;
  if (!tier || !Array.isArray(tier.diveBells)) return tier;

  const players = state.players || [];
  let deepestM = 0;
  for (let i = 0; i < players.length; i++) if (players[i]?.alive && (players[i].depthM || 0) > deepestM) deepestM = players[i].depthM;
  const effIdx = Math.max(getShelfTierForDepth(deepestM).tier, clamp(1 + tier.descentCount, 1, 3));
  const effShelf = DEPTH_SHELVES[DEPTH_SHELF_ORDER[effIdx - 1]];
  tier.currentShelf = effShelf.id; tier.shelfIndex = effShelf.tier; tier.shelfName = effShelf.name; tier.bankBonusMult = effShelf.bankBonusMult;

  let activeBellId = null;
  for (let i = 0; i < tier.diveBells.length; i++) {
    const bell = tier.diveBells[i];
    if (bell.ascentAnimTimer > 0) bell.ascentAnimTimer = Math.max(0, bell.ascentAnimTimer - dt);
    if (bell.status === 'cooldown') {
      bell.cooldownSec = Math.max(0, (bell.cooldownSec || 0) - dt);
      if (bell.cooldownSec <= 0) { bell.status = 'idle'; bell.action = null; bell.ownerTeam = null; bell.ownerId = null; bell.progressSec = 0; bell.abandonTimer = 0; }
      continue;
    }
    if (bell.status === 'voting') {
      activeBellId = bell.id;
      bell.voteTimer = (bell.voteTimer || 0) + dt;
      if (bell.voteTimer >= 12.0) {
        const vals = Object.values(bell.votes || {});
        const winner = vals.filter((v) => v === 'bank').length >= vals.filter((v) => v === 'descend').length ? 'bank' : 'descend';
        commitDiveBellAction(state, bell, winner, players.find((p) => p.id === bell.ownerId) || players[0]);
      }
      continue;
    }
    if (bell.status !== 'banking') continue;

    activeBellId = bell.id;
    const defenders = players.filter((p) => p.alive && p.team === bell.ownerTeam && Math.hypot(p.pos[0] - bell.pos[0], p.pos[1] - (bell.pos[1] + 4.0), p.pos[2] - bell.pos[2]) <= (bell.radiusM || DIVE_BELL_RADIUS_M) + 12.0);
    if (defenders.length === 0) {
      bell.abandonTimer = (bell.abandonTimer || 0) + dt;
      bell.progressSec = Math.max(0, bell.progressSec - dt * 0.45);
      if (bell.abandonTimer >= 2.5 || bell.progressSec <= 0) { bell.status = 'idle'; bell.action = null; bell.ownerTeam = null; bell.ownerId = null; bell.progressSec = 0; bell.abandonTimer = 0; }
      continue;
    }
    bell.abandonTimer = 0;

    bell.progressSec += dt;
    const ratio = bell.progressSec / (bell.durationSec || DIVE_BELL_HOLD_SEC);
    const pingStep = Math.floor(ratio * 4);
    if (pingStep > (bell.lastPingStep || 0)) {
      bell.lastPingStep = pingStep;
      emitBellAcoustic(state, { type: 'dive_bell_bank', origin: bell.pos, radiusM: 700, sourceTeam: bell.ownerTeam, sourceId: bell.ownerId, strength: 1.8 });
    }
    if (ratio >= 0.35 && bell.ambushWavesSpawned < 1) { bell.ambushWavesSpawned = 1; spawnDepthTierElites(state, bell, 2, tier.descentCount + 1); }
    else if (ratio >= 0.72 && bell.ambushWavesSpawned < 2) { bell.ambushWavesSpawned = 2; spawnDepthTierElites(state, bell, 2, tier.descentCount + 2); }

    if (bell.progressSec >= (bell.durationSec || DIVE_BELL_HOLD_SEC)) {
      let totalCargo = 0, maxAugBonus = 0, purifiedRelics = 0;
      for (const def of defenders) {
        totalCargo += def.carriedSalvage || 0;
        def.carriedSalvage = 0;
        def.hp = def.maxHp;
        const fSpec = MECH_FRAMES[def.frameId] || MECH_FRAMES.breaker;
        if (typeof def.capacitor === 'number') def.capacitor = Math.max(def.capacitor, fSpec.maxCapacitor + (def._v12Mods?.capBonus || 0));
        purifiedRelics += clearPlayerCursedRelics(def).clearedCount;
        const dMods = computePlayerAugmentModifiers(def);
        if (dMods.extractionMultBonus > maxAugBonus) maxAugBonus = dMods.extractionMultBonus;
      }
      const finalMult = round2(bell.bankMultiplier + maxAugBonus);
      const banked = Math.round(totalCargo * finalMult);
      const team = bell.ownerTeam || 'alpha';
      state.teamScores[team] = (state.teamScores[team] || 0) + banked;
      tier.totalBankedViaBell += banked;
      if (state.stats) {
        state.stats.extractionsCount = (state.stats.extractionsCount || 0) + 1;
        state.stats.diveBellsBankedCount = (state.stats.diveBellsBankedCount || 0) + 1;
        state.stats.cursedRelicsExtractedCount = (state.stats.cursedRelicsExtractedCount || 0) + purifiedRelics;
      }
      bell.status = 'cooldown'; bell.action = null; bell.ascentAnimTimer = 8.0; bell.cooldownSec = 20.0; bell.progressSec = 0; bell.abandonTimer = 0; bell.ownerTeam = null; bell.ownerId = null; activeBellId = null;
      const unlockedBellId = bell.v8BellId || bell.id;
      if (bell.v8BellId && state.v8Campaign && !state.v8Campaign.unlockedDiveBellIds.includes(bell.v8BellId)) {
        state.v8Campaign.unlockedDiveBellIds.push(bell.v8BellId);
      }
      pushBellEvent(state, { kind: 'v16_hull_repaired', audio: true, bellId: bell.id, source: 'dive_bell', pos: [...bell.pos] });
      pushBellEvent(state, { kind: 'dive_bell_banked', type: 'dive_bell_banked', audio: true, bellId: bell.id, unlockedBellId, allowSurfaceReturn: true, team, bankedSalvage: banked, multiplier: finalMult, purifiedRelics, pos: [...bell.pos] });
      pushBellEvent(state, { kind: 'extraction_complete', audio: false, zoneId: bell.id, team, bankedSalvage: banked, pos: [...bell.pos] });
    }
  }

  tier.activeBellId = activeBellId;
  refreshVoteSummary(state);
  return tier;
}
