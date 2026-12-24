// Ironreef v13.0: Sovereign Odyssey — 5-Act / 18-Chapter Open-World Campaign Controller.
// Seamlessly continues after M1-M6 (Acts I-III) into Acts IV-V (Chapters 7-18),
// manages 31 POIs, 8 Dive-Bells, 6 Apex Hunts, 3 Faction Reputations & 6 Branching Decisions.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random).

import { clamp } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';
import {
  V13_ALL_CHAPTERS, V13_ALL_CHARACTERS, V13_ALL_DIVE_BELLS, V13_ALL_POIS,
  V13_APEX_HUNTS, V13_EXPANSION_CHAPTERS, V13_EXTRA_POIS, V13_FACTIONS, V13_STORY_DECISIONS,
} from './v13_campaign_catalog.mjs';

const _r1 = (n) => Math.round(n * 10) / 10, dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const r1 = _r1, FACTION_RANK_THRESHOLDS = Object.freeze([0, 200, 500, 950, 1500]);
export function findV13PoiById(poiId) { return V13_ALL_POIS.find((p) => p.id === poiId) || null; }
export function getV13PoiWorldPos(poi, seed = 1337) {
  if (!poi) return [14, -24, 0];
  return [poi.pos[0], r1(Math.min(-14, sampleSeabedHeight(poi.pos[0], poi.pos[2], seed) + 2.8)), poi.pos[2]];
}
export function getApexHuntWorldPos(hunt, seed = 1337) {
  if (!hunt?.pos) return [92, -62, -62];
  return [hunt.pos[0], r1(Math.min(-18, sampleSeabedHeight(hunt.pos[0], hunt.pos[1], seed) + 5.0)), hunt.pos[1]];
}

export function computeFactionRank(rep = 0) {
  const safe = Math.max(0, Math.floor(Number(rep) || 0));
  let rank = 1;
  for (let i = 0; i < FACTION_RANK_THRESHOLDS.length; i++) {
    if (safe >= FACTION_RANK_THRESHOLDS[i]) rank = i + 1;
  }
  const floor = FACTION_RANK_THRESHOLDS[rank - 1] || 0;
  const next = rank < 5 ? FACTION_RANK_THRESHOLDS[rank] : null;
  const progress01 = next == null ? 1.0 : clamp((safe - floor) / Math.max(1, next - floor), 0, 1);
  return { rank, rep: safe, nextRep: next, progress01 };
}

export function computeFactionModifiers(factionRep = null) {
  const r = factionRep && typeof factionRep === 'object' ? factionRep : {};
  const pel = computeFactionRank(r.pelagic_union || 0).rank;
  const arc = computeFactionRank(r.archivist_circle || 0).rank;
  const sal = computeFactionRank(r.deep_salvagers || 0).rank;
  return {
    pelagicRank: pel,
    archivistRank: arc,
    salvagersRank: sal,
    salvageMult: pel >= 2 ? 1.10 : 1.0,
    overforgeDiscount: pel >= 3 ? 0.15 : 0.0,
    bonusArmorHp: pel >= 4 ? 120 : 0,
    xpMult: arc >= 2 ? 1.15 : 1.0,
    sonarRadiusMult: arc >= 3 ? 1.22 : 1.0,
    weakPointBonus: arc >= 4 ? 0.12 : 0.0,
    lootQualityBonus: sal >= 2 ? 0.18 : 0.0,
    thrustBonus: sal >= 3 ? 0.12 : 0.0,
    comboSalvageBonus: sal >= 4 ? 0.25 : 0.0,
  };
}

export function createDefaultV13CampaignState(saved = null) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const rep = s.factionRep && typeof s.factionRep === 'object' ? s.factionRep : {};
  return {
    activeExpansionIdx: clamp(Math.floor(Number(s.activeExpansionIdx) || 0), 0, V13_EXPANSION_CHAPTERS.length - 1),
    activeExpansionStepIdx: clamp(Math.floor(Number(s.activeExpansionStepIdx) || 0), 0, 4),
    completedExpansionIds: Array.isArray(s.completedExpansionIds) ? [...new Set(s.completedExpansionIds)] : [],
    expansionCompleted: Boolean(s.expansionCompleted),
    discoveredExtraPoiIds: Array.isArray(s.discoveredExtraPoiIds) ? [...new Set(s.discoveredExtraPoiIds)] : [],
    unlockedExtraBells: Array.isArray(s.unlockedExtraBells) ? [...new Set(s.unlockedExtraBells)] : [],
    completedHuntIds: Array.isArray(s.completedHuntIds) ? [...new Set(s.completedHuntIds)] : [],
    trackedHuntId: typeof s.trackedHuntId === 'string' ? s.trackedHuntId : null,
    spawnedBossIds: Array.isArray(s.spawnedBossIds) ? [...new Set(s.spawnedBossIds)] : [],
    decisionsMade: s.decisionsMade && typeof s.decisionsMade === 'object' ? { ...s.decisionsMade } : {},
    pendingDecisionId: typeof s.pendingDecisionId === 'string' ? s.pendingDecisionId : null,
    chosenEndingId: typeof s.chosenEndingId === 'string' ? s.chosenEndingId : null,
    factionRep: {
      pelagic_union: Math.max(0, Math.floor(Number(rep.pelagic_union) || 0)),
      archivist_circle: Math.max(0, Math.floor(Number(rep.archivist_circle) || 0)),
      deep_salvagers: Math.max(0, Math.floor(Number(rep.deep_salvagers) || 0)),
    },
    stepCounters: s.stepCounters && typeof s.stepCounters === 'object' ? { ...s.stepCounters } : {},
    emittedStepIds: Array.isArray(s.emittedStepIds) ? [...new Set(s.emittedStepIds)] : [],
  };
}

export function normalizeV13CampaignState(raw) {
  return createDefaultV13CampaignState(raw);
}

const V13_SPEAKER_VO = { vane: 'v15_log_ch12_vane', sato: 'v15_log_ch8_sato', kestrel: 'v15_log_ch11_kestrel', orlov: 'v15_log_ch7_tether', cross: 'v15_log_ch9_cross', nyx7: 'v15_log_ch10_nyx' };
const V13_CH_VO = { 7: 'v15_log_ch7_tether', 8: 'v15_log_ch8_sato', 9: 'v15_log_ch9_cross', 10: 'v15_log_ch10_nyx', 11: 'v15_log_ch11_kestrel', 12: 'v15_log_ch12_vane', 13: 'v15_log_ch13_orlov', 14: 'v15_log_ch14_sato', 15: 'v15_log_ch15_nyx', 16: 'v15_log_ch16_kestrel', 17: 'v15_log_ch17_cross', 18: 'v15_log_ch18_vane' };
function emitV13Comms(state, speakerId, text, priority = 88, voKey = null) {
  const ch = V13_ALL_CHARACTERS[speakerId] || V13_ALL_CHARACTERS.vane;
  state.recentEvents?.push({
    kind: 'v8_story_comms', type: 'v8_story_comms', audio: true, speakerId: ch.id, speaker: ch.name,
    callsign: ch.callsign, portraitUrl: ch.portraitPath, accentHex: ch.accentHex,
    voKey: voKey || V13_SPEAKER_VO[ch.id] || 'v15_log_ch12_vane', text, priority, durationSec: 5.8,
  });
}

export function resolveStoryDecision(v13State, decisionId, optionId, profile = null, skillState = null) {
  const dec = V13_STORY_DECISIONS[decisionId];
  if (!v13State || !dec) return { ok: false, reason: 'invalid_decision' };
  if (v13State.decisionsMade[decisionId]) return { ok: false, reason: 'already_decided' };
  const opt = dec.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false, reason: 'invalid_option' };
  v13State.decisionsMade[decisionId] = opt.id;
  if (v13State.pendingDecisionId === decisionId) v13State.pendingDecisionId = null;
  if (opt.factionId && v13State.factionRep[opt.factionId] !== undefined) {
    v13State.factionRep[opt.factionId] += Math.max(0, Number(opt.repDelta) || 0);
  }
  if (decisionId === 'dec_singularity_ending') v13State.chosenEndingId = opt.id;
  if (profile && opt.salvageBonus) {
    profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + opt.salvageBonus;
  }
  if (skillState) {
    if (opt.skillPointBonus) skillState.bonusSkillPoints = (skillState.bonusSkillPoints || 0) + opt.skillPointBonus;
    if (opt.alloyBonus) skillState.refinedAlloy = (skillState.refinedAlloy || 0) + opt.alloyBonus;
  }
  return {
    ok: true, decisionId, option: opt,
    factionId: opt.factionId,
    newRep: v13State.factionRep[opt.factionId] || 0,
    newRank: computeFactionRank(v13State.factionRep[opt.factionId] || 0).rank,
  };
}

export function fastTravelV13DiveBell(state, player, bellId) {
  const bell = V13_ALL_DIVE_BELLS[bellId];
  if (!state || !player || !bell) return false;
  const unlockedV8 = state.v8Campaign?.unlockedDiveBellIds || ['dry_dock_hub'];
  const unlockedV13 = state.v13Campaign?.unlockedExtraBells || [];
  if (!unlockedV8.includes(bellId) && !unlockedV13.includes(bellId)) return false;
  const gy = sampleSeabedHeight(bell.pos[0], bell.pos[2], state.seed || 1337);
  player.pos[0] = bell.pos[0];
  player.pos[1] = Math.max(gy + 4.4, bell.pos[1] + 4.0);
  player.pos[2] = bell.pos[2];
  player.vel[0] = 0; player.vel[1] = 0; player.vel[2] = 0;
  player.tether = null;
  if (state.v8Campaign) state.v8Campaign.lastDockedBellId = bellId;
  state.recentEvents?.push({ kind: 'v8_fast_travel', audio: true, bellId, pos: [...player.pos], label: bell.label });
  return true;
}

export function discoverV13Poi(state, poiId, player = null) {
  const v13 = state?.v13Campaign;
  const poi = V13_EXTRA_POIS.find((p) => p.id === poiId);
  if (!v13 || !poi || v13.discoveredExtraPoiIds.includes(poiId)) return false;
  v13.discoveredExtraPoiIds.push(poiId);
  if (player && poi.rewardSalvage > 0) player.carriedSalvage = (player.carriedSalvage || 0) + poi.rewardSalvage;
  state.recentEvents?.push({
    kind: 'v13_poi_discovered', audio: true, poiId: poi.id, name: poi.name,
    rewardSalvage: poi.rewardSalvage, pos: [...poi.pos],
  });
  emitV13Comms(state, poi.speakerId || 'vane', `${poi.logTitle}: ${poi.logText}`, 84);
  return true;
}

function spawnNamedEncounter(state, id, archetype, mutator, worldPos, hpMult = 1.65) {
  if (!Array.isArray(state.enemies) || state.enemies.some((e) => e.id === id)) return null;
  const boss = createEnemyEntity(id, archetype || 'dredge_walker', [worldPos[0], worldPos[1] + 3.0, worldPos[2]], state._rng, { isElite: true });
  if (mutator) assignEliteMutator(boss, mutator);
  boss.maxHp = Math.round(boss.maxHp * hpMult);
  boss.hp = boss.maxHp;
  boss.useMutatorWindup = true;
  boss.campaignTag = id;
  state.enemies.push(boss);
  return boss;
}

export function stepV13SovereignCampaign(state, frameEvents = []) {
  const v13 = state?.v13Campaign;
  if (!v13 || !state?.v8Campaign?.active) return [];
  const emitted = [];
  const seed = state.seed || 1337;
  const humans = (state.players || []).filter((p) => p && p.alive && p.isHuman);
  if (humans.length === 0) return emitted;
  const hp = humans[0];

  // 1. Discover any of the 16 new deep-ocean POIs (human-only)
  for (let i = 0; i < V13_EXTRA_POIS.length; i++) {
    const poi = V13_EXTRA_POIS[i];
    if (v13.discoveredExtraPoiIds.includes(poi.id)) continue;
    const wp = getV13PoiWorldPos(poi, seed);
    if (dist3(hp.pos, wp) <= poi.discoveryRadiusM) {
      discoverV13Poi(state, poi.id, hp);
    }
  }

  // Track frame combat events
  let killsDelta = 0, sonarDelta = 0, parryOrBreachDelta = 0;
  const killedIds = new Set();
  for (let i = 0; i < frameEvents.length; i++) {
    const ev = frameEvents[i];
    if (!ev) continue;
    if (ev.kind === 'enemy_killed') { killsDelta += 1; if (ev.enemyId) killedIds.add(ev.enemyId); }
    else if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') sonarDelta += 1;
    else if (ev.kind === 'parry_success' || ev.kind === 'breach_rip') parryOrBreachDelta += 1;
  }

  // 2. Step 6 Named Apex Hunts across all biomes
  for (let i = 0; i < V13_APEX_HUNTS.length; i++) {
    const h = V13_APEX_HUNTS[i];
    if (v13.completedHuntIds.includes(h.id)) continue;
    const hPos = getApexHuntWorldPos(h, seed);
    const existingHunt = Array.isArray(state.enemies) ? state.enemies.find((e) => e.id === h.id) : null;
    if (!existingHunt && dist3(hp.pos, hPos) <= 85) {
      if (!v13.spawnedBossIds.includes(h.id)) v13.spawnedBossIds.push(h.id);
      const cleanName = h.title.replace(/^APEX HUNT:\s*/i, '');
      const sp = spawnNamedEncounter(state, h.id, h.archetype, h.mutator, hPos, h.hpMult); if (sp) sp.displayName = cleanName;
      if (!(state.enemies || []).some((e) => e?.alive && e.id !== h.id && (e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan') && dist3(hp.pos, e.pos) <= 145)) emitV13Comms(state, 'vane', `APEX TARGET DETECTED: ${cleanName}! Watch its mutator telegraphs!`, 92);
    }
    if (v13.spawnedBossIds.includes(h.id)) {
      const target = (state.enemies || []).find((e) => e.id === h.id);
      if (killedIds.has(h.id) || Boolean(target && !target.alive)) {
        v13.completedHuntIds.push(h.id);
        if (v13.trackedHuntId === h.id) v13.trackedHuntId = null;
        const evt = {
          kind: 'v13_apex_hunt_complete', audio: true, huntId: h.id, title: h.title,
          rewardCr: h.rewardCr, rewardXp: h.rewardXp, rewardAlloy: h.rewardAlloy, rewardSkillPoints: 1,
        };
        state.recentEvents?.push(evt);
        emitted.push(evt);
      }
    }
  }

  // 3. Step Acts IV & V (Chapters 7-18) seamlessly once M1-M6 concludes!
  if (!state.v8Campaign.campaignCompleted || v13.expansionCompleted) return emitted;
  const ch = V13_EXPANSION_CHAPTERS[clamp(v13.activeExpansionIdx, 0, V13_EXPANSION_CHAPTERS.length - 1)];
  if (!ch) return emitted;
  const step = ch.steps[clamp(v13.activeExpansionStepIdx, 0, ch.steps.length - 1)];
  if (!step) return emitted;

  const targetPoi = findV13PoiById(step.targetPoiId);
  const stepWp = targetPoi ? getV13PoiWorldPos(targetPoi, seed) : [14, -24, 0];

  if (!v13.emittedStepIds.includes(step.id)) {
    v13.emittedStepIds.push(step.id);
    emitV13Comms(state, step.speakerId || 'vane', step.dialogueText, 92, V13_CH_VO[ch.chapterNum] || null);
  }
  if (step.kind === 'kill_named' && !(state.enemies || []).some((e) => e.id === step.spawnId) && dist3(hp.pos, stepWp) <= 92) {
    if (!v13.spawnedBossIds.includes(step.spawnId)) v13.spawnedBossIds.push(step.spawnId);
    spawnNamedEncounter(state, step.spawnId, step.archetype, step.mutator, stepWp, 1.85);
  }

  let stepDone = false;
  if (step.kind === 'discover_poi') {
    stepDone = v13.discoveredExtraPoiIds.includes(step.targetPoiId) || state.v8Campaign.discoveredPoiIds.includes(step.targetPoiId);
  } else if (step.kind === 'kill_enemies') {
    if (killsDelta > 0) v13.stepCounters[step.id] = (v13.stepCounters[step.id] || 0) + killsDelta;
    stepDone = (v13.stepCounters[step.id] || 0) >= (step.goalCount || 3);
  } else if (step.kind === 'sonar_ping') {
    if (sonarDelta > 0) v13.stepCounters[step.id] = (v13.stepCounters[step.id] || 0) + sonarDelta;
    stepDone = (v13.stepCounters[step.id] || 0) >= (step.goalCount || 1);
  } else if (step.kind === 'parry_or_breach') {
    if (parryOrBreachDelta > 0) v13.stepCounters[step.id] = (v13.stepCounters[step.id] || 0) + parryOrBreachDelta;
    stepDone = (v13.stepCounters[step.id] || 0) >= (step.goalCount || 3);
  } else if (step.kind === 'kill_named' && v13.spawnedBossIds.includes(step.spawnId)) {
    const target = (state.enemies || []).find((e) => e.id === step.spawnId);
    stepDone = killedIds.has(step.spawnId) || Boolean(target && !target.alive);
  }

  if (stepDone) {
    if (v13.activeExpansionStepIdx < ch.steps.length - 1) {
      v13.activeExpansionStepIdx += 1;
    } else {
      if (!v13.completedExpansionIds.includes(ch.id)) v13.completedExpansionIds.push(ch.id);
      if (ch.unlocks?.diveBellId && !v13.unlockedExtraBells.includes(ch.unlocks.diveBellId)) {
        v13.unlockedExtraBells.push(ch.unlocks.diveBellId);
      }
      if (ch.decisionId && !v13.decisionsMade[ch.decisionId]) {
        v13.pendingDecisionId = ch.decisionId;
      }
      const evt = {
        kind: 'v13_chapter_complete', audio: true, chapterId: ch.id, chapterNum: ch.chapterNum,
        act: ch.act, title: ch.title, rewardSalvage: ch.rewardSalvage, rewardXp: ch.rewardXp,
        rewardSkillPoints: ch.rewardSkillPoints || 1, alloyBonus: ch.unlocks?.alloyBonus || 20,
        decisionId: ch.decisionId || null,
      };
      state.recentEvents?.push(evt);
      emitted.push(evt);
      if (v13.activeExpansionIdx < V13_EXPANSION_CHAPTERS.length - 1) {
        v13.activeExpansionIdx += 1;
        v13.activeExpansionStepIdx = 0;
      } else {
        v13.expansionCompleted = true;
      }
    }
  }
  return emitted;
}

export function resolveV13ActiveWaypoint(state, player = null) {
  const v13 = state?.v13Campaign;
  const p = player || state?.players?.[0] || { pos: [14, -22, 0] };
  const seed = state?.seed || 1337;
  if (!v13) return null;

  const finish = (item) => {
    const wp = item.worldPos;
    const distanceM = Math.round(dist3(p.pos || [14, -22, 0], wp));
    const verticalDeltaM = Math.round(wp[1] - (p.pos?.[1] || -22));
    const depthCue = verticalDeltaM > 8 ? `UP ${verticalDeltaM}M` : verticalDeltaM < -8 ? `DOWN ${Math.abs(verticalDeltaM)}M` : 'LEVEL';
    const targetDepthM = Math.max(0, Math.round(-wp[1]));
    const ratedM = Math.max(100, Math.round(Number(p.effectiveRatedDepthM ?? p._openWorldRatedDepthM) || 350));
    const suitWarning = targetDepthM > ratedM + 10 ? `Upgrade Suit Hull [I] before diving to -${targetDepthM}M` : null;
    return { ...item, distanceM, verticalDeltaM, depthCue, targetDepthM, suitWarning };
  };

  if (v13.trackedHuntId && !v13.completedHuntIds.includes(v13.trackedHuntId)) {
    const h = V13_APEX_HUNTS.find((x) => x.id === v13.trackedHuntId);
    if (h) {
      return finish({
        id: h.id, kind: 'boss', badge: 'APEX HUNT', title: h.title,
        plainAction: `Hunt ${h.title.replace(/^APEX HUNT:\s*/i, '')}`,
        howToHint: `Reward: +${h.rewardCr} CR · +${h.rewardAlloy} Alloy · +1 Skill Pt`,
        worldPos: getApexHuntWorldPos(h, seed), accentHex: '#F43F5E', progressText: '', requiredSuitTier: h.requiredSuitTier,
      });
    }
  }

  if (state?.v8Campaign?.campaignCompleted && !v13.expansionCompleted) {
    const ch = V13_EXPANSION_CHAPTERS[clamp(v13.activeExpansionIdx, 0, V13_EXPANSION_CHAPTERS.length - 1)];
    const step = ch?.steps?.[clamp(v13.activeExpansionStepIdx, 0, (ch?.steps?.length || 1) - 1)];
    if (ch && step) {
      const poi = findV13PoiById(step.targetPoiId);
      const wp = poi ? getV13PoiWorldPos(poi, seed) : [14, -24, 0];
      const cur = v13.stepCounters[step.id] || 0;
      const prog = step.goalCount > 1 ? `${Math.min(step.goalCount, cur)}/${step.goalCount}` : `${v13.activeExpansionStepIdx + 1}/${ch.steps.length}`;
      return finish({
        id: step.id, kind: step.kind === 'kill_named' ? 'boss' : 'objective',
        badge: `${ch.act} · ${ch.code}`, title: ch.title, plainAction: step.label,
        howToHint: 'Follow the Gold Star & Sonar Trail [Q]', worldPos: wp,
        accentHex: step.kind === 'kill_named' ? '#F43F5E' : '#F59E0B', progressText: prog,
        requiredSuitTier: ch.recommendedDepthM > 1450 ? 5 : ch.recommendedDepthM > 1050 ? 4 : ch.recommendedDepthM > 650 ? 3 : ch.recommendedDepthM > 350 ? 2 : 1,
      });
    }
  }
  return null;
}

export { V13_ALL_CHAPTERS, V13_ALL_CHARACTERS, V13_ALL_DIVE_BELLS, V13_ALL_POIS, V13_APEX_HUNTS, V13_EXTRA_POIS, V13_FACTIONS, V13_STORY_DECISIONS };
