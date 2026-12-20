// Pure deterministic v5.0 90-second Playable Dive-Bell Drop Prologue state machine.
// Teaches 3D swimming, Active Sonar, Hull Resonance + Breach Rip, Counter-Pulse Parry,
// and Dive-Bell extraction via live diegetic objectives. Instant [Tab] skip supported.
// Zero DOM / Zero Three.js dependencies.

export const PROLOGUE_REWARD_CR = 250;
export const PROLOGUE_TARGET_SEC = 90;

export const PROLOGUE_STAGES = Object.freeze([
  Object.freeze({
    id: '01_drop_and_swim',
    i18nKey: 'prologue.s1',
    title: 'DIVE-BELL DROP',
    prompt: 'MOVE [WASD] · PITCH MOUSE · BOOST [SHIFT]',
    targetSec: 18,
    goalDistanceM: 22,
  }),
  Object.freeze({
    id: '02_sonar_ping',
    i18nKey: 'prologue.s2',
    title: 'ACOUSTIC SCAN',
    prompt: 'PING ACTIVE SONAR [Q]',
    targetSec: 14,
  }),
  Object.freeze({
    id: '03_stagger_and_breach',
    i18nKey: 'prologue.s3',
    title: 'STAGGER & BREACH RIP',
    prompt: 'FIRE [LMB] TO STAGGER · [RMB] BREACH RIP',
    targetSec: 24,
  }),
  Object.freeze({
    id: '04_counter_pulse_parry',
    i18nKey: 'prologue.s4',
    title: 'COUNTER-PULSE PARRY',
    prompt: 'DEFLECT GOLD TELEGRAPH [X]',
    targetSec: 18,
  }),
  Object.freeze({
    id: '05_dive_bell_extract',
    i18nKey: 'prologue.s5',
    title: 'DIVE-BELL EXTRACTION',
    prompt: 'DOCK AT DIVE-BELL [F]',
    targetSec: 16,
  }),
]);

export function createPrologueState(spawnPos = [14, -16, 0]) {
  return {
    active: true,
    completed: false,
    skipped: false,
    stageIndex: 0,
    totalStages: PROLOGUE_STAGES.length,
    elapsedSec: 0,
    stageElapsedSec: 0,
    spawnPos: [...spawnPos],
    distanceSwumM: 0,
    sonarPinged: false,
    breachCompleted: false,
    parryCompleted: false,
    bellExtracted: false,
    rewardClaimed: false,
    rewardCr: 0,
  };
}

export function getActivePrologueStage(prologue) {
  if (!prologue || !prologue.active || prologue.completed) return null;
  return PROLOGUE_STAGES[Math.min(prologue.stageIndex, PROLOGUE_STAGES.length - 1)] || null;
}

export function skipPrologue(prologue) {
  if (!prologue || prologue.completed) return prologue;
  prologue.active = false;
  prologue.skipped = true;
  prologue.completed = true;
  if (!prologue.rewardClaimed) {
    prologue.rewardClaimed = true;
    prologue.rewardCr = PROLOGUE_REWARD_CR;
  }
  return prologue;
}

export function stepPrologueState(prologue, dt = 1 / 60, signals = {}) {
  if (!prologue || !prologue.active || prologue.completed) {
    return { advanced: false, completedNow: false, stage: null };
  }
  prologue.elapsedSec += dt;
  prologue.stageElapsedSec += dt;

  if (signals.playerPos) {
    const dx = signals.playerPos[0] - prologue.spawnPos[0];
    const dy = signals.playerPos[1] - prologue.spawnPos[1];
    const dz = signals.playerPos[2] - prologue.spawnPos[2];
    const d = Math.hypot(dx, dy, dz);
    if (d > prologue.distanceSwumM) prologue.distanceSwumM = d;
  }
  if (signals.sonarPinged) prologue.sonarPinged = true;
  if (signals.breachCompleted) prologue.breachCompleted = true;
  if (signals.parryCompleted) prologue.parryCompleted = true;
  if (signals.bellExtracted) prologue.bellExtracted = true;

  const cur = getActivePrologueStage(prologue);
  if (!cur) return { advanced: false, completedNow: false, stage: null };

  let stageDone = false;
  if (cur.id === '01_drop_and_swim') stageDone = prologue.distanceSwumM >= cur.goalDistanceM;
  else if (cur.id === '02_sonar_ping') stageDone = prologue.sonarPinged;
  else if (cur.id === '03_stagger_and_breach') stageDone = prologue.breachCompleted;
  else if (cur.id === '04_counter_pulse_parry') stageDone = prologue.parryCompleted;
  else if (cur.id === '05_dive_bell_extract') stageDone = prologue.bellExtracted;

  if (!stageDone) {
    return { advanced: false, completedNow: false, stage: cur };
  }

  prologue.stageIndex += 1;
  prologue.stageElapsedSec = 0;

  if (prologue.stageIndex >= PROLOGUE_STAGES.length) {
    prologue.active = false;
    prologue.completed = true;
    if (!prologue.rewardClaimed) {
      prologue.rewardClaimed = true;
      prologue.rewardCr = PROLOGUE_REWARD_CR;
    }
    return { advanced: true, completedNow: true, stage: null, rewardCr: prologue.rewardCr };
  }
  return { advanced: true, completedNow: false, stage: getActivePrologueStage(prologue) };
}
