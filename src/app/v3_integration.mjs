// Ironreef v3.0: Abyssal Descent — Runtime Integration Glue (audio-net owned)
// Bridges sim `state.v3Tier` / Cursed Relics / Depth-Tier Elites into the 6-stem audio studio,
// Dive-Bell squad vote netcode, Title Quick-Room invite links, and Glass-Blade UI audio callbacks.
// Zero Three.js dependency; safe to import in Node.

import { buildTitleQuickRoomLink, encodeDiveBellVoteEvent, normalizeDiveBellAction } from '../net/v3_divebell_sync.mjs';
import { interactDiveBellGate } from '../sim/v3_tiered_extraction.mjs';

const DIVE_BELL_EVENT_KINDS = ['dive_bell_vote', 'dive_bell_started', 'dive_bell_banked', 'dive_bell_descend', 'dive_bell_lock', 'dive_bell_bank'];

const ACTIVE_BELL_STATUSES = new Set(['active', 'banking', 'bank', 'descending', 'descend', 'holdout', 'voting']);
const TELEGRAPH_RANGE_M = 170;
const TELEGRAPH_COOLDOWN_SEC = 0.6;

function shelfFromDepth(depthM) {
  const d = Math.max(0, Number(depthM) || 0);
  return d >= 285 ? 3 : d >= 125 ? 2 : 1;
}

function findActiveBell(vt) {
  if (!vt || !Array.isArray(vt.diveBells)) return null;
  if (vt.activeBellId) {
    const b = vt.diveBells.find((x) => x && x.id === vt.activeBellId);
    if (b) return b;
  }
  return vt.diveBells.find((b) => b && !b.completed && ACTIVE_BELL_STATUSES.has(String(b.status || '').toLowerCase())) || null;
}

function isBellActive(bell) {
  if (!bell || bell.completed) return false;
  const status = String(bell.status || '').toLowerCase();
  return ACTIVE_BELL_STATUSES.has(status) || ((bell.progressSec || 0) > 0 && status !== 'idle' && status !== 'completed');
}

/** Sum curse stacks the local pilot is carrying (supports several sim-side shapes). */
export function computeCarriedCurseStacks(matchState, lp) {
  if (!lp) return 0;
  if (Number.isFinite(lp.curseStacks)) return Math.max(0, lp.curseStacks);
  if (Array.isArray(lp.cursedRelics) && lp.cursedRelics.length > 0) {
    return lp.cursedRelics.reduce((s, r) => s + (typeof r === 'object' ? Number(r?.curseStacks ?? 1) || 1 : 1), 0);
  }
  const relics = Array.isArray(matchState?.cursedRelics) ? matchState.cursedRelics : [];
  let stacks = 0;
  for (const r of relics) {
    if (r && !r.banked && (r.carrierId === lp.id || r.ownerId === lp.id)) stacks += Number(r.curseStacks ?? 1) || 1;
  }
  return stacks;
}

/** Derive Stem 6 / Curse Hum parameters from live v3 sim state. */
export function deriveV3AudioState(matchState, lp) {
  const depthM = Math.max(0, Number(lp?.depthM) || 0);
  const vt = matchState?.v3Tier || null;
  const bell = findActiveBell(vt);
  return {
    depthM,
    shelfTier: vt?.shelfIndex || vt?.currentShelf || shelfFromDepth(depthM),
    curseStacks: computeCarriedCurseStacks(matchState, lp),
    diveBellActive: isBellActive(bell),
    descentCount: Number(vt?.descentCount) || 0,
    activeBell: bell,
  };
}

function telegraphIsUnblockable(e) {
  if (e.telegraphUnblockable !== undefined) return Boolean(e.telegraphUnblockable);
  if (e.unblockableTelegraph !== undefined) return Boolean(e.unblockableTelegraph);
  return /crimson|unblock/i.test(String(e.telegraphFlag || e.telegraphType || ''));
}

/** Fallback vote recorder when sim-side Dive-Bell interaction API is not wired. */
export function recordDiveBellVote(matchState, evt) {
  const vt = matchState?.v3Tier;
  if (!vt || !Array.isArray(vt.diveBells) || !evt) return false;
  const bell = vt.diveBells.find((b) => b && b.id === evt.bellId) || findActiveBell(vt);
  if (!bell) return false;
  if (!bell.votes || typeof bell.votes !== 'object') bell.votes = {};
  if (evt.action === 'cancel') delete bell.votes[evt.playerId];
  else bell.votes[evt.playerId] = evt.action;
  const tally = { bellId: bell.id, bankVotes: 0, descendVotes: 0 };
  for (const v of Object.values(bell.votes)) {
    if (v === 'descend') tally.descendVotes++;
    else if (v === 'bank') tally.bankVotes++;
  }
  vt.voteSummary = { ...(vt.voteSummary || {}), ...tally };
  return true;
}

export function createV3Integration({
  audioStudio = null,
  netcode = null,
  getUi = () => null,
  getMatchState = () => null,
  getLocalPlayerId = () => 'p1',
  simApi = { interactDiveBellGate },
} = {}) {
  let api = simApi && typeof simApi === 'object' ? simApi : null;
  const telegraphSeen = new Map(); // enemyId -> { type, cooldown }
  const bellSeen = new Map(); // bellId -> status|action
  let lastInviteLink = '';
  let lastStemKey = '';

  const flash = (txt, ms = 1400) => getUi()?.flashContextualPrompt?.(txt, ms);

  function playUiSound(kind = 'confirm') {
    if (!audioStudio) return;
    if (kind === 'hover') audioStudio.playUiHover?.();
    else if (kind === 'back') audioStudio.playUiBack?.();
    else if (kind === 'tab') audioStudio.playTabSwitch?.();
    else audioStudio.playUiConfirm?.();
  }

  const audioCallbacks = Object.freeze({
    onHover: () => playUiSound('hover'),
    onConfirm: () => playUiSound('confirm'),
    onTab: () => playUiSound('tab'),
    onBack: () => playUiSound('back'),
  });

  function applyVote(evt) {
    const state = getMatchState();
    if (!state || !evt) return false;
    if (api && typeof api.interactDiveBellGate === 'function' && evt.action !== 'cancel') {
      try {
        const res = api.interactDiveBellGate(state, evt.playerId, evt.action);
        return Boolean(res?.ok);
      } catch (_) {
        return false;
      }
    }
    return recordDiveBellVote(state, evt);
  }

  /** Local pilot casts a Bank / Descend vote at the active (or given) Dive-Bell. */
  function castDiveBellVote(bellId = null, action = 'bank') {
    const state = getMatchState();
    const resolvedBell = bellId || state?.v3Tier?.activeBellId || findActiveBell(state?.v3Tier)?.id || '';
    const evt = encodeDiveBellVoteEvent(getLocalPlayerId(), resolvedBell, action);
    let applied = false;
    if (netcode?.roomCode && !netcode.isHost) {
      netcode.sendDiveBellVote?.(resolvedBell, evt.action);
    } else {
      applied = applyVote(evt);
      if (netcode?.isHost && netcode.roomCode) netcode.sendReliableEvent?.('dive_bell_vote', evt);
    }
    if (!applied) audioStudio?.playDiveBellLock?.('vote');
    flash(evt.action === 'descend' ? 'VOTE: DESCEND' : evt.action === 'cancel' ? 'VOTE CLEARED' : 'VOTE: BANK', 1200);
    return evt;
  }

  /**
   * Client-side: mirror the local one-shot `diveBellAction` over the reliable channel so a dropped
   * unreliable input packet can never swallow a squad vote (host applies via interactDiveBellGate).
   */
  function routeLocalControl(ctrl) {
    if (!ctrl?.diveBellAction || !netcode?.roomCode || netcode.isHost) return false;
    const state = getMatchState();
    const bellId = state?.v3Tier?.activeBellId || findActiveBell(state?.v3Tier)?.id || '';
    netcode.sendDiveBellVote?.(bellId, ctrl.diveBellAction);
    return true;
  }

  /** Returns true when the reliable event was a v3 event consumed here. */
  function handleReliableEvent(evtType, payload) {
    if (evtType !== 'dive_bell_vote' || !payload) return false;
    const evt = encodeDiveBellVoteEvent(payload.playerId, payload.bellId, normalizeDiveBellAction(payload.action));
    const isAuthority = !netcode || netcode.isHost || !netcode.roomCode;
    const applied = isAuthority ? applyVote(evt) : false;
    // Authority's sim already emits a `dive_bell_vote` event (audio routed via processSimEvents)
    if (!applied) audioStudio?.playDiveBellLock?.('vote');
    flash(`SQUAD VOTE: ${evt.action.toUpperCase()}`, 1200);
    return true;
  }

  function getQuickRoomLink({ roomCode = '', mode = '', operationId = '', baseUrl = '' } = {}) {
    if (netcode?.roomCode && (!roomCode || roomCode === netcode.roomCode)) {
      return netcode.getQuickRoomLink?.({ baseUrl }) || '';
    }
    return buildTitleQuickRoomLink({ roomCode, mode: mode || netcode?.mode || 'coop_pve', opId: operationId, baseUrl });
  }

  function handleCopyInvite({ roomCode = '', url = '', mode = '', operationId = '' } = {}) {
    lastInviteLink = url || getQuickRoomLink({ roomCode, mode, operationId });
    if (typeof window !== 'undefined') window.__ironreefLastInviteLink = lastInviteLink;
    flash('INVITE LINK COPIED', 1500);
    return lastInviteLink;
  }

  function scanEliteTelegraphs(matchState, lp, dt, handledKinds) {
    if (!lp || !Array.isArray(matchState?.enemies) || handledKinds.has('elite_telegraph')) return;
    for (const e of matchState.enemies) {
      if (!e || !e.id) continue;
      const rec = telegraphSeen.get(e.id) || { type: null, cooldown: 0 };
      rec.cooldown = Math.max(0, rec.cooldown - dt);
      const tg = e.alive ? e.telegraphType || null : null;
      // Emit pre-attack telegraph audio cues for ALL enemy archetypes & bosses (not just elites!)
      if (tg && tg !== rec.type && rec.cooldown <= 0) {
        const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
        if (d <= TELEGRAPH_RANGE_M) {
          audioStudio?.playEliteTelegraph?.(telegraphIsUnblockable(e), e.pos);
          rec.cooldown = TELEGRAPH_COOLDOWN_SEC;
        }
      }
      rec.type = tg;
      telegraphSeen.set(e.id, rec);
    }
    if (telegraphSeen.size > 256) telegraphSeen.clear();
  }

  function scanDiveBells(matchState, handledKinds) {
    const bells = matchState?.v3Tier?.diveBells;
    if (!Array.isArray(bells)) return;
    const simAnnounced = DIVE_BELL_EVENT_KINDS.some((k) => handledKinds.has(k));
    for (const b of bells) {
      if (!b || !b.id) continue;
      const action = b.activeAction ?? b.action ?? null;
      const key = `${b.status || 'idle'}|${action || ''}`;
      const prev = bellSeen.get(b.id);
      if (prev !== undefined && prev !== key && !simAnnounced && isBellActive(b)) {
        audioStudio?.playDiveBellLock?.(String(action || b.status || 'bank').includes('desc') ? 'descend' : 'bank', b.pos);
      }
      bellSeen.set(b.id, key);
    }
  }

  /** Per-frame: feed 6th stem + curse hum, and edge-detect Elite telegraphs / Dive-Bell locks. */
  function update(dt = 0.016, { matchState = null, lp = null, inTitleMode = false, frameEvents = [] } = {}) {
    if (!audioStudio?.setShelfAndCurseIntensity) return null;
    if (inTitleMode || !matchState || !lp) {
      const idleKey = 'idle';
      if (lastStemKey !== idleKey) {
        lastStemKey = idleKey;
        return audioStudio.setShelfAndCurseIntensity({ shelfTier: 1, curseStacks: 0, diveBellActive: false, descentCount: 0, depthM: 20, dt });
      }
      return null;
    }
    const st = deriveV3AudioState(matchState, lp);
    const stemKey = `${Math.round(st.depthM)}|${st.shelfTier}|${st.curseStacks}|${st.diveBellActive ? 1 : 0}|${st.descentCount}`;
    const out = stemKey !== lastStemKey
      ? ((lastStemKey = stemKey), audioStudio.setShelfAndCurseIntensity({
          depthM: st.depthM, shelfTier: st.shelfTier, curseStacks: st.curseStacks,
          diveBellActive: st.diveBellActive, descentCount: st.descentCount, dt,
        }))
      : null;
    const handledKinds = new Set();
    for (const ev of frameEvents || []) if (ev?.kind) handledKinds.add(ev.kind);
    scanEliteTelegraphs(matchState, lp, dt, handledKinds);
    scanDiveBells(matchState, handledKinds);
    return out;
  }

  function reset() {
    telegraphSeen.clear();
    bellSeen.clear();
    lastStemKey = '';
  }

  return {
    audioCallbacks,
    playUiSound,
    castDiveBellVote,
    routeLocalControl,
    handleReliableEvent,
    handleCopyInvite,
    getQuickRoomLink,
    update,
    reset,
    setSimApi: (next) => { api = next && typeof next === 'object' ? next : null; },
    getLastInviteLink: () => lastInviteLink,
  };
}
