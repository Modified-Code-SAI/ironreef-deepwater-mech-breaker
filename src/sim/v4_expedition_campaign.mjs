// Pure deterministic v4.0 Multi-Stage 4-Chapter Deep-Sea Expedition Campaign & Guidance System.
// Paced 12-20 min exploration chapters across OP 01-04 + Endless + 2v2 with voluntary Dive-Bell extraction.
// Zero DOM / Zero Three.js dependencies.

import { clamp, hashStringSeed } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';

const r1 = (n) => Math.round(n * 10) / 10;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const stg = (id, title, shortLabel, kind, beatId, storyHint) => Object.freeze({ id, title, shortLabel, kind, beatId, storyHint });

export const EXPEDITION_CHAPTERS = Object.freeze({
  op_1_sunlit_shelf: Object.freeze({
    opId: 'op_1_sunlit_shelf', chapterId: 'ch1_reef_reclamation', chapterCode: 'CH 01', chapterTitle: 'REEF RECLAMATION',
    preferredBellId: 'bell_shelf_1_2', introBeatId: 'beat_ch1_intro',
    introHint: 'VALKYRIE-ACTUAL: Ping Sonar [Q] and scan the Pelagic Survey Beacon across the coral shelf.',
    stages: Object.freeze([
      stg('op1_s1_survey', 'PELAGIC SURVEY', 'PING SONAR & SCAN BEACON', 'story_beacon', 'beat_ch1_survey', 'Acoustic relay lost on outer shelf. Ping [Q] and scan the survey buoy.'),
      stg('op1_s2_sandbox', '360 REEF DECRYPT', 'DECRYPT 2 VAULTS OR SOS', 'vault_or_sos', 'beat_ch1_decrypt', 'Explore the 360° reef & kelp basin to decrypt 2 Black-Box Vaults or Wreck SOS logs.'),
      stg('op1_s3_kelp_contact', 'KELP CATHEDRAL CONTACT', 'BREAK CARTEL INTERCEPTOR', 'elite_target', 'beat_ch1_contact', 'Cartel Elite Interceptor detected inside the Sunken Kelp Cathedral Arch.'),
      stg('op1_s4_extract', 'VOLUNTARY EXTRACTION', 'EXTRACT AT DIVE-BELL', 'dive_bell', 'beat_ch1_extract', 'Dive-Bell Alpha cleared. Explore freely or dock at any Dive-Bell to extract.'),
    ]),
  }),
  op_2_dreadnought_purge: Object.freeze({
    opId: 'op_2_dreadnought_purge', chapterId: 'ch2_graveyard_purge', chapterCode: 'CH 02', chapterTitle: 'GRAVEYARD PURGE',
    preferredBellId: 'bell_shelf_2_3', introBeatId: 'beat_ch2_intro',
    introHint: 'VALKYRIE-ACTUAL: Carrier IX beacons ping beneath the Twilight shelf. Scan 2 SOS logs.',
    stages: Object.freeze([
      stg('op2_s1_sos', 'TWILIGHT SOS TRIAGE', 'SCAN 2 TWILIGHT SOS', 'sos_beacon', 'beat_ch2_sos', 'Triangulate 2 Wreck SOS beacons across the Dreadnought drop-off.'),
      stg('op2_s2_clusters', 'MINE & VAULT PURGE', 'CLEAR 3 MINES OR VAULTS', 'mine_or_vault', 'beat_ch2_clusters', 'Clear 3 Cartel sea-mine or black-box vault clusters around the Reactor Bay.'),
      stg('op2_s3_kraken', 'KRAKEN-CORE BREACH', 'BREAK KRAKEN-CORE', 'boss', 'beat_ch2_kraken', 'AEGIS KRAKEN-CORE locked the bay. Shatter its 3 cooling pylons and break the core.'),
      stg('op2_s4_extract', 'VOLUNTARY EXTRACTION', 'EXTRACT AT DIVE-BELL', 'dive_bell', 'beat_ch2_extract', 'Dive-Bell Bravo cleared. Salvage the graveyard or bank at any Dive-Bell.'),
    ]),
  }),
  op_3_charybdis_abyss: Object.freeze({
    opId: 'op_3_charybdis_abyss', chapterId: 'ch3_project_charybdis', chapterCode: 'CH 03', chapterTitle: 'PROJECT CHARYBDIS',
    preferredBellId: 'bell_shelf_3_apex', introBeatId: 'beat_ch3_intro',
    introHint: 'VALKYRIE-ACTUAL: Descend below -250m and trace the hydrothermal acoustic anomaly.',
    stages: Object.freeze([
      stg('op3_s1_signal', 'HYDROTHERMAL SIGNAL', 'DESCEND & SCAN SIGNAL', 'story_beacon', 'beat_ch3_signal', 'Drop past -250m and scan the Hydrothermal Signal near the Basalt Canyon.'),
      stg('op3_s2_deep_vault', 'DEEP RELIC VAULT', 'CRACK DEEP RELIC VAULT', 'vault', 'beat_ch3_vault', 'Crack a Deep Relic Vault to pull Project Charybdis telemetry.'),
      stg('op3_s3_charybdis', 'LEVIATHAN HUNT', 'BREAK CHARYBDIS', 'boss', 'beat_ch3_boss', 'CHARYBDIS Leviathan inbound. Shatter spine nodes and anchor against its vortex.'),
      stg('op3_s4_extract', 'VOLUNTARY EXTRACTION', 'EXTRACT AT DIVE-BELL', 'dive_bell', 'beat_ch3_extract', 'Dive-Bell Apex unlocked. Complete voluntary extraction when ready.'),
    ]),
  }),
  op_4_apex_boss_raid: Object.freeze({
    opId: 'op_4_apex_boss_raid', chapterId: 'ch4_hadal_showdown', chapterCode: 'CH 04', chapterTitle: 'HADAL CORE SHOWDOWN',
    preferredBellId: 'bell_shelf_3_apex', introBeatId: 'beat_ch4_intro',
    introHint: 'VALKYRIE-ACTUAL: Final chapter. Break Kraken-Core, slay Charybdis, secure a Hadal Relic.',
    stages: Object.freeze([
      stg('op4_s1_kraken', 'REACTOR ASSAULT', 'BREAK KRAKEN-CORE', 'boss', 'beat_ch4_kraken', 'Neutralize AEGIS KRAKEN-CORE in the Reactor Bay.'),
      stg('op4_s2_charybdis', 'TRENCH LEVIATHAN', 'BREAK CHARYBDIS', 'boss', 'beat_ch4_charybdis', 'Track and defeat CHARYBDIS in the Hadal Caldera.'),
      stg('op4_s3_hadal_relic', 'HADAL RELIC RECOVERY', 'SECURE HADAL RELIC', 'relic', 'beat_ch4_relic', 'Recover a high-multiplier Hadal Relic from the caldera rim.'),
      stg('op4_s4_extract', 'APEX EXTRACTION', 'EXTRACT AT DIVE-BELL', 'dive_bell', 'beat_ch4_extract', 'Apex Dive-Bell cleared. Bank your relics to conclude the expedition.'),
    ]),
  }),
  endless_abyss: Object.freeze({
    opId: 'endless_abyss', chapterId: 'endless', chapterCode: 'ENDLESS', chapterTitle: 'ENDLESS ABYSS',
    preferredBellId: 'bell_shelf_1_2', introBeatId: 'beat_endless_intro',
    introHint: 'VALKYRIE-ACTUAL: Boundless deep sectors open. Salvage, descend shelves, and survive.',
    stages: Object.freeze([
      stg('endless_s1', 'BOUNDLESS SALVAGE', 'SALVAGE & DESCEND', 'relic', 'beat_endless_loop', 'Explore all 360° sectors, harvest Cursed Relics, and escalate at Dive-Bells.'),
    ]),
  }),
  pvpve_2v2: Object.freeze({
    opId: 'pvpve_2v2', chapterId: 'pvpve_2v2', chapterCode: '2V2', chapterTitle: 'SYNDICATE CLASH',
    preferredBellId: 'bell_shelf_1_2', introBeatId: 'beat_2v2_intro',
    introHint: 'VALKYRIE-ACTUAL: Rival Syndicate squad in basin. Secure vaults and bank salvage first.',
    stages: Object.freeze([
      stg('pvp_s1', 'SYNDICATE SALVAGE', 'SECURE & BANK SALVAGE', 'vault_or_sos', 'beat_2v2_clash', 'Out-bank the rival squad to reach the target salvage quota.'),
    ]),
  }),
});

function pickSurveyBeaconPos(spawnPos, targetDistM, seed, preferDeep = false) {
  const sx = spawnPos?.[0] ?? 14, sz = spawnPos?.[2] ?? 0;
  let best = null;
  for (let i = 0; i < 16; i++) {
    const ang = -Math.PI * 0.65 + (i / 16) * Math.PI * 2;
    const x = Math.round(sx + Math.cos(ang) * targetDistM), z = Math.round(sz + Math.sin(ang) * targetDistM);
    const groundY = sampleSeabedHeight(x, z, seed);
    const score = preferDeep ? Math.abs(-groundY - 310) : Math.abs(-groundY - 48);
    if (!best || score < best.score) best = { pos: [x, r1(groundY + 2.6), z], score };
  }
  return best.pos;
}

export function createExpeditionCampaignState(opId, seed = 1337, worldState = null) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(seed || 1337);
  const isCanonicalOp = Boolean(opId && EXPEDITION_CHAPTERS[opId]);
  const resolvedId = isCanonicalOp ? opId : 'op_1_sunlit_shelf';
  const spec = EXPEDITION_CHAPTERS[resolvedId];
  const spawnPos = worldState?.players?.[0]?.pos || (opId === 'op_3_charybdis_abyss' ? [152, -268, -286] : [14, -16, 0]);
  const storyBeacons = [];
  if (resolvedId === 'op_1_sunlit_shelf') {
    storyBeacons.push({ id: 'survey_op1_beacon', label: 'PELAGIC SURVEY BEACON', pos: pickSurveyBeaconPos(spawnPos, 265, numSeed, false), radiusM: 26.0, scanProgress: 0, scanned: false, storyBeatId: 'beat_ch1_survey_scanned' });
  } else if (resolvedId === 'op_3_charybdis_abyss') {
    storyBeacons.push({ id: 'survey_op3_signal', label: 'HYDROTHERMAL SIGNAL', pos: pickSurveyBeaconPos(spawnPos, 240, numSeed + 99, true), radiusM: 28.0, scanProgress: 0, scanned: false, storyBeatId: 'beat_ch3_signal_scanned' });
  }
  return {
    opId: isCanonicalOp ? resolvedId : null, chapterId: spec.chapterId, chapterCode: spec.chapterCode, chapterTitle: spec.chapterTitle,
    stageIndex: 0, totalStages: spec.stages.length, stageProgress: 0,
    extractionUnlocked: false, extractionCompletedByPlayer: false, bankedCountAtUnlock: 0,
    discoveredStoryIds: [], storyBeacons, kelpArchInvestigated: false, op1InterceptorId: null,
    op1InterceptorSlain: false, stage2BaselineElites: 0, hadalRelicSecured: false, introBeatEmitted: false,
    isCampaignOp: Boolean(isCanonicalOp && resolvedId !== 'endless_abyss' && resolvedId !== 'pvpve_2v2'),
  };
}

function pushCampaignEvent(state, evt) {
  state.recentEvents?.push(evt);
  if (evt.audio && state.stats) state.stats.audioEventsCount = (state.stats.audioEventsCount || 0) + 1;
}

function recordStoryBeat(state, camp, beatId, storyHint, pos = null) {
  if (!beatId) return;
  if (!camp.discoveredStoryIds.includes(beatId)) camp.discoveredStoryIds.push(beatId);
  pushCampaignEvent(state, { kind: 'campaign_story_beat', type: 'campaign_story_beat', audio: true, opId: camp.opId, chapterId: camp.chapterId, chapterCode: camp.chapterCode, stageIndex: camp.stageIndex, beatId, storyHint, pos: pos ? [...pos] : null });
}

function ensureOp1Interceptor(state, camp) {
  if (camp.op1InterceptorId) return;
  const arch = (state.heroLandmarks || []).find((l) => l.landmarkType === 'kelp_cathedral_arch');
  const basePos = arch?.pos ? [arch.pos[0] + 12, Math.min(-24, arch.pos[1] + 12), arch.pos[2] - 8] : [-24, -68, -118];
  const ent = createEnemyEntity('op1_cartel_interceptor', 'manta_drone', basePos, state._rng || (() => 0.42), { isElite: true });
  assignEliteMutator(ent, 'overcharged_capacitor');
  ent.useMutatorWindup = true;
  if (state.soloEnemyScale && state.soloEnemyScale < 1) {
    ent.maxHp = Math.round(ent.maxHp * state.soloEnemyScale);
    ent.hp = ent.maxHp;
  }
  ent.campaignTag = 'op1_cartel_interceptor';
  state.enemies?.push(ent);
  camp.op1InterceptorId = ent.id;
  camp.stage2BaselineElites = state.stats?.elitesSlainCount || 0;
}

const findPreferredBell = (state, id) => (state?.v3Tier?.diveBells || []).find((b) => b.id === id) || state?.v3Tier?.diveBells?.[0] || null;

function evaluateStage(state, camp, spec) {
  const st = spec.stages[camp.stageIndex];
  if (!st) return { done: false, progress: 1 };
  const stats = state.stats || {}, id = st.id;
  if (id === 'op1_s1_survey') {
    const sonarOk = (stats.sonarPingsCount || 0) >= 1, sb = camp.storyBeacons[0];
    const scanOk = Boolean(sb?.scanned || (stats.sosScannedCount || 0) >= 1);
    return { done: sonarOk && scanOk, progress: clamp((sonarOk ? 0.45 : 0) + (scanOk ? 0.55 : (sb?.scanProgress || 0) * 0.55), 0, 1) };
  }
  if (id === 'op1_s2_sandbox') {
    const cnt = (stats.vaultsCrackedCount || 0) + (stats.sosScannedCount || 0);
    return { done: cnt >= 2, progress: clamp(cnt / 2, 0, 1) };
  }
  if (id === 'op1_s3_kelp_contact') {
    ensureOp1Interceptor(state, camp);
    const archPos = (state.heroLandmarks || []).find((l) => l.landmarkType === 'kelp_cathedral_arch')?.pos || [-32, -75, -114];
    for (const p of state.players || []) if (p?.alive && p.isHuman && dist3(p.pos, archPos) <= 78) camp.kelpArchInvestigated = true;
    if ((state.discoveredLandmarks || []).some((d) => d.includes('kelp_cathedral'))) camp.kelpArchInvestigated = true;
    const target = (state.enemies || []).find((e) => e.id === camp.op1InterceptorId);
    if ((target && !target.alive) || (stats.elitesSlainCount || 0) > camp.stage2BaselineElites) { camp.op1InterceptorSlain = true; camp.kelpArchInvestigated = true; }
    return { done: camp.kelpArchInvestigated && camp.op1InterceptorSlain, progress: (camp.kelpArchInvestigated ? 0.35 : 0) + (camp.op1InterceptorSlain ? 0.65 : 0) };
  }
  if (id === 'op2_s1_sos') return { done: (stats.sosScannedCount || 0) >= 2, progress: clamp((stats.sosScannedCount || 0) / 2, 0, 1) };
  if (id === 'op2_s2_clusters') {
    const cnt = (stats.minesDetonatedCount || 0) + (stats.vaultsCrackedCount || 0);
    return { done: cnt >= 3, progress: clamp(cnt / 3, 0, 1) };
  }
  if (id === 'op2_s3_kraken' || id === 'op4_s1_kraken') return { done: !!stats.krakenSlain, progress: stats.krakenSlain ? 1 : 0 };
  if (id === 'op3_s1_signal') {
    const depthOk = (stats.maxDepthReachedM || 0) >= 250, sb = camp.storyBeacons[0];
    const scanOk = Boolean(sb?.scanned || (stats.sosScannedCount || 0) >= 1);
    return { done: depthOk && scanOk, progress: clamp((depthOk ? 0.45 : clamp((stats.maxDepthReachedM || 0) / 250, 0, 0.45)) + (scanOk ? 0.55 : (sb?.scanProgress || 0) * 0.55), 0, 1) };
  }
  if (id === 'op3_s2_deep_vault') return { done: (stats.vaultsCrackedCount || 0) >= 1, progress: clamp(stats.vaultsCrackedCount || 0, 0, 1) };
  if (id === 'op3_s3_charybdis' || id === 'op4_s2_charybdis') return { done: !!stats.leviathanSlain, progress: stats.leviathanSlain ? 1 : 0 };
  if (id === 'op4_s3_hadal_relic') { const ok = Boolean(camp.hadalRelicSecured || (stats.relicsCollectedCount || 0) >= 1); return { done: ok, progress: ok ? 1 : 0 }; }
  return { done: false, progress: st.kind === 'dive_bell' && camp.extractionCompletedByPlayer ? 1 : 0 };
}

export function stepExpeditionCampaign(state, dt = 1 / 60, resolvedControls = null) {
  const camp = state?.v4Campaign;
  if (!camp) return null;
  const spec = EXPEDITION_CHAPTERS[camp.opId || 'op_1_sunlit_shelf'] || EXPEDITION_CHAPTERS.op_1_sunlit_shelf;
  if (!camp.introBeatEmitted) {
    camp.introBeatEmitted = true;
    recordStoryBeat(state, camp, spec.introBeatId, spec.introHint, state.players?.[0]?.pos || null);
  }
  // Human-only Story Beacon scanning (Escort AI wingmen NEVER scan story beacons)
  const players = state.players || [];
  for (let b = 0; b < camp.storyBeacons.length; b++) {
    const sb = camp.storyBeacons[b];
    if (!sb || sb.scanned) continue;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || !p.alive || !p.isHuman) continue;
      const d = dist3(p.pos, sb.pos), ctrl = resolvedControls?.get?.(p.id) || {};
      if (d <= (sb.radiusM || 26) && (ctrl.interactBeacon || ctrl.fireSonar || d <= 18.0)) {
        sb.scanProgress = clamp((sb.scanProgress || 0) + (dt / 2.2) * (ctrl.interactBeacon ? 2.0 : 1.0), 0, 1);
        if (sb.scanProgress >= 1.0) {
          sb.scanned = true;
          recordStoryBeat(state, camp, sb.storyBeatId, `${sb.label} decrypted. Telemetry relayed to Valkyrie-Actual.`, sb.pos);
        }
        break;
      }
    }
  }
  if (camp.extractionUnlocked && !camp.extractionCompletedByPlayer && (state.stats?.diveBellsBankedCount || 0) > (camp.bankedCountAtUnlock || 0)) {
    camp.extractionCompletedByPlayer = true;
  }
  for (let guard = 0; guard < 3; guard++) {
    const res = evaluateStage(state, camp, spec);
    camp.stageProgress = r1(res.progress * 100) / 100;
    if (!res.done || camp.stageIndex >= spec.stages.length - 1) break;
    camp.stageIndex++;
    camp.stageProgress = 0;
    const next = spec.stages[camp.stageIndex];
    pushCampaignEvent(state, { kind: 'campaign_stage_advance', type: 'campaign_stage_advance', audio: true, opId: camp.opId, chapterId: camp.chapterId, chapterCode: camp.chapterCode, stageIndex: camp.stageIndex, totalStages: spec.stages.length, stageId: next.id, stageTitle: next.title, shortLabel: next.shortLabel, storyHint: next.storyHint });
    recordStoryBeat(state, camp, next.beatId, next.storyHint, players[0]?.pos || null);
    if (next.kind === 'dive_bell' && !camp.extractionUnlocked) {
      camp.extractionUnlocked = true;
      camp.bankedCountAtUnlock = state.stats?.diveBellsBankedCount || 0;
      const bell = findPreferredBell(state, spec.preferredBellId);
      pushCampaignEvent(state, { kind: 'extraction_unlocked', type: 'extraction_unlocked', audio: true, opId: camp.opId, chapterId: camp.chapterId, bellId: bell?.id || spec.preferredBellId, pos: bell?.pos ? [...bell.pos] : null });
    }
  }
  return camp;
}

function nearestPos(list, origin, filterFn) {
  let best = null, bestD = Infinity;
  for (let i = 0; i < (list?.length || 0); i++) {
    const item = list[i];
    if (!item || !item.pos || (filterFn && !filterFn(item))) continue;
    const d = dist3(origin, item.pos);
    if (d < bestD) { bestD = d; best = item.pos; }
  }
  return best;
}

export function getActiveGuidanceTarget(state, player = null) {
  const camp = state?.v4Campaign, p = player || state?.players?.[0] || { pos: [0, -16, 0] }, origin = p.pos || [0, -16, 0];
  const spec = EXPEDITION_CHAPTERS[camp?.opId || 'op_1_sunlit_shelf'] || EXPEDITION_CHAPTERS.op_1_sunlit_shelf;
  const stageIdx = clamp(camp?.stageIndex || 0, 0, spec.stages.length - 1), st = spec.stages[stageIdx];
  let worldPos = null;
  if (st.kind === 'story_beacon') worldPos = camp?.storyBeacons?.find((b) => !b.scanned)?.pos || nearestPos(state.sosBeacons, origin, (b) => !b.scanned);
  else if (st.kind === 'vault_or_sos') {
    const vPos = nearestPos(state.salvageVaults, origin, (v) => !v.claimed), sPos = nearestPos(state.sosBeacons, origin, (b) => !b.scanned);
    worldPos = vPos && sPos ? (dist3(origin, vPos) <= dist3(origin, sPos) ? vPos : sPos) : (vPos || sPos);
  } else if (st.kind === 'sos_beacon') worldPos = nearestPos(state.sosBeacons, origin, (b) => !b.scanned);
  else if (st.kind === 'mine_or_vault') {
    const mPos = nearestPos(state.seaMines, origin, (m) => m.alive), vPos = nearestPos(state.salvageVaults, origin, (v) => !v.claimed);
    worldPos = mPos && vPos ? (dist3(origin, mPos) <= dist3(origin, vPos) ? mPos : vPos) : (mPos || vPos);
  } else if (st.kind === 'vault') worldPos = nearestPos(state.salvageVaults, origin, (v) => !v.claimed && -v.pos[1] >= 160) || nearestPos(state.salvageVaults, origin, (v) => !v.claimed);
  else if (st.kind === 'elite_target') worldPos = (state.enemies || []).find((e) => e.id === camp?.op1InterceptorId && e.alive)?.pos || (state.heroLandmarks || []).find((l) => l.landmarkType === 'kelp_cathedral_arch')?.pos || [-32, -72, -114];
  else if (st.kind === 'boss') {
    const arch = st.id.includes('kraken') ? 'kraken_core' : 'charybdis_leviathan';
    worldPos = (state.enemies || []).find((e) => e.alive && e.archetype === arch)?.pos || (arch === 'kraken_core' ? [82, -182, -204] : [195, -310, -325]);
  } else if (st.kind === 'relic') worldPos = nearestPos(state.depthRelics, origin, (r) => !r.collected && r.tierId === 'hadal_artifact') || nearestPos(state.depthRelics, origin, (r) => !r.collected);
  else if (st.kind === 'dive_bell') {
    const bell = findPreferredBell(state, spec.preferredBellId);
    worldPos = bell?.pos ? [bell.pos[0], bell.pos[1] + 4.0, bell.pos[2]] : [20, -108, -135];
  }
  if (!worldPos) {
    const bell = findPreferredBell(state, spec.preferredBellId);
    worldPos = bell?.pos ? [bell.pos[0], bell.pos[1] + 4.0, bell.pos[2]] : [origin[0], origin[1], origin[2] - 120];
  }
  return {
    chapterCode: spec.chapterCode, chapterTitle: spec.chapterTitle, stageIndex: stageIdx, totalStages: spec.stages.length,
    stageTitle: st.title, shortLabel: st.shortLabel, worldPos: [r1(worldPos[0]), r1(worldPos[1]), r1(worldPos[2])],
    distanceM: r1(dist3(origin, worldPos)), verticalDeltaM: r1(worldPos[1] - origin[1]), kind: st.kind,
    extractionReady: Boolean(camp?.extractionUnlocked), storyHint: st.storyHint,
  };
}

export function canCompleteOperationVictory(state) {
  if (!state || state.matchStatus !== 'active' || state.operation?.endless) return false;
  if (state.mode === 'pvpve_2v2') return (state.teamScores?.alpha || 0) >= state.targetSalvage || (state.teamScores?.bravo || 0) >= state.targetSalvage;
  return Boolean(state.v4Campaign?.extractionUnlocked && state.v4Campaign?.extractionCompletedByPlayer);
}
