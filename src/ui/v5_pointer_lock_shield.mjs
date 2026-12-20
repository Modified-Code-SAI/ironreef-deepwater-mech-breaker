// Ironreef v5.4.2 — Full-Viewport Click-to-Lock Capture Shield
// Prevents cursor drift / off-screen misclicks whenever Pointer Lock is dropped by
// Windows key, Alt-Tab, Chrome's post-ESC cooldown, or embedded webview restrictions.

export const V5_LOCK_SHIELD_STYLE_ID = 'ironreef-v5-lockshield-styles';

export function deriveLockShieldState({
  inTitleMode = false,
  isPaused = false,
  isLookDev = false,
  isAgentMode = false,
  isMobile = false,
  userPointerLock = true,
  isPointerLocked = false,
  isOnlineSession = false,
  bypassed = false,
} = {}) {
  const active = Boolean(
    !inTitleMode &&
    !isPaused &&
    !isLookDev &&
    !isAgentMode &&
    !isMobile &&
    userPointerLock &&
    !isPointerLocked &&
    !bypassed
  );
  return {
    active,
    freezeSim: active && !isOnlineSession,
    onlineLive: active && Boolean(isOnlineSession),
  };
}

const SHIELD_CSS = `
.ir-lockshield {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 55;
  align-items: center;
  justify-content: center;
  background: rgba(4, 10, 20, 0.56);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  pointer-events: auto;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}
.ir-lockshield-card {
  width: min(460px, 88vw);
  padding: 24px 28px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  background: linear-gradient(160deg, rgba(8, 22, 38, 0.94), rgba(4, 11, 22, 0.96));
  border: 1px solid rgba(34, 211, 238, 0.55);
  border-top: 3px solid #F59E0B;
  clip-path: polygon(0% 0%, calc(100% - 16px) 0%, 100% 16px, 100% 100%, 16px 100%, 0% calc(100% - 16px));
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.62), inset 0 0 24px rgba(34, 211, 238, 0.10);
}
.ir-lockshield-kicker {
  font-family: 'Orbitron', sans-serif;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.24em;
  color: #22D3EE;
}
.ir-lockshield-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.08em;
  color: #F8FAFC;
}
.ir-lockshield-prompt {
  font-family: 'Orbitron', sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.10em;
  color: #FDE68A;
  line-height: 1.4;
}
.ir-lockshield-sub {
  font-family: 'Chakra Petch', sans-serif;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #94A3B8;
}
.ir-lockshield-actions {
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ir-lockshield-btn {
  pointer-events: auto;
  cursor: pointer;
  padding: 8px 14px;
  background: rgba(7, 15, 28, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.45);
  color: #E2F1F8;
  font-family: 'Orbitron', sans-serif;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.10em;
  clip-path: polygon(0% 0%, calc(100% - 8px) 0%, 100% 8px, 100% 100%, 8px 100%, 0% calc(100% - 8px));
  transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.ir-lockshield-btn:hover,
.ir-lockshield-btn:focus-visible {
  border-color: #22D3EE;
  background: rgba(34, 211, 238, 0.20);
  color: #FFFFFF;
}
.ir-lockshield-btn[data-tone="amber"] {
  border-color: rgba(245, 158, 11, 0.65);
  color: #FDE68A;
}
.ir-lockshield-btn[data-tone="amber"]:hover {
  border-color: #FBBF24;
  background: rgba(245, 158, 11, 0.25);
  color: #FFFFFF;
}
`;

const SHIELD_COPY = Object.freeze({
  default: {
    title: 'CURSOR UNLOCKED',
    prompt: 'CLICK ANYWHERE TO LOCK CURSOR & RESUME',
  },
  blur: {
    title: 'CURSOR UNLOCKED',
    prompt: 'CLICK ANYWHERE TO LOCK CURSOR & RESUME',
  },
  cooldown: {
    title: 'LOCK COOLDOWN',
    prompt: 'WAIT 1S, THEN CLICK ANYWHERE TO LOCK CURSOR',
  },
  unsupported: {
    title: 'BROWSER BLOCKED CURSOR LOCK',
    prompt: 'OPEN THIS URL IN CHROME OR EDGE FOR FULL CURSOR LOCK',
  },
});

export function createV5PointerLockShield({
  rootEl = null,
  onRequestLock = () => {},
  onOpenPause = () => {},
  onBypassLock = () => {},
} = {}) {
  let currentMode = 'default';
  let visible = false;
  let lastOnlineLive = null;
  let lastAppliedMode = '';

  const headlessApi = {
    sync({ active = false, mode = currentMode } = {}) {
      visible = Boolean(active);
      currentMode = SHIELD_COPY[mode] ? mode : 'default';
    },
    setMode(mode = 'default') {
      currentMode = SHIELD_COPY[mode] ? mode : 'default';
    },
    isVisible: () => visible,
    getMode: () => currentMode,
    destroy: () => {},
  };

  if (typeof document === 'undefined' || !rootEl) return headlessApi;

  if (!document.getElementById(V5_LOCK_SHIELD_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = V5_LOCK_SHIELD_STYLE_ID;
    style.textContent = SHIELD_CSS;
    document.head.appendChild(style);
  }

  const shieldEl = document.createElement('div');
  shieldEl.id = 'ir-pointer-lock-shield';
  shieldEl.className = 'ir-lockshield';
  shieldEl.setAttribute('role', 'dialog');
  shieldEl.setAttribute('aria-label', 'Cursor Lock Shield');
  shieldEl.innerHTML = `
    <div class="ir-lockshield-card">
      <div class="ir-lockshield-kicker">CURSOR LOCK SHIELD</div>
      <div class="ir-lockshield-title" id="ir-ls-title">CURSOR UNLOCKED</div>
      <div class="ir-lockshield-prompt" id="ir-ls-prompt">CLICK ANYWHERE TO LOCK CURSOR &amp; RESUME</div>
      <div class="ir-lockshield-sub" id="ir-ls-sub">SOLO DIVE PAUSED · PRESS ESC FOR OPTIONS</div>
      <div class="ir-lockshield-actions">
        <button class="ir-lockshield-btn" id="ir-ls-pause-btn" type="button">PAUSE / OPTIONS</button>
        <button class="ir-lockshield-btn" id="ir-ls-bypass-btn" data-tone="amber" type="button" style="display:none;">PLAY WITHOUT LOCK</button>
      </div>
    </div>
  `;
  rootEl.appendChild(shieldEl);

  const titleEl = shieldEl.querySelector('#ir-ls-title');
  const promptEl = shieldEl.querySelector('#ir-ls-prompt');
  const subEl = shieldEl.querySelector('#ir-ls-sub');
  const pauseBtn = shieldEl.querySelector('#ir-ls-pause-btn');
  const bypassBtn = shieldEl.querySelector('#ir-ls-bypass-btn');

  const onShieldPointerDown = (e) => {
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    onRequestLock?.();
  };
  const onShieldContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onPauseClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onOpenPause?.();
  };
  const onBypassClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onBypassLock?.();
  };

  shieldEl.addEventListener('pointerdown', onShieldPointerDown);
  shieldEl.addEventListener('contextmenu', onShieldContextMenu);
  pauseBtn?.addEventListener('click', onPauseClick);
  bypassBtn?.addEventListener('click', onBypassClick);

  const applyCopy = (mode, onlineLive) => {
    const resolved = SHIELD_COPY[mode] ? mode : 'default';
    if (resolved !== lastAppliedMode) {
      lastAppliedMode = resolved;
      const copy = SHIELD_COPY[resolved];
      if (titleEl) titleEl.textContent = copy.title;
      if (promptEl) promptEl.textContent = copy.prompt;
      if (bypassBtn) bypassBtn.style.display = resolved === 'unsupported' ? 'inline-flex' : 'none';
    }
    const isOnline = Boolean(onlineLive);
    if (isOnline !== lastOnlineLive) {
      lastOnlineLive = isOnline;
      if (subEl) {
        subEl.textContent = isOnline
          ? 'ONLINE ROOM LIVE · CLICK TO RE-LOCK AIM'
          : 'SOLO DIVE PAUSED · PRESS ESC FOR OPTIONS';
      }
    }
  };

  return {
    sync({ active = false, onlineLive = false, mode = currentMode } = {}) {
      const nextVis = Boolean(active);
      currentMode = SHIELD_COPY[mode] ? mode : 'default';
      if (nextVis !== visible) {
        visible = nextVis;
        shieldEl.style.display = visible ? 'flex' : 'none';
      }
      if (visible) applyCopy(currentMode, onlineLive);
    },
    setMode(mode = 'default') {
      currentMode = SHIELD_COPY[mode] ? mode : 'default';
      if (visible) applyCopy(currentMode, Boolean(lastOnlineLive));
    },
    isVisible: () => visible,
    getMode: () => currentMode,
    destroy: () => {
      shieldEl.removeEventListener('pointerdown', onShieldPointerDown);
      shieldEl.removeEventListener('contextmenu', onShieldContextMenu);
      pauseBtn?.removeEventListener('click', onPauseClick);
      bypassBtn?.removeEventListener('click', onBypassClick);
      shieldEl.remove();
    },
  };
}
