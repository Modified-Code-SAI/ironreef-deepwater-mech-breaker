// Ironreef v2.0 Live Zero-Modal 60-Second Reef Onboarding Tour.
// Auto-runs once on first launch unless `?agent=1`, replayable via Title Blade `TRAINING DIVE`,
// skippable anytime via `Tab` / `SKIP`. Pure ES class usable headlessly in Node tests + optional DOM mount.

export const ONBOARDING_STORAGE_KEY = 'ironreef_onboarding_v2_done';
export const ONBOARDING_MAX_DURATION_SEC = 60.0;

export const ONBOARDING_STEPS = Object.freeze([
  Object.freeze({ id: 'boost_dive', label: 'BOOST & DIVE [SHIFT]', keyHint: 'SHIFT' }),
  Object.freeze({ id: 'sonar_ping', label: 'SONAR PING [Q]', keyHint: 'Q' }),
  Object.freeze({ id: 'counter_parry', label: 'COUNTER-PARRY [X]', keyHint: 'X' }),
  Object.freeze({ id: 'crack_vault', label: 'CRACK VAULT [F]', keyHint: 'F' }),
  Object.freeze({ id: 'lift_extract', label: 'LIFT-BAG EXTRACT', keyHint: 'F' }),
]);

function getDefaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) {}
  return null;
}

export class V2OnboardingTour {
  constructor({
    isAgentMode = false,
    storage = null,
    onStepComplete = null,
    onTourFinish = null,
  } = {}) {
    this.isAgentMode = !!isAgentMode;
    this._storage = storage || getDefaultStorage();
    this._onStepComplete = onStepComplete;
    this._onTourFinish = onTourFinish;

    this.active = false;
    this.completed = this.isCompletedStored();
    this.skipped = false;
    this.stepIndex = 0;
    this.elapsedSec = 0;
    this.completedSteps = [];
    this._doneBannerTimer = 0;
    this._baselines = null;

    this._pillEl = null;
    this._keyHandler = null;
    this._plockHandler = null;
    this._pointerLocked = false;
  }

  isCompletedStored() {
    try {
      const store = this._storage || getDefaultStorage();
      return store?.getItem(ONBOARDING_STORAGE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  _persistCompleted() {
    try {
      const store = this._storage || getDefaultStorage();
      store?.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch (_) {}
  }

  resetStorage() {
    try {
      const store = this._storage || getDefaultStorage();
      store?.removeItem(ONBOARDING_STORAGE_KEY);
    } catch (_) {}
    this.completed = false;
    this.skipped = false;
  }

  shouldAutoRun() {
    if (this.isAgentMode) return false;
    return !this.isCompletedStored();
  }

  start({ force = false, simState = null, localPlayerId = 'p1' } = {}) {
    if (!force && !this.shouldAutoRun()) return false;
    this.active = true;
    this.completed = false;
    this.skipped = false;
    this.stepIndex = 0;
    this.elapsedSec = 0;
    this.completedSteps = [];
    this._doneBannerTimer = 0;
    this._captureBaselines(simState, localPlayerId);
    this._renderDom();
    return true;
  }

  _captureBaselines(simState, localPlayerId = 'p1') {
    const lp = simState?.players?.find((p) => p.id === localPlayerId) || simState?.players?.[0] || null;
    this._baselines = {
      pos: lp?.pos ? [...lp.pos] : null,
      sonar: simState?.stats?.sonarPingsCount || 0,
      parries: simState?.stats?.parriesCount || 0,
      vaults: simState?.stats?.vaultsCrackedCount || 0,
      relics: simState?.stats?.relicsCollectedCount || 0,
      extractions: simState?.stats?.extractionsCount || 0,
    };
  }

  skip() {
    if (!this.active && this.completed) return false;
    this.active = false;
    this.skipped = true;
    this.completed = true;
    this._doneBannerTimer = 0;
    this._persistCompleted();
    this._renderDom();
    if (typeof this._onTourFinish === 'function') {
      this._onTourFinish({ completed: false, skipped: true, elapsedSec: this.elapsedSec });
    }
    return true;
  }

  _advanceStep() {
    const finished = ONBOARDING_STEPS[this.stepIndex];
    if (finished && !this.completedSteps.includes(finished.id)) {
      this.completedSteps.push(finished.id);
      if (typeof this._onStepComplete === 'function') {
        this._onStepComplete(finished, this.stepIndex);
      }
    }
    this.stepIndex++;
    if (this.stepIndex >= ONBOARDING_STEPS.length) {
      this._finishTour(true);
    } else {
      this._renderDom();
    }
  }

  _finishTour(allDone) {
    this.active = false;
    this.completed = true;
    this._doneBannerTimer = allDone ? 2.4 : 0;
    this._persistCompleted();
    this._renderDom();
    if (typeof this._onTourFinish === 'function') {
      this._onTourFinish({ completed: allDone, skipped: false, elapsedSec: this.elapsedSec });
    }
  }

  _checkStepComplete(stepId, simState, events, localPlayerId) {
    const lp = simState?.players?.find((p) => p.id === localPlayerId) || simState?.players?.[0] || null;
    const evs = Array.isArray(events) ? events : simState?.events || simState?.recentEvents || [];
    const base = this._baselines || { pos: null, sonar: 0, parries: 0, vaults: 0, relics: 0, extractions: 0 };

    if (stepId === 'boost_dive') {
      if (evs.some((e) => e.kind === 'boost_dash' && (!e.playerId || e.playerId === lp?.id))) return true;
      if (lp && (lp.boostActiveTimer || 0) > 0) return true;
      if (lp?.pos && base.pos) {
        const moved = Math.hypot(lp.pos[0] - base.pos[0], lp.pos[1] - base.pos[1], lp.pos[2] - base.pos[2]);
        if (moved >= 18) return true;
      }
      return false;
    }

    if (stepId === 'sonar_ping') {
      if (evs.some((e) => e.kind === 'acoustic' && e.event?.type === 'sonar_ping')) return true;
      if ((simState?.stats?.sonarPingsCount || 0) > base.sonar) return true;
      return false;
    }

    if (stepId === 'counter_parry') {
      if (evs.some((e) => e.kind === 'parry_activate' || e.kind === 'parry_success')) return true;
      if (lp?.parryBuffer && (lp.parryBuffer.isActive || lp.parryBuffer.cooldownTimer > 0)) return true;
      if ((simState?.stats?.parriesCount || 0) > base.parries) return true;
      return false;
    }

    if (stepId === 'crack_vault') {
      if (evs.some((e) => e.kind === 'salvage_claimed' || e.kind === 'relic_collected')) return true;
      if ((simState?.stats?.vaultsCrackedCount || 0) > base.vaults) return true;
      if ((simState?.stats?.relicsCollectedCount || 0) > base.relics) return true;
      if (Array.isArray(simState?.salvageVaults) && simState.salvageVaults.some((v) => v.claimed || (v.winchProgress || 0) >= 0.25)) {
        return true;
      }
      return false;
    }

    if (stepId === 'lift_extract') {
      if (evs.some((e) => e.kind === 'extraction_started' || e.kind === 'extraction_complete')) return true;
      if ((simState?.stats?.extractionsCount || 0) > base.extractions) return true;
      if (Array.isArray(simState?.extractions) && simState.extractions.some((ex) => ex.status === 'active')) return true;
      return false;
    }

    return false;
  }

  update(simState = null, events = null, dt = 0.016, { screen = 'PLAYING', localPlayerId = 'p1' } = {}) {
    if (this._doneBannerTimer > 0) {
      this._doneBannerTimer = Math.max(0, this._doneBannerTimer - Math.max(0, dt || 0));
      if (this._doneBannerTimer <= 0) this._renderDom();
    }
    if (!this.active || screen !== 'PLAYING') {
      if (this._pillEl && screen !== 'PLAYING') this._pillEl.style.display = 'none';
      return this.getState();
    }

    if (!this._baselines && simState) this._captureBaselines(simState, localPlayerId);
    this.elapsedSec += Math.max(0, Number(dt) || 0);

    const step = ONBOARDING_STEPS[this.stepIndex];
    if (step && this._checkStepComplete(step.id, simState, events, localPlayerId)) {
      this._advanceStep();
    } else if (this.elapsedSec >= ONBOARDING_MAX_DURATION_SEC) {
      this._finishTour(false);
    } else {
      this._renderDom();
    }
    return this.getState();
  }

  getState() {
    const cur = this.active ? ONBOARDING_STEPS[this.stepIndex] || null : null;
    return {
      active: this.active,
      completed: this.completed,
      skipped: this.skipped,
      stepIndex: this.stepIndex,
      totalSteps: ONBOARDING_STEPS.length,
      currentStep: cur ? { ...cur } : null,
      completedSteps: [...this.completedSteps],
      elapsedSec: Math.round(this.elapsedSec * 100) / 100,
    };
  }

  mount(hudEl) {
    if (typeof document === 'undefined' || !hudEl) return;
    const styleId = 'ironreef-v2-onboarding-styles';
    if (!document.getElementById(styleId)) {
      const st = document.createElement('style');
      st.id = styleId;
      st.textContent = `
        .ir-v2-tour-pill {
          display: none; position: fixed; top: 12px; right: 16px; max-width: 224px;
          padding: 5px 10px; background: rgba(7, 11, 18, 0.84);
          border: 1px solid rgba(34, 211, 238, 0.36); border-left: 3px solid #F59E0B;
          clip-path: polygon(0% 0%, calc(100% - 8px) 0%, 100% 8px, 100% 100%, 0% 100%);
          font-family: 'Orbitron', sans-serif; color: #F8FAFC; pointer-events: auto; z-index: 45;
          align-items: center; gap: 8px;
        }
        .ir-v2-tour-step { font-size: 9px; font-weight: 700; color: #F59E0B; letter-spacing: 0.08em; }
        .ir-v2-tour-lbl { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; color: #E2F1F8; }
        .ir-v2-tour-skip {
          cursor: pointer; padding: 2px 6px; background: rgba(255,255,255,0.08);
          border: 1px solid rgba(148,163,184,0.35); color: #94A3B8;
          font-family: 'Orbitron', sans-serif; font-size: 8.5px; font-weight: 700;
        }
        .ir-v2-tour-skip:hover, .ir-v2-tour-skip:focus-visible { border-color: #22D3EE; color: #FFFFFF; outline: 1px solid #F59E0B; }
        @media (max-width: 640px) { .ir-v2-tour-pill { top: 84px; right: 10px; max-width: 216px; } }
      `;
      document.head.appendChild(st);
    }

    this._pillEl = document.createElement('div');
    this._pillEl.id = 'ir-v2-onboarding-pill';
    this._pillEl.className = 'ir-v2-tour-pill';
    this._pillEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:1px;">
        <span class="ir-v2-tour-step" id="ir-v2-tour-step">1/5</span>
        <span class="ir-v2-tour-lbl" id="ir-v2-tour-lbl">BOOST &amp; DIVE [SHIFT]</span>
      </div>
      <button class="ir-v2-tour-skip" id="ir-v2-tour-skip" type="button">SKIP</button>
    `;
    hudEl.appendChild(this._pillEl);

    this._pillEl.querySelector('#ir-v2-tour-skip')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.skip();
    });

    this._keyHandler = (e) => {
      if (!this.active) return;
      if (this._pillEl && this._pillEl.style.display === 'none') return;
      if (e.code === 'Tab' || e.code === 'Enter') {
        e.preventDefault();
        this.skip();
      }
    };
    window.addEventListener('keydown', this._keyHandler);
    this._plockHandler = () => {
      this._pointerLocked = Boolean(typeof document !== 'undefined' && document.pointerLockElement);
      this._renderDom();
    };
    document.addEventListener('pointerlockchange', this._plockHandler);
    this._pointerLocked = Boolean(document.pointerLockElement);
    this._renderDom();
  }

  _renderDom() {
    if (!this._pillEl) return;
    if (this.active) {
      const cur = ONBOARDING_STEPS[this.stepIndex];
      if (!cur) {
        this._pillEl.style.display = 'none';
        return;
      }
      this._pillEl.style.display = 'flex';
      const stepEl = this._pillEl.querySelector('#ir-v2-tour-step');
      const lblEl = this._pillEl.querySelector('#ir-v2-tour-lbl');
      const skipEl = this._pillEl.querySelector('#ir-v2-tour-skip');
      if (stepEl) stepEl.textContent = `${this.stepIndex + 1}/${ONBOARDING_STEPS.length}`;
      if (lblEl) lblEl.textContent = cur.label;
      if (skipEl) {
        const locked = Boolean(this._pointerLocked || (typeof document !== 'undefined' && document.pointerLockElement));
        skipEl.style.display = 'inline-block';
        skipEl.textContent = locked ? 'TAB SKIP' : 'SKIP';
        skipEl.style.pointerEvents = locked ? 'none' : 'auto';
        this._pillEl.style.pointerEvents = locked ? 'none' : 'auto';
      }
    } else if (this._doneBannerTimer > 0) {
      this._pillEl.style.display = 'flex';
      const stepEl = this._pillEl.querySelector('#ir-v2-tour-step');
      const lblEl = this._pillEl.querySelector('#ir-v2-tour-lbl');
      const skipEl = this._pillEl.querySelector('#ir-v2-tour-skip');
      if (stepEl) stepEl.textContent = '5/5';
      if (lblEl) lblEl.textContent = 'TRAINING COMPLETE';
      if (skipEl) skipEl.style.display = 'none';
    } else {
      this._pillEl.style.display = 'none';
    }
  }

  destroy() {
    if (this._keyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
    if (this._plockHandler && typeof document !== 'undefined') {
      document.removeEventListener('pointerlockchange', this._plockHandler);
      this._plockHandler = null;
    }
    if (this._pillEl) {
      this._pillEl.remove();
      this._pillEl = null;
    }
  }
}

export function createV2OnboardingTour(opts = {}) {
  return new V2OnboardingTour(opts);
}
