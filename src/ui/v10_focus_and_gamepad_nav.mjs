// Ironreef v10.0: Unified Modal Stack, Focus Trap, Arrow/Gamepad Menu Nav,
// XAG-104 Subtitles (<=40 chars/line, 2 lines, real audio duration) & Directional Sound Radar.

const FOCUSABLE_SEL = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function paginateSubtitleLines(text, maxChars = 40, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const allLines = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
    else { allLines.push(cur); cur = w; }
  }
  if (cur) allLines.push(cur);
  const pages = [];
  for (let i = 0; i < allLines.length; i += maxLines) {
    pages.push(allLines.slice(i, i + maxLines));
  }
  return pages;
}

export function wrapSubtitleLines(text, maxChars = 40, maxLines = 2) {
  return paginateSubtitleLines(text, maxChars, maxLines)[0] || [];
}

export class ModalFocusStack {
  constructor() {
    this._stack = []; // [{ id, rootEl, restoreEl, onClose }]
    this._onKeyDown = (e) => this._handleKeyDown(e);
    this._attached = false;
  }

  attach() {
    if (this._attached || typeof document === 'undefined') return;
    document.addEventListener('keydown', this._onKeyDown, true);
    this._attached = true;
  }

  push(id, rootEl, onClose = null) {
    this.attach();
    const restoreEl = typeof document !== 'undefined' ? document.activeElement : null;
    this._stack = this._stack.filter((m) => m.id !== id);
    this._stack.push({ id, rootEl, restoreEl, onClose });
    if (rootEl) {
      const first = rootEl.querySelector?.(FOCUSABLE_SEL);
      if (first && typeof first.focus === 'function') {
        try { first.focus({ preventScroll: true }); } catch (_) { try { first.focus(); } catch (__) {} }
      }
    }
  }

  pop(id = null) {
    if (this._stack.length === 0) return null;
    let entry = null;
    if (id) {
      const idx = this._stack.findIndex((m) => m.id === id);
      if (idx >= 0) entry = this._stack.splice(idx, 1)[0];
    } else {
      entry = this._stack.pop();
    }
    if (entry?.restoreEl && typeof entry.restoreEl.focus === 'function' && entry.restoreEl.isConnected !== false) {
      try { entry.restoreEl.focus({ preventScroll: true }); } catch (_) {}
    }
    return entry;
  }

  getTop() { return this._stack.length ? this._stack[this._stack.length - 1] : null; }

  moveFocus(dir = 1) {
    const top = this.getTop();
    if (!top?.rootEl) return false;
    const list = Array.from(top.rootEl.querySelectorAll(FOCUSABLE_SEL)).filter((el) => el.offsetParent !== null);
    if (!list.length) return false;
    const cur = typeof document !== 'undefined' ? document.activeElement : null;
    const idx = list.indexOf(cur);
    const next = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
    list[next].focus?.({ preventScroll: true });
    return true;
  }

  _handleKeyDown(e) {
    const top = this.getTop();
    if (!top?.rootEl) return;
    if (e.key === 'Tab') {
      const list = Array.from(top.rootEl.querySelectorAll(FOCUSABLE_SEL)).filter((el) => el.offsetParent !== null);
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      const tag = e.target?.tagName;
      const typ = String(e.target?.type || '').toLowerCase();
      const isTextOrControl =
        tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable ||
        (tag === 'INPUT' && typ !== 'button' && typ !== 'submit' && typ !== 'checkbox' && typ !== 'radio');
      if (isTextOrControl) return;
      const dir = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
      if (this.moveFocus(dir)) e.preventDefault();
    } else if (e.key === 'Escape' && typeof top.onClose === 'function') {
      e.preventDefault(); e.stopPropagation(); top.onClose();
    }
  }

  detach() {
    if (!this._attached || typeof document === 'undefined') return;
    document.removeEventListener('keydown', this._onKeyDown, true);
    this._attached = false;
  }
}

export function createV10AccessibilityOverlays({ mountEl = null } = {}) {
  let subtitleScale = 1.0;
  let subtitleBgAlpha = 0.84;
  let subtitlesEnabled = true;
  let soundRadarEnabled = false;
  let activeTimer = null;
  let pageTimer = null;
  let radarPruneTimer = null;
  let radarPips = [];
  let subEl = null;
  let radarEl = null;
  let onCaption = null;
  let onRadar = null;

  if (typeof document !== 'undefined' && mountEl) {
    if (!document.getElementById('ironreef-v10-a11y-css')) {
      const st = document.createElement('style');
      st.id = 'ironreef-v10-a11y-css';
      st.textContent = `
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
        }
        [data-reduced-motion="true"] *, [data-reduced-motion="true"] *::before, [data-reduced-motion="true"] *::after {
          animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important;
        }
        :focus-visible { outline: 2px solid #FDE68A !important; outline-offset: 2px !important; }
        .ir-v10-sub { position:fixed; bottom:62px; left:50%; transform:translateX(-50%); max-width:min(640px,82vw); padding:7px 14px; border-radius:3px; color:#F8FAFC; text-align:center; font-family:'Chakra Petch',sans-serif; font-size:calc(15px * var(--ir-sub-scale,1)); line-height:1.3; background:rgba(4,10,20,var(--ir-sub-bg,0.84)); border:1px solid rgba(34,211,238,0.28); pointer-events:none; z-index:92; display:none; }
        body[data-v8-comms-active="true"] #ir-v10-subtitles { display:none !important; }
        .ir-v10-radar { position:fixed; top:50%; left:50%; width:220px; height:220px; transform:translate(-50%,-50%); pointer-events:none; z-index:44; display:none; }
      `;
      document.head.appendChild(st);
    }

    subEl = document.createElement('div');
    subEl.id = 'ir-v10-subtitles';
    subEl.className = 'ir-v10-sub';
    subEl.setAttribute('role', 'status');
    subEl.setAttribute('aria-live', 'polite');
    mountEl.appendChild(subEl);

    radarEl = document.createElement('div');
    radarEl.id = 'ir-v10-sound-radar';
    radarEl.className = 'ir-v10-radar';
    radarEl.setAttribute('aria-hidden', 'true');
    radarEl.innerHTML = `<svg viewBox="-110 -110 220 220" width="220" height="220"><circle cx="0" cy="0" r="92" fill="none" stroke="rgba(103,232,249,0.22)" stroke-width="1.2" stroke-dasharray="6 8"/><g id="ir-v10-radar-pips"></g></svg>`;
    mountEl.appendChild(radarEl);

    const renderCaptionPage = (speaker, lines) => {
      if (!subEl) return;
      subEl.textContent = '';
      if (speaker) {
        const spkEl = document.createElement('strong');
        spkEl.style.color = '#67E8F9';
        spkEl.textContent = `${speaker}: `;
        subEl.appendChild(spkEl);
      }
      for (let i = 0; i < lines.length; i++) {
        if (i > 0) subEl.appendChild(document.createElement('br'));
        subEl.appendChild(document.createTextNode(lines[i]));
      }
      subEl.style.display = 'block';
    };

    const renderRadarPips = () => {
      if (radarPruneTimer) { clearTimeout(radarPruneTimer); radarPruneTimer = null; }
      if (!radarEl) return;
      const now = Date.now();
      radarPips = radarPips.filter((p) => p.exp > now);
      const host = radarEl.querySelector('#ir-v10-radar-pips');
      if (host) {
        host.textContent = '';
        for (let i = 0; i < radarPips.length; i++) {
          const p = radarPips[i];
          const x = Math.round(Math.sin(p.ang) * 90);
          const y = Math.round(-Math.cos(p.ang) * 90);
          const col = p.kind === 'explosion' ? '#F43F5E' : p.kind === 'telegraph' ? '#F59E0B' : '#22D3EE';
          const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
          poly.setAttribute('points', `${x},${y - 6} ${x + 6},${y + 4} ${x - 6},${y + 4}`);
          poly.setAttribute('fill', col);
          poly.setAttribute('opacity', '0.88');
          host.appendChild(poly);
        }
      }
      radarEl.style.display = soundRadarEnabled && radarPips.length ? 'block' : 'none';
      if (radarPips.length > 0) {
        let soonest = radarPips[0].exp;
        for (let i = 1; i < radarPips.length; i++) if (radarPips[i].exp < soonest) soonest = radarPips[i].exp;
        radarPruneTimer = setTimeout(renderRadarPips, Math.max(40, soonest - now + 15));
      }
    };

    onCaption = (ev) => {
      if (!subtitlesEnabled || !subEl) return;
      const d = ev?.detail || {};
      if (!d.text) return;
      const pages = paginateSubtitleLines(d.text, 40, 2);
      if (!pages.length) return;
      const speaker = d.speaker ? String(d.speaker) : '';
      const totalMs = Math.max(2200, Math.min(18000, Math.round((Number(d.durationSec) || 4.0) * 1000)));
      const pageMs = Math.max(1200, Math.floor(totalMs / pages.length));
      if (activeTimer) clearTimeout(activeTimer);
      if (pageTimer) { clearTimeout(pageTimer); pageTimer = null; }
      let pIdx = 0;
      renderCaptionPage(speaker, pages[0]);
      const advance = () => {
        pIdx += 1;
        if (pIdx < pages.length) {
          renderCaptionPage(speaker, pages[pIdx]);
          pageTimer = setTimeout(advance, pageMs);
        } else {
          pageTimer = null;
        }
      };
      if (pages.length > 1) pageTimer = setTimeout(advance, pageMs);
      activeTimer = setTimeout(() => {
        if (pageTimer) { clearTimeout(pageTimer); pageTimer = null; }
        if (subEl) subEl.style.display = 'none';
      }, pages.length > 1 ? pageMs * pages.length : totalMs);
    };

    onRadar = (ev) => {
      if (!soundRadarEnabled || !radarEl) return;
      const d = ev?.detail || {};
      radarPips.push({ ang: Number(d.relAngleRad) || 0, kind: d.kind || 'weapon', exp: Date.now() + 900 });
      if (radarPips.length > 8) radarPips.shift();
      renderRadarPips();
    };

    window.addEventListener('audio:caption', onCaption);
    window.addEventListener('audio:radar', onRadar);
  }

  return {
    setSubtitlesEnabled: (on) => { subtitlesEnabled = Boolean(on); if (!on && subEl) subEl.style.display = 'none'; },
    setSubtitleStyle: ({ scale = 1.0, bgAlpha = 0.84 } = {}) => {
      subtitleScale = Math.max(1.0, Math.min(2.0, Number(scale) || 1.0));
      subtitleBgAlpha = Math.max(0.25, Math.min(0.96, Number(bgAlpha) || 0.84));
      if (subEl) {
        subEl.style.setProperty('--ir-sub-scale', subtitleScale.toFixed(2));
        subEl.style.setProperty('--ir-sub-bg', subtitleBgAlpha.toFixed(2));
      }
    },
    setSoundRadarEnabled: (on) => {
      soundRadarEnabled = Boolean(on);
      if (radarEl) radarEl.style.display = on ? 'block' : 'none';
    },
    destroy: () => {
      if (activeTimer) clearTimeout(activeTimer);
      if (pageTimer) clearTimeout(pageTimer);
      if (radarPruneTimer) clearTimeout(radarPruneTimer);
      if (typeof window !== 'undefined') {
        if (onCaption) window.removeEventListener('audio:caption', onCaption);
        if (onRadar) window.removeEventListener('audio:radar', onRadar);
      }
      subEl?.remove?.();
      radarEl?.remove?.();
    },
  };
}
