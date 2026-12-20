// Pure deterministic Snapshot Codec extracted from sim_step.mjs (v5.0 Modular Standard).
// Zero DOM / Zero Three.js dependencies. Preserves full backwards-compatibility with v1-v4 fields
// while adding v5Events (ocean events, destructible coral pillars, reactor cores) & synergy tags.

import { EXTRACTION_WINCH_SEC, SQUAD_REINFORCEMENTS_DEFAULT } from './constants.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { FIELD_AUGMENTS } from './v2_augments.mjs';
import { DefensiveParryBuffer } from './v2_parry_combos.mjs';
import { computePlayerCurseModifiers } from './v3_cursed_relics.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';
import { applyV5EventsSnapshot, serializeV5EventsSnapshot } from './v5_dynamic_events.mjs';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round3Vec = (v) =>
  Array.isArray(v)
    ? [Math.round((v[0] || 0) * 1000) / 1000, Math.round((v[1] || 0) * 1000) / 1000, Math.round((v[2] || 0) * 1000) / 1000]
    : [0, 0, 0];

export function encodeWorldSnapshotCore(state) {
  return {
    t: state.tick,
    s: Number(state.timeSec.toFixed(3)),
    m: state.mode,
    wm: state.wingmanMode || 'solo',
    op: state.operationId || null,
    tt: state.threatTier || 1,
    es: state.escalation?.stage || 1,
    sd: state.seed,
    sc: [state.teamScores.alpha, state.teamScores.bravo],
    rf: [state.reinforcements?.alpha ?? SQUAD_REINFORCEMENTS_DEFAULT, state.reinforcements?.bravo ?? SQUAD_REINFORCEMENTS_DEFAULT],
    st: state.matchStatus,
    w: state.winnerTeam,
    sm: round2(state.slowMoTimer || 0),
    ct: state.contract
      ? { id: state.contract.id, pr: state.contract.progress, g: state.contract.goalCount, c: state.contract.completed ? 1 : 0 }
      : null,
    pl: state.players.map((p) => ({
      id: p.id, nm: p.name, fr: p.frameId, tm: p.team, hu: p.isHuman ? 1 : 0, al: p.alive ? 1 : 0,
      p: round3Vec(p.pos), v: round3Vec(p.vel),
      r: [Math.round(p.yaw * 1000) / 1000, Math.round(p.pitch * 1000) / 1000, Math.round(p.roll * 1000) / 1000],
      hp: Math.round(p.hp), rs: Math.round(p.resonance), sg: round2(p.staggerTimer), cp: Math.round(p.capacitor),
      cg: Math.round(p.carriedSalvage || 0), rb: round2(p.rebootProgress || 0),
      fl: p.floodlightOn ? 1 : 0, ml: p.magLocked ? 1 : 0,
      od: [Math.round(p.overdriveCharge || 0), round2(p.overdriveTimer || 0)],
      au: Array.isArray(p.augments) ? [...p.augments] : [],
      sy: Array.isArray(p.activeSynergies) && p.activeSynergies.length > 0 ? [...p.activeSynergies] : [],
      ad: Array.isArray(p.pendingAugmentDraft) ? p.pendingAugmentDraft.map((a) => a.id) : null,
      pb: p.parryBuffer ? p.parryBuffer.serialize() : null,
      cs: p.curseStacks || 0,
      cr: Array.isArray(p.cursedRelics) && p.cursedRelics.length > 0 ? p.cursedRelics.map((r) => r.tierId) : [],
      an: p.animState, pf: round2(p.primaryFireAnimTimer || 0), hf: round2(p.harpoonAnimTimer || 0),
      seq: p.lastInputSeq || 0,
    })),
    en: state.enemies.map((e) => {
      const item = {
        id: e.id, ar: e.archetype, al: e.alive ? 1 : 0, el: e.isElite ? 1 : 0,
        p: round3Vec(e.pos), r: [Math.round(e.yaw * 1000) / 1000, Math.round(e.pitch * 1000) / 1000],
        hp: Math.round(e.hp), rs: Math.round(e.resonance), sg: round2(e.staggerTimer), an: e.animState,
      };
      if (e.telegraphType) item.tg = e.telegraphType;
      if (e.eliteMutator) item.em = e.eliteMutator;
      if (e.tetherTargetId) item.td = e.tetherTargetId;
      if (e.latchedTargetId) item.lt = e.latchedTargetId;
      if (e.archetype === 'charybdis_leviathan') {
        item.ph = e.phase || 1;
        item.vx = round2(e.vortexTimer || 0);
        item.wn = (e.weakNodes || []).map((n) => (n.alive ? Math.round(n.hp) : 0));
      } else if (e.archetype === 'kraken_core') {
        item.ph = e.phase || 1;
        item.ce = e.coreExposed ? 1 : 0;
        item.la = round2(e.laserAngle || 0);
        item.lz = round2(e.laserActiveTimer || 0);
        item.py = (e.coolingPylons || []).map((n) => (n.alive ? Math.round(n.hp) : 0));
      }
      return item;
    }),
    vl: state.salvageVaults.map((v) => ({ id: v.id, p: round3Vec(v.pos), sv: v.salvageValue, wp: round2(v.winchProgress), cl: v.claimed ? 1 : 0 })),
    ex: (state.extractions || []).map((x) => ({ id: x.id, p: round3Vec(x.pos), st: x.status, tm: x.ownerTeam, pr: round2(x.progressSec || 0), du: x.durationSec || EXTRACTION_WINCH_SEC })),
    mn: (state.seaMines || []).map((m) => ({ id: m.id, p: round3Vec(m.pos), al: m.alive ? 1 : 0, tr: m.triggered ? 1 : 0, at: round2(m.armedTimer || 0) })),
    dr: (state.salvageDrops || []).filter((d) => d.alive).map((d) => ({ id: d.id, p: round3Vec(d.pos), v: d.value })),
    rl: (state.depthRelics || []).map((r) => ({ id: r.id, t: r.tierId, p: round3Vec(r.pos), c: r.collected ? 1 : 0 })),
    sb: (state.sosBeacons || []).map((s) => ({ id: s.id, cx: s.codexId, p: round3Vec(s.pos), sp: round2(s.scanProgress || 0), sc: s.scanned ? 1 : 0 })),
    pg: (state.activePings || []).map((g) => ({ id: g.id, ty: g.type, tm: g.team, ow: g.ownerId, p: round3Vec(g.pos), ag: round2(g.age || 0) })),
    dl: Array.isArray(state.discoveredLandmarks) ? [...state.discoveredLandmarks] : [],
    v3t: state.v3Tier
      ? {
          sh: state.v3Tier.currentShelf, si: state.v3Tier.shelfIndex || 1, sn: state.v3Tier.shelfName,
          ab: state.v3Tier.activeBellId || null, bm: state.v3Tier.bankBonusMult || 1.25,
          rm: state.v3Tier.relicBonusMult || 1.0, dc: state.v3Tier.descentCount || 0,
          vs: state.v3Tier.voteSummary ? { ...state.v3Tier.voteSummary, voters: { ...(state.v3Tier.voteSummary.voters || {}) } } : null,
          bl: (state.v3Tier.diveBells || []).map((b) => ({
            id: b.id, p: round3Vec(b.pos), st: b.status, ac: b.action, tm: b.ownerTeam,
            pr: round2(b.progressSec || 0), cd: round2(b.cooldownSec || 0), vt: b.votes ? { ...b.votes } : {},
          })),
        }
      : null,
    v4c: state.v4Campaign
      ? {
          op: state.v4Campaign.opId || null, ci: state.v4Campaign.chapterId, si: state.v4Campaign.stageIndex || 0,
          sp: round2(state.v4Campaign.stageProgress || 0), ex: state.v4Campaign.extractionUnlocked ? 1 : 0,
          ec: state.v4Campaign.extractionCompletedByPlayer ? 1 : 0,
          ds: Array.isArray(state.v4Campaign.discoveredStoryIds) ? [...state.v4Campaign.discoveredStoryIds] : [],
          hr: state.v4Campaign.hadalRelicSecured ? 1 : 0, ki: state.v4Campaign.kelpArchInvestigated ? 1 : 0,
          os: state.v4Campaign.op1InterceptorSlain ? 1 : 0,
        }
      : null,
    v5e: serializeV5EventsSnapshot(state.v5Events),
  };
}

export function applyWorldSnapshotCore(state, snap, localPlayerId = null, createPlayerMechFn = null) {
  if (!snap || typeof snap !== 'object') return state;
  state.teamScores.alpha = snap.sc?.[0] ?? state.teamScores.alpha;
  state.teamScores.bravo = snap.sc?.[1] ?? state.teamScores.bravo;
  if (Array.isArray(snap.rf) && state.reinforcements) {
    state.reinforcements.alpha = snap.rf[0] ?? state.reinforcements.alpha;
    state.reinforcements.bravo = snap.rf[1] ?? state.reinforcements.bravo;
  }
  state.matchStatus = snap.st || state.matchStatus;
  state.winnerTeam = snap.w ?? state.winnerTeam;
  if (typeof snap.sm === 'number') state.slowMoTimer = snap.sm;
  if (snap.op !== undefined) state.operationId = snap.op;
  if (typeof snap.wm === 'string') state.wingmanMode = snap.wm;
  if (typeof snap.tt === 'number') state.threatTier = snap.tt;
  if (typeof snap.es === 'number' && state.escalation) state.escalation.stage = snap.es;
  if (snap.ct && state.contract) {
    state.contract.id = snap.ct.id || state.contract.id;
    state.contract.progress = snap.ct.pr ?? state.contract.progress;
    state.contract.goalCount = snap.ct.g ?? state.contract.goalCount;
    state.contract.completed = !!snap.ct.c;
  }
  if (Array.isArray(snap.pl)) {
    for (let i = 0; i < snap.pl.length; i++) {
      const sp = snap.pl[i];
      let p = state.players.find((x) => x.id === sp.id);
      if (!p && typeof createPlayerMechFn === 'function') {
        p = createPlayerMechFn({ id: sp.id, name: sp.nm, frameId: sp.fr, team: sp.tm, isHuman: !!sp.hu, spawnPos: sp.p, yaw: sp.r[0] });
        state.players.push(p);
      }
      if (!p) continue;
      p.isHuman = !!sp.hu;
      p.alive = !!sp.al;
      p.hp = sp.hp;
      p.resonance = sp.rs;
      p.staggerTimer = sp.sg;
      p.capacitor = sp.cp;
      if (typeof sp.cg === 'number') p.carriedSalvage = sp.cg;
      if (typeof sp.rb === 'number') p.rebootProgress = sp.rb;
      p.floodlightOn = !!sp.fl;
      if (typeof sp.ml === 'number') p.magLocked = !!sp.ml;
      if (Array.isArray(sp.od)) { p.overdriveCharge = sp.od[0] || 0; p.overdriveTimer = sp.od[1] || 0; }
      if (Array.isArray(sp.au)) p.augments = [...sp.au];
      if (Array.isArray(sp.sy)) p.activeSynergies = [...sp.sy];
      if (Array.isArray(sp.ad)) {
        p.pendingAugmentDraft = sp.ad.map((aid) => FIELD_AUGMENTS[aid]).filter(Boolean).map((a) => ({ id: a.id, name: a.name, rarity: a.rarity, summary: a.summary }));
      } else if (sp.ad === null) {
        p.pendingAugmentDraft = null;
      }
      if (Array.isArray(sp.pb)) {
        if (!p.parryBuffer) p.parryBuffer = new DefensiveParryBuffer();
        p.parryBuffer.restore(sp.pb);
      }
      if (Array.isArray(sp.cr)) p.cursedRelics = sp.cr.map((tid, idx) => ({ id: `sync_cr_${idx}`, tierId: tid }));
      if (typeof sp.cs === 'number') {
        p.curseStacks = sp.cs;
        const cMods = computePlayerCurseModifiers(p);
        p.curseHeatMult = cMods.acousticHeatMult;
        p.curseAggroMult = cMods.eliteAggroMult;
      }
      p.animState = sp.an;
      if (typeof sp.pf === 'number') p.primaryFireAnimTimer = sp.pf;
      if (typeof sp.hf === 'number') p.harpoonAnimTimer = sp.hf;
      if (sp.id === localPlayerId) {
        const err = Math.hypot(sp.p[0] - p.pos[0], sp.p[1] - p.pos[1], sp.p[2] - p.pos[2]);
        if (err > 14.0) { p.pos[0] = sp.p[0]; p.pos[1] = sp.p[1]; p.pos[2] = sp.p[2]; }
        else if (err > 0.35) {
          p.pos[0] += (sp.p[0] - p.pos[0]) * 0.22;
          p.pos[1] += (sp.p[1] - p.pos[1]) * 0.22;
          p.pos[2] += (sp.p[2] - p.pos[2]) * 0.22;
        }
      } else {
        p.pos[0] = sp.p[0]; p.pos[1] = sp.p[1]; p.pos[2] = sp.p[2];
        p.vel[0] = sp.v[0]; p.vel[1] = sp.v[1]; p.vel[2] = sp.v[2];
        p.yaw = sp.r[0]; p.pitch = sp.r[1]; p.roll = sp.r[2];
      }
    }
  }
  if (Array.isArray(snap.en)) {
    for (let i = 0; i < snap.en.length; i++) {
      const se = snap.en[i];
      let e = state.enemies.find((x) => x.id === se.id);
      if (!e && se.ar && Array.isArray(se.p)) {
        e = createEnemyEntity(se.id, se.ar, se.p, () => 0.5, { isElite: !!se.el });
        state.enemies.push(e);
      }
      if (!e) continue;
      e.alive = !!se.al;
      e.pos[0] = se.p[0]; e.pos[1] = se.p[1]; e.pos[2] = se.p[2];
      e.yaw = se.r[0]; e.pitch = se.r[1];
      e.hp = se.hp; e.resonance = se.rs; e.staggerTimer = se.sg; e.animState = se.an;
      e.telegraphType = se.tg || null;
      if (se.em && e.eliteMutator !== se.em) assignEliteMutator(e, se.em);
      if (se.td !== undefined) e.tetherTargetId = se.td;
      if (se.lt !== undefined) e.latchedTargetId = se.lt;
      if (typeof se.ph === 'number') e.phase = se.ph;
      if (typeof se.vx === 'number') e.vortexTimer = se.vx;
      if (typeof se.ce === 'number') e.coreExposed = !!se.ce;
      if (typeof se.la === 'number') e.laserAngle = se.la;
      if (typeof se.lz === 'number') e.laserActiveTimer = se.lz;
      if (Array.isArray(se.wn) && Array.isArray(e.weakNodes)) {
        for (let n = 0; n < Math.min(se.wn.length, e.weakNodes.length); n++) { e.weakNodes[n].hp = se.wn[n]; e.weakNodes[n].alive = se.wn[n] > 0; }
      }
      if (Array.isArray(se.py) && Array.isArray(e.coolingPylons)) {
        for (let n = 0; n < Math.min(se.py.length, e.coolingPylons.length); n++) { e.coolingPylons[n].hp = se.py[n]; e.coolingPylons[n].alive = se.py[n] > 0; }
      }
    }
  }
  if (Array.isArray(snap.vl)) {
    for (let i = 0; i < snap.vl.length; i++) {
      const sv = snap.vl[i];
      let v = state.salvageVaults.find((x) => x.id === sv.id);
      if (!v && Array.isArray(sv.p)) {
        v = { id: sv.id, pos: [...sv.p], biomeId: 'coral_shelf', salvageValue: sv.sv || 320, winchProgress: 0, winchOwnerTeam: null, claimed: false, ambush50Spawned: false };
        state.salvageVaults.push(v);
      }
      if (v) { v.winchProgress = sv.wp; v.claimed = !!sv.cl; }
    }
  }
  if (Array.isArray(snap.ex)) {
    if (!Array.isArray(state.extractions)) state.extractions = [];
    for (let i = 0; i < snap.ex.length; i++) {
      const sx = snap.ex[i];
      let ex = state.extractions.find((x) => x.id === sx.id);
      if (!ex && Array.isArray(sx.p)) {
        ex = { id: sx.id, pos: [...sx.p], radiusM: 22.0, status: sx.st || 'idle', ownerTeam: sx.tm || null, ownerId: null, progressSec: sx.pr || 0, durationSec: sx.du || EXTRACTION_WINCH_SEC, cooldownSec: 0 };
        state.extractions.push(ex);
      } else if (ex) { ex.status = sx.st; ex.ownerTeam = sx.tm; ex.progressSec = sx.pr; }
    }
  }
  if (Array.isArray(snap.mn)) {
    if (!Array.isArray(state.seaMines)) state.seaMines = [];
    for (let i = 0; i < snap.mn.length; i++) {
      const sm = snap.mn[i];
      let mn = state.seaMines.find((x) => x.id === sm.id);
      if (!mn && Array.isArray(sm.p)) {
        mn = { id: sm.id, pos: [...sm.p], radiusM: 2.0, triggerRadiusM: 10.5, blastRadiusM: 18.0, damage: 165, resonance: 55, armedTimer: sm.at || 0, triggered: !!sm.tr, alive: !!sm.al };
        state.seaMines.push(mn);
      } else if (mn) { mn.pos[0] = sm.p[0]; mn.pos[1] = sm.p[1]; mn.pos[2] = sm.p[2]; mn.alive = !!sm.al; mn.triggered = !!sm.tr; mn.armedTimer = sm.at || 0; }
    }
  }
  if (Array.isArray(snap.dr)) state.salvageDrops = snap.dr.map((d) => ({ id: d.id, pos: [...d.p], value: d.v, age: 0, maxAge: 90, alive: true }));
  if (Array.isArray(snap.rl)) {
    if (!Array.isArray(state.depthRelics)) state.depthRelics = [];
    for (let i = 0; i < snap.rl.length; i++) {
      const sr = snap.rl[i];
      let rl = state.depthRelics.find((x) => x.id === sr.id);
      if (!rl && Array.isArray(sr.p)) { rl = { id: sr.id, tierId: sr.t || 'shallow_core', pos: [...sr.p], collected: !!sr.c }; state.depthRelics.push(rl); }
      else if (rl) rl.collected = !!sr.c;
    }
  }
  if (Array.isArray(snap.sb)) {
    if (!Array.isArray(state.sosBeacons)) state.sosBeacons = [];
    for (let i = 0; i < snap.sb.length; i++) {
      const ss = snap.sb[i];
      let sb = state.sosBeacons.find((x) => x.id === ss.id);
      if (!sb && Array.isArray(ss.p)) { sb = { id: ss.id, codexId: ss.cx, pos: [...ss.p], scanProgress: ss.sp || 0, scanned: !!ss.sc }; state.sosBeacons.push(sb); }
      else if (sb) { sb.scanProgress = ss.sp || 0; sb.scanned = !!ss.sc; }
    }
  }
  if (Array.isArray(snap.pg)) {
    state.activePings = snap.pg.map((g) => ({ id: g.id, type: g.ty, team: g.tm, ownerId: g.ow, pos: [...g.p], age: g.ag || 0, maxAge: 14.0 }));
  }
  if (Array.isArray(snap.dl)) state.discoveredLandmarks = [...snap.dl];
  if (snap.v3t && state.v3Tier) {
    state.v3Tier.currentShelf = snap.v3t.sh || state.v3Tier.currentShelf;
    state.v3Tier.shelfIndex = snap.v3t.si ?? state.v3Tier.shelfIndex;
    state.v3Tier.shelfName = snap.v3t.sn || state.v3Tier.shelfName;
    state.v3Tier.activeBellId = snap.v3t.ab ?? null;
    state.v3Tier.bankBonusMult = snap.v3t.bm ?? state.v3Tier.bankBonusMult;
    state.v3Tier.relicBonusMult = snap.v3t.rm ?? state.v3Tier.relicBonusMult;
    state.v3Tier.descentCount = snap.v3t.dc ?? state.v3Tier.descentCount;
    if (snap.v3t.vs) state.v3Tier.voteSummary = { ...snap.v3t.vs, voters: { ...(snap.v3t.vs.voters || {}) } };
    if (Array.isArray(snap.v3t.bl)) {
      for (let i = 0; i < snap.v3t.bl.length; i++) {
        const sb = snap.v3t.bl[i];
        const bell = state.v3Tier.diveBells.find((x) => x.id === sb.id);
        if (bell) {
          if (Array.isArray(sb.p)) bell.pos = [...sb.p];
          bell.status = sb.st || bell.status; bell.action = sb.ac ?? bell.action; bell.ownerTeam = sb.tm ?? null;
          bell.progressSec = sb.pr ?? 0; bell.cooldownSec = sb.cd ?? 0; bell.votes = sb.vt ? { ...sb.vt } : {};
        }
      }
    }
  }
  if (snap.v4c && state.v4Campaign) {
    if (snap.v4c.op !== undefined) state.v4Campaign.opId = snap.v4c.op;
    if (snap.v4c.ci) state.v4Campaign.chapterId = snap.v4c.ci;
    if (typeof snap.v4c.si === 'number') state.v4Campaign.stageIndex = snap.v4c.si;
    if (typeof snap.v4c.sp === 'number') state.v4Campaign.stageProgress = snap.v4c.sp;
    if (typeof snap.v4c.ex === 'number') state.v4Campaign.extractionUnlocked = !!snap.v4c.ex;
    if (typeof snap.v4c.ec === 'number') state.v4Campaign.extractionCompletedByPlayer = !!snap.v4c.ec;
    if (Array.isArray(snap.v4c.ds)) state.v4Campaign.discoveredStoryIds = [...snap.v4c.ds];
    if (typeof snap.v4c.hr === 'number') state.v4Campaign.hadalRelicSecured = !!snap.v4c.hr;
    if (typeof snap.v4c.ki === 'number') state.v4Campaign.kelpArchInvestigated = !!snap.v4c.ki;
    if (typeof snap.v4c.os === 'number') state.v4Campaign.op1InterceptorSlain = !!snap.v4c.os;
  }
  if (snap.v5e && state.v5Events) applyV5EventsSnapshot(state.v5Events, snap.v5e);
  return state;
}
