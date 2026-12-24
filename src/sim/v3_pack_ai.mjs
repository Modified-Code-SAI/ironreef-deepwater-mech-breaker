// Pure deterministic v3.0 Acoustic Pack-Tactics Coordinator, Depth-Tier Elite Mutators,
// and Upgraded AI Wingman / Rival Backfill Squad Behavior. Zero DOM / Zero Three.js.

import { clamp, hashStringSeed } from './prng.mjs';
import { computePlayerCurseModifiers } from './v3_cursed_relics.mjs';

export const ELITE_MUTATORS = Object.freeze({
  overcharged_capacitor: Object.freeze({
    id: 'overcharged_capacitor', label: 'OVERCHARGED CAPACITOR',
    telegraphType: 'parryable', telegraphColor: 'gold', isParryable: true, isUnblockable: false,
    colorHex: '#FACC15', fireRateMult: 1.32, damageMult: 1.16, parryVulnerabilityMult: 1.45, cooldownSec: 5.5,
  }),
  brine_carapace: Object.freeze({
    id: 'brine_carapace', label: 'BRINE CARAPACE',
    telegraphType: 'unblockable', telegraphColor: 'crimson', isParryable: false, isUnblockable: true,
    colorHex: '#EF4444', damageReduction: 0.25, novaRadiusM: 14.5, novaDamage: 42, cooldownSec: 7.5,
  }),
  sonar_jammer: Object.freeze({
    id: 'sonar_jammer', label: 'SONAR JAMMER',
    telegraphType: 'unblockable', telegraphColor: 'crimson', isParryable: false, isUnblockable: true,
    colorHex: '#F43F5E', jamRadiusM: 38.0, jamDurationSec: 2.2, lockRangePenalty: 0.40, cooldownSec: 8.5,
  }),
});

export const ELITE_MUTATOR_IDS = Object.freeze(Object.keys(ELITE_MUTATORS));

export function assignEliteMutator(enemy, mutatorIdOrSeed = null) {
  if (!enemy) return null;
  let chosenId = null;
  if (typeof mutatorIdOrSeed === 'string' && ELITE_MUTATORS[mutatorIdOrSeed]) {
    chosenId = mutatorIdOrSeed;
  } else if (typeof mutatorIdOrSeed === 'function') {
    chosenId = ELITE_MUTATOR_IDS[Math.floor(mutatorIdOrSeed() * ELITE_MUTATOR_IDS.length) % ELITE_MUTATOR_IDS.length];
  } else {
    const h = hashStringSeed(`${enemy.id || 'elite'}:${enemy.archetype || ''}:${mutatorIdOrSeed ?? 0}`);
    chosenId = ELITE_MUTATOR_IDS[h % ELITE_MUTATOR_IDS.length];
  }
  const spec = ELITE_MUTATORS[chosenId];
  enemy.isElite = true;
  enemy.eliteMutator = spec.id;
  enemy.mutatorTelegraphType = spec.telegraphType;
  enemy.mutatorTelegraphColor = spec.telegraphColor;
  enemy.telegraphUnblockable = spec.isUnblockable;
  enemy.carapaceDR = spec.damageReduction || 0;
  enemy.mutatorCooldown = spec.cooldownSec * 0.6;
  if (spec.damageMult) enemy.damageMult = Math.round(Math.max(enemy.damageMult || 1.35, 1.35 * spec.damageMult) * 100) / 100;
  return spec;
}

function collectAcousticHotspots(state) {
  const hotspots = [];
  const openWorld = Boolean(state?.v8Campaign?.active);
  const maxConvR = openWorld ? 140 : 360;
  const bells = state?.v3Tier?.diveBells || [];
  for (let i = 0; i < bells.length; i++) {
    const b = bells[i];
    if (b && Array.isArray(b.pos) && (b.status === 'banking' || b.status === 'voting')) {
      hotspots.push({ id: b.id, kind: 'dive_bell', pos: [b.pos[0], b.pos[1] + 4.0, b.pos[2]], heat: b.status === 'banking' ? 2.4 : 1.5, radiusM: b.status === 'banking' ? maxConvR : Math.min(240, maxConvR), carrierId: b.ownerId || null });
    }
  }
  const exts = state?.extractions || [];
  for (let i = 0; i < exts.length; i++) {
    const ex = exts[i];
    if (ex && ex.status === 'active' && Array.isArray(ex.pos)) {
      hotspots.push({ id: ex.id, kind: 'extraction', pos: [...ex.pos], heat: 1.9, radiusM: openWorld ? 140 : 320, carrierId: ex.ownerId || null });
    }
  }
  const players = state?.players || [];
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p || !p.alive || !Array.isArray(p.pos)) continue;
    const mods = computePlayerCurseModifiers(p);
    if (mods.isCursed) {
      hotspots.push({ id: `curse_${p.id}`, kind: 'cursed_carrier', pos: [...p.pos], heat: 1.05 + mods.acousticHeatBonus * 2.2, radiusM: Math.min(openWorld ? 140 : 360, Math.round((85 + mods.curseStacks * 38) * mods.eliteAggroMult)), carrierId: p.id });
    }
  }
  const acs = state?.acousticEvents || [];
  for (let i = 0; i < acs.length; i++) {
    const ac = acs[i];
    if (!ac || (ac.ageSec || 0) > 5.5 || !Array.isArray(ac.origin)) continue;
    if (ac.type === 'dive_bell_bank' || ac.type === 'dive_bell_descend' || ac.type === 'salvage_winch' || ac.type === 'cursed_relic_beacon') {
      hotspots.push({ id: ac.id, kind: 'acoustic_wave', pos: [...ac.origin], heat: 1.1 * (ac.strength || 1.0), radiusM: Math.min(openWorld ? 140 : 340, ac.radiusM || 260), carrierId: ac.sourceId || null });
    }
  }
  return hotspots;
}

/**
 * Coordinates all 5 neural enemy archetypes & active Depth-Tier Elite Mutators each fixed tick:
 * manta_drone flanking arcs, shield_tender injured-elite tethering, dredge/siren/leech heat convergence.
 */
export function stepAcousticPackCoordinator(state, dt = 1 / 60) {
  const enemies = Array.isArray(state?.enemies) ? state.enemies : [];
  const players = Array.isArray(state?.players) ? state.players : [];
  const hotspots = collectAcousticHotspots(state);
  const alivePlayers = players.filter((p) => p && p.alive);
  let flankAssignments = 0, tenderAssignments = 0, convergenceOrders = 0, mutatorPulses = 0;

  // 1. Manta-Drone pincer flanking arcs around pursued targets
  const mantasByTarget = new Map();
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || !e.alive) continue;
    e.packOrder = null;
    e.packPriorityTargetId = null;
    if (e.archetype !== 'manta_drone' || alivePlayers.length === 0) continue;
    let bestP = null, bestD = 220;
    for (let j = 0; j < alivePlayers.length; j++) {
      const p = alivePlayers[j];
      const d = Math.hypot(p.pos[0] - e.pos[0], p.pos[1] - e.pos[1], p.pos[2] - e.pos[2]);
      if (d < bestD) { bestD = d; bestP = p; }
    }
    if (bestP) {
      if (!mantasByTarget.has(bestP.id)) mantasByTarget.set(bestP.id, []);
      mantasByTarget.get(bestP.id).push(e);
    }
  }
  for (const [targetId, pack] of mantasByTarget.entries()) {
    for (let k = 0; k < pack.length; k++) {
      const flankSign = k % 2 === 0 ? 1 : -1;
      pack[k].packOrder = {
        type: 'flank_arc', role: 'flank_pincer', targetId, flankSign,
        angleOffsetRad: flankSign * (0.72 + Math.floor(k / 2) * 0.32), orbitRadiusM: 32 + (k % 3) * 4,
      };
      flankAssignments++;
    }
  }

  // 2. Shield-Tender priority tethering onto injured Elites first
  for (let i = 0; i < enemies.length; i++) {
    const tender = enemies[i];
    if (!tender || !tender.alive || tender.archetype !== 'shield_tender' || tender.jammedTimer > 0) continue;
    let bestElite = null, bestScore = -1e9;
    const maxR = (tender.tetherRangeM || 58) + 45;
    for (let j = 0; j < enemies.length; j++) {
      const ally = enemies[j];
      if (!ally || !ally.alive || ally.id === tender.id || ally.archetype === 'shield_tender') continue;
      const d = Math.hypot(ally.pos[0] - tender.pos[0], ally.pos[1] - tender.pos[1], ally.pos[2] - tender.pos[2]);
      if (d > maxR) continue;
      const hpRatio = clamp((ally.hp || 0) / Math.max(1, ally.maxHp || 1), 0, 1);
      const injuredBonus = hpRatio < 0.92 ? (1.0 - hpRatio) * 260 : 0;
      const eliteBonus = ally.isElite ? 220 : (ally.archetype === 'kraken_core' || ally.archetype === 'charybdis_leviathan') ? 190 : 40;
      if (eliteBonus + injuredBonus - d > bestScore) { bestScore = eliteBonus + injuredBonus - d; bestElite = ally; }
    }
    if (bestElite) {
      tender.packPriorityTargetId = bestElite.id;
      tender.packOrder = {
        type: 'tender_priority', role: bestElite.hp < bestElite.maxHp * 0.92 ? 'tether_injured_elite' : 'tether_elite',
        targetId: bestElite.id, targetPos: [...bestElite.pos],
      };
      const dist = Math.hypot(bestElite.pos[0] - tender.pos[0], bestElite.pos[1] - tender.pos[1], bestElite.pos[2] - tender.pos[2]);
      if (dist <= (tender.tetherRangeM || 58)) {
        tender.tetherTargetId = bestElite.id;
        bestElite.shieldTenderBuffDR = Math.max(bestElite.shieldTenderBuffDR || 0, tender.tetherDR || 0.40);
        bestElite.shieldTenderId = tender.id;
      }
      tenderAssignments++;
    }
  }

  // 3. Acoustic heat ambush convergence for Dredge-Walker, Siren Angler & Leech-Swarmer
  if (hotspots.length > 0) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || e.staggerTimer > 0) continue;
      if (e.archetype !== 'dredge_walker' && e.archetype !== 'siren_angler' && e.archetype !== 'leech_swarmer') continue;
      let bestHot = null, bestScore = -1e9;
      for (let h = 0; h < hotspots.length; h++) {
        const hs = hotspots[h];
        const d = Math.hypot(hs.pos[0] - e.pos[0], hs.pos[1] - e.pos[1], hs.pos[2] - e.pos[2]);
        if (d > hs.radiusM * (e.isElite ? 1.35 : 1.0)) continue;
        const score = hs.heat * 140 + (e.archetype === 'leech_swarmer' && hs.kind === 'cursed_carrier' ? 95 : 0) - d * 0.45;
        if (score > bestScore) { bestScore = score; bestHot = hs; }
      }
      if (bestHot) {
        const dx = bestHot.pos[0] - e.pos[0], dz = bestHot.pos[2] - e.pos[2], dH = Math.hypot(dx, dz) || 1;
        const role = e.archetype === 'siren_angler' ? 'perch_ambush' : e.archetype === 'leech_swarmer' ? 'curse_swarm' : 'anvil_advance';
        const targetPos = role === 'perch_ambush'
          ? [bestHot.pos[0] - (dx / dH) * 44, bestHot.pos[1] + 9, bestHot.pos[2] - (dz / dH) * 44]
          : [...bestHot.pos];
        e.packOrder = { type: 'converge_heat', role, hotspotId: bestHot.id, sourceKind: bestHot.kind, carrierId: bestHot.carrierId, targetPos, heatScore: Math.round(bestScore) };
        convergenceOrders++;
      }
    }
  }

  // 4. Step Depth-Tier Elite Mutators (Overcharged Capacitor, Brine Carapace, Sonar Jammer)
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || !e.alive) continue;
    e.packRole = e.packOrder?.role || null;
    if (!e.isElite || !e.eliteMutator) continue;
    const spec = ELITE_MUTATORS[e.eliteMutator];
    if (!spec) continue;
    e.mutatorTelegraphType = spec.telegraphType;
    e.mutatorTelegraphColor = spec.telegraphColor;
    e.telegraphUnblockable = spec.isUnblockable;
    e.carapaceDR = spec.id === 'brine_carapace' && !(e.staggerTimer > 0 || e.shieldBrokenTimer > 0) ? spec.damageReduction : 0;
    if (e.staggerTimer > 0 || e.jammedTimer > 0) continue;

    if (spec.id === 'overcharged_capacitor') {
      if (e.fireCooldown > 0) e.fireCooldown = Math.max(0, e.fireCooldown - dt * (spec.fireRateMult - 1.0));
      if (e.telegraphTimer > 0 || e.ramTelegraphTimer > 0) e.telegraphType = 'parryable';
      continue;
    }
    e.mutatorCooldown = Math.max(0, (e.mutatorCooldown ?? spec.cooldownSec) - dt);
    if (e.mutatorCooldown > 0 || alivePlayers.length === 0) continue;

    let hitAny = false;
    const radiusM = spec.id === 'brine_carapace' ? spec.novaRadiusM : spec.jamRadiusM;
    if (e.useMutatorWindup) {
      if ((e.mutatorWindupTimer || 0) > 0) {
        if ((e.mutatorWindupTimer = Math.max(0, e.mutatorWindupTimer - dt)) > 0) { e.telegraphType = 'unblockable'; continue; }
      } else if (alivePlayers.some((p) => Math.hypot(p.pos[0] - e.pos[0], p.pos[1] - e.pos[1], p.pos[2] - e.pos[2]) <= radiusM)) {
        e.mutatorWindupTimer = 0.80; e.telegraphType = 'unblockable'; continue;
      } else continue;
    }
    for (let j = 0; j < alivePlayers.length; j++) {
      const p = alivePlayers[j];
      if (Math.hypot(p.pos[0] - e.pos[0], p.pos[1] - e.pos[1], p.pos[2] - e.pos[2]) <= radiusM) {
        if (spec.id === 'brine_carapace') {
          const dmg = Math.max(1, Math.round(spec.novaDamage * (p.overdriveShieldHp > 0 ? 0.5 : 1.0)));
          p.hp = Math.max(1, p.hp - dmg); p.hitFlashTimer = Math.max(p.hitFlashTimer || 0, 0.16);
          if (state.stats && p.slotIndex === 0) state.stats.damageTaken = (state.stats.damageTaken || 0) + dmg;
        } else p.sonarJammedTimer = Math.max(p.sonarJammedTimer || 0, spec.jamDurationSec);
        hitAny = true;
      }
    }
    if (hitAny) {
      e.mutatorCooldown = spec.cooldownSec;
      e.telegraphType = 'unblockable';
      mutatorPulses++;
      state.recentEvents?.push({
        kind: 'elite_mutator_pulse', type: 'elite_mutator_pulse', audio: true,
        enemyId: e.id, mutatorId: spec.id, telegraphType: 'unblockable', telegraphColor: 'crimson', pos: [...e.pos], radiusM,
      });
    }
  }

  const summary = { hotspotsCount: hotspots.length, flankAssignments, tenderAssignments, convergenceOrders, mutatorPulses };
  if (state) state.v3Pack = { ...summary, lastTick: state.tick || 0 };
  return summary;
}

/**
 * Upgraded AI wingman & rival backfill behavior:
 * escorts Cursed Relic carriers, honors Quick-Pings, and votes/rallies at Dive-Bell gates.
 */
export function stepV3BotSquadBehavior(bot, state, _dt = 1 / 60) {
  const out = { role: 'combat_patrol', priorityTargetPos: null, escortCarrierId: null, diveBellId: null, diveBellAction: null, pingType: null };
  if (!bot || !bot.alive || !state) return out;

  const players = Array.isArray(state.players) ? state.players : [];
  const humanLeader = !bot.isHuman ? players.find((p) => p && p.isHuman && p.alive && p.team === bot.team) || null : null;

  const pings = Array.isArray(state.activePings) ? state.activePings : [];
  let activePing = null;
  for (let i = pings.length - 1; i >= 0; i--) {
    const pg = pings[i];
    if (pg && pg.team === bot.team && (pg.age || 0) < (pg.maxAge || 14)) { activePing = pg; break; }
  }
  const bells = state?.v3Tier?.diveBells || [];
  if (activePing && Array.isArray(activePing.pos)) {
    out.pingType = activePing.type;
    if (activePing.type === 'extract') {
      let nearBell = null, bestBD = 160;
      for (let i = 0; i < bells.length; i++) {
        const b = bells[i];
        const d = Math.hypot(b.pos[0] - activePing.pos[0], b.pos[1] - activePing.pos[1], b.pos[2] - activePing.pos[2]);
        if (d < bestBD) { bestBD = d; nearBell = b; }
      }
      if (nearBell) {
        out.role = 'ping_extract';
        out.diveBellId = nearBell.id;
        out.priorityTargetPos = [nearBell.pos[0], nearBell.pos[1] + 5, nearBell.pos[2]];
        if ((!humanLeader || nearBell.status === 'voting') && Math.hypot(nearBell.pos[0] - bot.pos[0], nearBell.pos[1] - bot.pos[1], nearBell.pos[2] - bot.pos[2]) <= (nearBell.radiusM || 24)) out.diveBellAction = 'bank';
        bot.v3BotRole = out.role;
        return out;
      }
    }
    out.role = `ping_${activePing.type}`;
    out.priorityTargetPos = [...activePing.pos];
    bot.v3BotRole = out.role;
    return out;
  }

  for (let i = 0; i < bells.length; i++) {
    const b = bells[i];
    if (!b || (b.status !== 'voting' && b.status !== 'banking')) continue;
    if (b.ownerTeam && b.ownerTeam !== bot.team) continue;
    const d = Math.hypot(b.pos[0] - bot.pos[0], b.pos[1] - bot.pos[1], b.pos[2] - bot.pos[2]);
    if (d <= 190) {
      out.role = b.status === 'voting' ? 'dive_bell_vote' : 'dive_bell_rally';
      out.diveBellId = b.id;
      out.priorityTargetPos = [b.pos[0], b.pos[1] + 5, b.pos[2]];
      if (b.status === 'voting' && d <= (b.radiusM || 24) && !b.votes?.[bot.id]) {
        const votes = Object.values(b.votes || {});
        out.diveBellAction = votes.filter((v) => v === 'bank').length >= votes.filter((v) => v === 'descend').length ? 'bank' : 'descend';
      }
      bot.v3BotRole = out.role;
      return out;
    }
  }

  let carrier = null, bestCurse = 0;
  for (let i = 0; i < players.length; i++) {
    const ally = players[i];
    if (!ally || !ally.alive || ally.id === bot.id || ally.team !== bot.team) continue;
    const stacks = ally.curseStacks || (Array.isArray(ally.cursedRelics) ? ally.cursedRelics.length : 0);
    if (stacks > bestCurse) { bestCurse = stacks; carrier = ally; }
  }
  if (carrier) {
    const dc = Math.hypot(carrier.pos[0] - bot.pos[0], carrier.pos[1] - bot.pos[1], carrier.pos[2] - bot.pos[2]);
    out.role = 'escort_carrier';
    out.escortCarrierId = carrier.id;
    if (dc > 20) {
      const ang = (bot.slotIndex || 1) * 1.4;
      out.priorityTargetPos = [carrier.pos[0] + Math.cos(ang) * 18, carrier.pos[1] + 2, carrier.pos[2] + Math.sin(ang) * 18];
    }
    bot.v3BotRole = out.role;
    return out;
  }

  // Strict v4.0 Leashed Escort formation (18-45m around human leader; never wanders to steal objectives)
  if (humanLeader) {
    const ang = (bot.slotIndex || 1) * 1.75 + 0.6;
    out.role = 'escort_leash';
    out.escortLeaderId = humanLeader.id;
    out.priorityTargetPos = [humanLeader.pos[0] + Math.cos(ang) * 22, humanLeader.pos[1] + 2.5, humanLeader.pos[2] + Math.sin(ang) * 22];
    bot.v3BotRole = out.role;
    return out;
  }

  bot.v3BotRole = out.role;
  return out;
}
