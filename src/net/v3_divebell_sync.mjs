// Ironreef v4.0: Abyssal Expedition — Dive-Bell, Cursed Relics, Depth-Tier Elites & v4 Campaign/Wingman Sync
// Pure ES module (zero DOM / Three.js hard dependency; safe in Node tests and browsers).

const ROOM_CODE_CLEAN_RE = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;
export const V3_DIVE_BELL_ACTIONS = Object.freeze(['bank', 'descend', 'cancel', 'auto']);
export const V4_WINGMAN_MODES = Object.freeze(['solo', 'escort_1', 'escort_2']);

export function normalizeWingmanMode(mode = 'solo') {
  const s = String(mode || 'solo').trim().toLowerCase();
  if (s === 'escort_1' || s === '1' || s === '+1') return 'escort_1';
  if (s === 'escort_2' || s === '2' || s === '+2') return 'escort_2';
  return 'solo';
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cloneVec3 = (v) => (Array.isArray(v) && v.length >= 3 ? [r2(v[0]), r2(v[1]), r2(v[2])] : null);

/** Preserve sim's `'TIER_n_*'` string shelf ids (or numeric 1..3) losslessly across the wire. */
function cleanShelfId(v, fallback = 'TIER_1_SHALLOW') {
  if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 32);
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.min(3, Math.round(n)) : fallback;
}

function shelfIndexOf(v, fallback = 1) {
  const n = Number(v);
  if (Number.isFinite(n) && n >= 1) return Math.min(3, Math.round(n));
  const m = /([123])/.exec(String(v || ''));
  return m ? Number(m[1]) : fallback;
}

export function normalizeDiveBellAction(action = 'bank') {
  const s = String(action || 'bank').trim().toLowerCase();
  if (s === 'descend' || s === 'push' || s === 'deeper') return 'descend';
  if (s === 'cancel' || s === 'clear' || s === 'leave') return 'cancel';
  if (s === 'auto') return 'auto';
  return 'bank';
}

function normalizeQuickCode(raw) {
  return String(raw || '').toUpperCase().replace(/[0O]/g, 'Q').replace(/[I1]/g, 'L').replace(ROOM_CODE_CLEAN_RE, '').slice(0, 4);
}

function cloneVotes(votes) {
  const out = {};
  if (!votes) return out;
  const entries = votes instanceof Map ? Array.from(votes.entries()) : typeof votes === 'object' ? Object.entries(votes) : [];
  for (let i = 0; i < entries.length; i++) {
    const [k, v] = entries[i];
    if (k && v) out[String(k)] = normalizeDiveBellAction(v);
  }
  return out;
}

function packBell(b) {
  if (!b || typeof b !== 'object') return null;
  const out = {
    id: String(b.id || ''), pos: cloneVec3(b.pos),
    shelfTier: cleanShelfId(b.shelfTier ?? b.tier, 1),
    depthM: r2(b.depthM ?? (Array.isArray(b.pos) ? Math.max(0, -b.pos[1]) : 0)),
    radiusM: r2(b.radiusM ?? 24), status: String(b.status || 'idle'),
    activeAction: b.activeAction ?? b.action ?? b.mode ?? null,
    progressSec: r2(b.progressSec ?? b.holdoutSec ?? b.bankProgress ?? 0),
    durationSec: r2(b.durationSec ?? b.holdoutDurationSec ?? 28),
    cooldownSec: r2(b.cooldownSec ?? 0),
    bankBonusMult: r2(b.bankBonusMult ?? b.bonusMult ?? 1.25),
    ownerTeam: b.ownerTeam ?? null, ownerId: b.ownerId ?? null,
    unlocked: b.unlocked !== undefined ? Boolean(b.unlocked) : true,
    used: Boolean(b.used), completed: Boolean(b.completed), votes: cloneVotes(b.votes),
  };
  if (b.name) out.name = String(b.name);
  if (typeof b.progress === 'number') out.progress = r2(b.progress);
  return out;
}

function packRelic(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {
    id: String(r.id || ''), tierId: String(r.tierId || r.tier || 'shallow_core'),
    multiplier: r2(r.multiplier ?? 1.0),
    curseStacks: Number(r.curseStacks ?? r.curseWeight ?? (r.cursed ? 1 : 0)) || 0,
    baseValue: Number(r.baseValue ?? r.value ?? 0) || 0,
    pos: cloneVec3(r.pos), collected: Boolean(r.collected), banked: Boolean(r.banked),
    carrierId: r.carrierId ?? r.ownerId ?? null, ownerTeam: r.ownerTeam ?? null,
    shelfTier: Number(r.shelfTier ?? 1) || 1,
  };
  if (r.name) out.name = String(r.name);
  if (r.cursed !== undefined) out.cursed = Boolean(r.cursed);
  return out;
}

function clonePlayerRelic(entry) {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object') return null;
  return {
    id: String(entry.id || ''), tierId: String(entry.tierId || entry.tier || 'shallow_core'),
    multiplier: r2(entry.multiplier ?? 1.0), curseStacks: Number(entry.curseStacks ?? entry.curseWeight ?? 1) || 1,
    baseValue: Number(entry.baseValue ?? entry.value ?? 0) || 0,
  };
}

/** Pack compact JSON-safe v4.0 multi-stage campaign state for 20 Hz sync, catch-up & failover. */
export function packV4CampaignSnapshot(campaign) {
  if (!campaign || typeof campaign !== 'object') return null;
  const out = {
    chapterId: String(campaign.chapterId || campaign.opId || 'op_1_sunlit_shelf'),
    stageIndex: Math.max(0, Math.floor(Number(campaign.stageIndex) || 0)),
    totalStages: Math.max(1, Math.floor(Number(campaign.totalStages) || 4)),
    stageProgress: r2(Math.max(0, Math.min(1, Number(campaign.stageProgress) || 0))),
    extractionUnlocked: Boolean(campaign.extractionUnlocked),
    extractionCompletedByPlayer: Boolean(campaign.extractionCompletedByPlayer),
    discoveredStoryIds: Array.isArray(campaign.discoveredStoryIds)
      ? Array.from(new Set(campaign.discoveredStoryIds.filter((s) => typeof s === 'string' && s.trim())))
      : [],
  };
  if (campaign.opId) out.opId = String(campaign.opId);
  if (campaign.chapterCode) out.chapterCode = String(campaign.chapterCode);
  if (campaign.chapterTitle) out.chapterTitle = String(campaign.chapterTitle);
  if (campaign.isCampaignOp !== undefined) out.isCampaignOp = Boolean(campaign.isCampaignOp);
  if (campaign.bankedCountAtUnlock !== undefined) out.bankedCountAtUnlock = Math.max(0, Math.floor(Number(campaign.bankedCountAtUnlock) || 0));
  if (campaign.kelpArchInvestigated) out.kelpArchInvestigated = true;
  if (campaign.op1InterceptorSlain) out.op1InterceptorSlain = true;
  if (campaign.hadalRelicSecured) out.hadalRelicSecured = true;
  if (campaign.introBeatEmitted) out.introBeatEmitted = true;
  if (Array.isArray(campaign.storyBeacons)) {
    out.storyBeacons = campaign.storyBeacons
      .filter((b) => b && b.id)
      .map((b) => ({
        id: String(b.id),
        pos: cloneVec3(b.pos),
        scanned: Boolean(b.scanned),
        scanProgress: r2(b.scanProgress ?? (b.scanned ? 1 : 0)),
        stageIndex: Number.isFinite(b.stageIndex) ? Math.floor(b.stageIndex) : 0,
      }));
  }
  return out;
}

/** Apply a packed v4.0 campaign snapshot onto `matchState.v4Campaign` losslessly. */
export function applyV4CampaignSnapshot(matchState, rawCampaign) {
  if (!matchState || typeof matchState !== 'object' || !rawCampaign || typeof rawCampaign !== 'object') return matchState;
  const src = rawCampaign.v4Campaign && typeof rawCampaign.v4Campaign === 'object' ? rawCampaign.v4Campaign : rawCampaign;
  const dst = matchState.v4Campaign && typeof matchState.v4Campaign === 'object' ? matchState.v4Campaign : (matchState.v4Campaign = {});
  if (src.opId !== undefined) dst.opId = String(src.opId);
  dst.chapterId = String(src.chapterId || dst.chapterId || matchState.operationId || 'op_1_sunlit_shelf');
  if (src.chapterCode !== undefined) dst.chapterCode = String(src.chapterCode);
  if (src.chapterTitle !== undefined) dst.chapterTitle = String(src.chapterTitle);
  dst.stageIndex = Math.max(0, Math.floor(Number(src.stageIndex ?? dst.stageIndex ?? 0)));
  if (src.totalStages !== undefined) dst.totalStages = Math.max(1, Math.floor(Number(src.totalStages) || 4));
  dst.stageProgress = Math.max(0, Math.min(1, Number(src.stageProgress ?? dst.stageProgress ?? 0)));
  dst.extractionUnlocked = Boolean(src.extractionUnlocked);
  if (src.extractionCompletedByPlayer !== undefined) {
    dst.extractionCompletedByPlayer = Boolean(src.extractionCompletedByPlayer);
  }
  if (src.isCampaignOp !== undefined) dst.isCampaignOp = Boolean(src.isCampaignOp);
  if (src.bankedCountAtUnlock !== undefined) dst.bankedCountAtUnlock = Math.max(0, Math.floor(Number(src.bankedCountAtUnlock) || 0));
  if (src.kelpArchInvestigated) dst.kelpArchInvestigated = true;
  if (src.op1InterceptorSlain) dst.op1InterceptorSlain = true;
  if (src.hadalRelicSecured) dst.hadalRelicSecured = true;
  if (src.introBeatEmitted) dst.introBeatEmitted = true;
  if (Array.isArray(src.discoveredStoryIds)) {
    dst.discoveredStoryIds = Array.from(
      new Set([...(Array.isArray(dst.discoveredStoryIds) ? dst.discoveredStoryIds : []), ...src.discoveredStoryIds.filter((s) => typeof s === 'string')])
    );
  } else if (!Array.isArray(dst.discoveredStoryIds)) {
    dst.discoveredStoryIds = [];
  }
  if (Array.isArray(src.storyBeacons)) {
    if (!Array.isArray(dst.storyBeacons)) dst.storyBeacons = [];
    for (const sb of src.storyBeacons) {
      if (!sb?.id) continue;
      let ex = dst.storyBeacons.find((b) => b && b.id === sb.id);
      if (!ex) {
        ex = { id: sb.id, pos: sb.pos ? [...sb.pos] : [0, -24, -180], scanned: false, scanProgress: 0, stageIndex: sb.stageIndex ?? 0 };
        dst.storyBeacons.push(ex);
      }
      if (Array.isArray(sb.pos)) ex.pos = [...sb.pos];
      ex.scanned = Boolean(sb.scanned);
      ex.scanProgress = Number(sb.scanProgress ?? (sb.scanned ? 1 : 0));
      if (Number.isFinite(sb.stageIndex)) ex.stageIndex = Math.floor(sb.stageIndex);
    }
  }
  return matchState;
}

/** Pack compact JSON-safe v3.0 state (Dive-Bells, squad votes, Cursed Relics, curse stacks, Elites). */
export function packV3TierSnapshot(matchState) {
  if (!matchState || typeof matchState !== 'object') return null;
  const vt = matchState.v3Tier && typeof matchState.v3Tier === 'object' ? matchState.v3Tier : null;
  const packedTier = vt ? {
    currentShelf: cleanShelfId(vt.currentShelf),
    shelfIndex: shelfIndexOf(vt.shelfIndex ?? vt.currentShelf),
    shelfName: String(vt.shelfName || 'SUNLIT CORAL SHELF'),
    activeBellId: vt.activeBellId ?? null,
    bankBonusMult: r2(vt.bankBonusMult ?? 1.25),
    shelfMultiplier: r2(vt.shelfMultiplier ?? vt.relicMultiplier ?? matchState.shelfMultiplier ?? vt.bankBonusMult ?? 1.0),
    descentCount: Number(vt.descentCount ?? 0) || 0,
    voteSummary: vt.voteSummary && typeof vt.voteSummary === 'object' ? JSON.parse(JSON.stringify(vt.voteSummary)) : null,
    diveBells: Array.isArray(vt.diveBells) ? vt.diveBells.map(packBell).filter(Boolean) : [],
  } : null;

  const cursedRelics = Array.isArray(matchState.cursedRelics) ? matchState.cursedRelics.map(packRelic).filter(Boolean) : [];
  const depthRelicMeta = Array.isArray(matchState.depthRelics)
    ? matchState.depthRelics.filter((r) => r && (r.carrierId || r.ownerId || r.cursed || (r.curseStacks || 0) > 0 || r.banked)).map(packRelic).filter(Boolean)
    : [];

  const players = [];
  for (const p of matchState.players || []) {
    if (!p?.id) continue;
    if (p.curseStacks === undefined && !Array.isArray(p.cursedRelics) && !Array.isArray(p.cursedRelicIds) && p.shelfMultiplier === undefined && p.relicMultiplier === undefined && p.cursedRelicMultiplier === undefined) continue;
    const rec = { id: String(p.id), curseStacks: Number(p.curseStacks ?? 0) || 0 };
    if (Array.isArray(p.cursedRelics)) rec.cursedRelics = p.cursedRelics.map(clonePlayerRelic).filter(Boolean);
    if (Array.isArray(p.cursedRelicIds)) rec.cursedRelicIds = p.cursedRelicIds.map(String);
    if (p.shelfMultiplier !== undefined) rec.shelfMultiplier = r2(p.shelfMultiplier);
    if (p.relicMultiplier !== undefined) rec.relicMultiplier = r2(p.relicMultiplier);
    if (p.cursedRelicMultiplier !== undefined) rec.cursedRelicMultiplier = r2(p.cursedRelicMultiplier);
    if (p.acousticHeatMult !== undefined) rec.acousticHeatMult = r2(p.acousticHeatMult);
    players.push(rec);
  }

  const elites = [];
  for (const e of matchState.enemies || []) {
    if (!e?.id) continue;
    const mutator = e.mutator ?? e.eliteMutator ?? e.mutatorId ?? e.mutatorType ?? null;
    const hasMutators = Array.isArray(e.mutators) && e.mutators.length > 0;
    const hasTelegraph = e.telegraphUnblockable !== undefined || e.unblockableTelegraph !== undefined || Boolean(e.telegraphFlag);
    if (!e.isElite && !mutator && !hasMutators && !hasTelegraph && !(e.shelfTier > 1)) continue;
    const rec = { id: String(e.id), isElite: Boolean(e.isElite) };
    if (mutator !== null) rec.mutator = String(mutator);
    if (e.eliteMutator !== undefined) rec.eliteMutator = e.eliteMutator ? String(e.eliteMutator) : null;
    if (e.mutatorId !== undefined) rec.mutatorId = e.mutatorId ? String(e.mutatorId) : null;
    if (e.mutatorType !== undefined) rec.mutatorType = e.mutatorType ? String(e.mutatorType) : null;
    if (hasMutators) rec.mutators = e.mutators.map(String);
    if (e.shelfTier !== undefined) rec.shelfTier = Number(e.shelfTier) || 1;
    if (e.telegraphUnblockable !== undefined || e.unblockableTelegraph !== undefined) rec.telegraphUnblockable = Boolean(e.telegraphUnblockable ?? e.unblockableTelegraph);
    if (e.telegraphFlag !== undefined) rec.telegraphFlag = e.telegraphFlag ? String(e.telegraphFlag) : null;
    if (e.telegraphType !== undefined) rec.telegraphType = e.telegraphType ? String(e.telegraphType) : null;
    if (typeof e.telegraphTimer === 'number') rec.telegraphTimer = r2(e.telegraphTimer);
    if (e.packRole !== undefined) rec.packRole = e.packRole ? String(e.packRole) : null;
    elites.push(rec);
  }

  const v4Campaign = packV4CampaignSnapshot(matchState.v4Campaign);
  const wingmanMode = matchState.wingmanMode ? normalizeWingmanMode(matchState.wingmanMode) : undefined;

  return {
    v: 3,
    shelfMultiplier: r2(matchState.shelfMultiplier ?? packedTier?.shelfMultiplier ?? packedTier?.bankBonusMult ?? 1.0),
    v3Tier: packedTier, cursedRelics, depthRelicMeta, players, elites,
    ...(v4Campaign ? { v4Campaign } : {}),
    ...(wingmanMode ? { wingmanMode } : {}),
  };
}

/** Apply a packed v3.0 Dive-Bell, Cursed Relic, and Depth-Tier Elite snapshot onto `matchState`. */
export function applyV3TierSnapshot(matchState, rawSnap) {
  if (!matchState || typeof matchState !== 'object' || !rawSnap || typeof rawSnap !== 'object') return matchState;
  const snap = rawSnap.v3 && typeof rawSnap.v3 === 'object' ? rawSnap.v3 : rawSnap;
  if (typeof snap.shelfMultiplier === 'number' && (matchState.shelfMultiplier !== undefined || snap.v3Tier)) {
    matchState.shelfMultiplier = snap.shelfMultiplier;
  }

  if (snap.v3Tier && typeof snap.v3Tier === 'object') {
    const src = snap.v3Tier;
    const dst = matchState.v3Tier && typeof matchState.v3Tier === 'object' ? matchState.v3Tier : (matchState.v3Tier = {});
    dst.currentShelf = cleanShelfId(src.currentShelf ?? dst.currentShelf);
    dst.shelfIndex = shelfIndexOf(src.shelfIndex ?? src.currentShelf ?? dst.shelfIndex);
    dst.shelfName = String(src.shelfName || dst.shelfName || 'SUNLIT CORAL SHELF');
    dst.activeBellId = src.activeBellId ?? null;
    dst.bankBonusMult = Number(src.bankBonusMult ?? dst.bankBonusMult ?? 1.25);
    dst.descentCount = Number(src.descentCount ?? dst.descentCount ?? 0) || 0;
    if (src.shelfMultiplier !== undefined) dst.shelfMultiplier = Number(src.shelfMultiplier);
    dst.voteSummary = src.voteSummary ? JSON.parse(JSON.stringify(src.voteSummary)) : null;

    if (Array.isArray(src.diveBells)) {
      if (!Array.isArray(dst.diveBells)) dst.diveBells = [];
      for (const sb of src.diveBells) {
        if (!sb?.id) continue;
        let bell = dst.diveBells.find((x) => x?.id === sb.id);
        if (!bell) { bell = { id: sb.id, pos: sb.pos ? [...sb.pos] : [0, -112, 0] }; dst.diveBells.push(bell); }
        if (sb.name) bell.name = sb.name;
        if (Array.isArray(sb.pos)) bell.pos = [...sb.pos];
        bell.shelfTier = sb.shelfTier;
        if (bell.tier !== undefined) bell.tier = sb.shelfTier;
        bell.depthM = sb.depthM; bell.radiusM = sb.radiusM; bell.status = sb.status;
        bell.activeAction = sb.activeAction;
        if (bell.action !== undefined || sb.activeAction !== null) bell.action = sb.activeAction;
        if (bell.mode !== undefined) bell.mode = sb.activeAction;
        bell.progressSec = sb.progressSec;
        if (bell.holdoutSec !== undefined) bell.holdoutSec = sb.progressSec;
        if (bell.bankProgress !== undefined) bell.bankProgress = sb.progressSec;
        if (typeof sb.progress === 'number') bell.progress = sb.progress;
        bell.durationSec = sb.durationSec; bell.cooldownSec = sb.cooldownSec;
        bell.bankBonusMult = sb.bankBonusMult; bell.ownerTeam = sb.ownerTeam; bell.ownerId = sb.ownerId;
        bell.unlocked = Boolean(sb.unlocked); bell.used = Boolean(sb.used); bell.completed = Boolean(sb.completed);
        bell.votes = cloneVotes(sb.votes);
      }
    }
  }

  if (Array.isArray(snap.cursedRelics)) {
    if (snap.cursedRelics.length > 0) {
      if (!Array.isArray(matchState.cursedRelics)) matchState.cursedRelics = [];
      for (const sr of snap.cursedRelics) {
        if (!sr?.id) continue;
        let rl = matchState.cursedRelics.find((x) => x?.id === sr.id);
        if (!rl) matchState.cursedRelics.push({ ...sr, pos: sr.pos ? [...sr.pos] : [0, -120, 0] });
        else { Object.assign(rl, sr); if (Array.isArray(sr.pos)) rl.pos = [...sr.pos]; }
      }
    } else if (Array.isArray(matchState.cursedRelics) && matchState.cursedRelics.length > 0) {
      matchState.cursedRelics.length = 0;
    }
  }

  if (Array.isArray(snap.depthRelicMeta) && Array.isArray(matchState.depthRelics)) {
    for (const sm of snap.depthRelicMeta) {
      const ex = matchState.depthRelics.find((r) => r?.id === sm.id);
      if (!ex) continue;
      ex.collected = Boolean(sm.collected);
      if (sm.banked !== undefined) ex.banked = Boolean(sm.banked);
      if (sm.carrierId !== undefined) ex.carrierId = sm.carrierId;
      if (sm.ownerTeam !== undefined) ex.ownerTeam = sm.ownerTeam;
      if (sm.curseStacks > 0) ex.curseStacks = sm.curseStacks;
      if (sm.cursed !== undefined) ex.cursed = Boolean(sm.cursed);
      if (sm.multiplier) ex.multiplier = sm.multiplier;
    }
  }

  if (Array.isArray(snap.players) && Array.isArray(matchState.players)) {
    for (const sp of snap.players) {
      const p = matchState.players.find((x) => x?.id === sp.id);
      if (!p) continue;
      p.curseStacks = Number(sp.curseStacks ?? 0) || 0;
      if (Array.isArray(sp.cursedRelics)) p.cursedRelics = sp.cursedRelics.map(clonePlayerRelic).filter(Boolean);
      if (Array.isArray(sp.cursedRelicIds)) p.cursedRelicIds = [...sp.cursedRelicIds];
      if (sp.shelfMultiplier !== undefined) p.shelfMultiplier = sp.shelfMultiplier;
      if (sp.relicMultiplier !== undefined) p.relicMultiplier = sp.relicMultiplier;
      if (sp.cursedRelicMultiplier !== undefined) p.cursedRelicMultiplier = sp.cursedRelicMultiplier;
      if (sp.acousticHeatMult !== undefined) p.acousticHeatMult = sp.acousticHeatMult;
    }
  }

  if (Array.isArray(snap.elites) && Array.isArray(matchState.enemies)) {
    for (const se of snap.elites) {
      const e = matchState.enemies.find((x) => x?.id === se.id);
      if (!e) continue;
      e.isElite = Boolean(se.isElite);
      if (se.mutator !== undefined) e.mutator = se.mutator;
      if (se.eliteMutator !== undefined) e.eliteMutator = se.eliteMutator;
      if (se.mutatorId !== undefined) e.mutatorId = se.mutatorId;
      if (se.mutatorType !== undefined) e.mutatorType = se.mutatorType;
      if (Array.isArray(se.mutators)) e.mutators = [...se.mutators];
      if (se.shelfTier !== undefined) e.shelfTier = se.shelfTier;
      if (se.telegraphUnblockable !== undefined) {
        e.telegraphUnblockable = Boolean(se.telegraphUnblockable);
        if (e.unblockableTelegraph !== undefined) e.unblockableTelegraph = Boolean(se.telegraphUnblockable);
      }
      if (se.telegraphFlag !== undefined) e.telegraphFlag = se.telegraphFlag;
      if (se.telegraphType !== undefined) e.telegraphType = se.telegraphType;
      if (typeof se.telegraphTimer === 'number') e.telegraphTimer = se.telegraphTimer;
      if (se.packRole !== undefined) e.packRole = se.packRole;
    }
  }

  if (snap.v4Campaign && typeof snap.v4Campaign === 'object') {
    applyV4CampaignSnapshot(matchState, snap.v4Campaign);
  }
  if (snap.wingmanMode) {
    matchState.wingmanMode = normalizeWingmanMode(snap.wingmanMode);
  }

  return matchState;
}

/** Encode a deterministic reliable Dive-Bell squad vote event (Bank vs. Descend consensus). */
export function encodeDiveBellVoteEvent(playerId, bellId, action = 'bank') {
  return { v: 3, kind: 'dive_bell_vote', playerId: String(playerId || 'p1'), bellId: String(bellId || ''), action: normalizeDiveBellAction(action) };
}

/** Build a shareable 1-click Title Quick-Room Invite URL (`?room=XXXX&mode=...&op=...`). */
export function buildTitleQuickRoomLink({ roomCode = '', mode = 'coop_pve', opId = '', operationId = '', wingmanMode = '', baseUrl = '' } = {}) {
  const code = normalizeQuickCode(roomCode);
  if (!code) return '';
  const params = new URLSearchParams();
  params.set('room', code);
  params.set('mode', mode === 'pvpve_2v2' ? 'pvpve_2v2' : 'coop_pve');
  const cleanOp = String(opId || operationId || '').trim();
  if (cleanOp) params.set('op', cleanOp);
  if (wingmanMode && wingmanMode !== 'solo') params.set('wingman', normalizeWingmanMode(wingmanMode));

  const href = baseUrl || (typeof window !== 'undefined' && /^https?:/i.test(window.location?.href || '') ? window.location.href : '');
  if (!href) return `?${params.toString()}`;
  try {
    const u = new URL(href);
    u.search = params.toString();
    u.hash = '';
    return u.toString();
  } catch (_) {
    return `?${params.toString()}`;
  }
}
