// Ironreef v16.0: Full-Screen AAA Prologue Illustrated Storyboard Player (<= 350 LOC).
// 4 Nano Banana 16:9 plates, Ken Burns pan/zoom (reducedMotion safe), Kokoro VO + XAG-104 captions,
// idempotent Vol 01 S6 playback contract. Zero emojis, safe obsidian-cream tokens.

import { paginateSubtitleLines } from './v10_focus_and_gamepad_nav.mjs';
import { svgIcon } from './v16_svg_icons.mjs';

export const V16_STORY_STYLE_ID = 'ironreef-v16-story-styles';

export const PROLOGUE_PLATES = Object.freeze([
  Object.freeze({
    id: 'prologue_01',
    act: 'PROLOGUE · I',
    title: 'FALL OF CARRIER IX',
    imgPath: './assets/story/prologue_01_carrier_ix.jpg',
    voPath: './assets/audio/vo_v16/prologue_01.ogg',
    speaker: 'HANDLER VANE',
    caption: 'Seventy-two hours ago, flagship Carrier IX vanished off the Coral Shelf.',
    durationSec: 7.5,
    kbFrom: 'scale(1.0) translate(0%, 0%)',
    kbTo: 'scale(1.08) translate(-1.8%, -1.0%)',
  }),
  Object.freeze({
    id: 'prologue_02',
    act: 'PROLOGUE · II',
    title: 'THE GREAT SILENCE',
    imgPath: './assets/story/prologue_02_the_silence.jpg',
    voPath: './assets/audio/vo_v16/prologue_02.ogg',
    speaker: 'DR. MARA SATO',
    caption: 'Beneath the kelp lie volcanic caves, rare crystal veins, and ancient life.',
    durationSec: 7.5,
    kbFrom: 'scale(1.06) translate(1.4%, 0.6%)',
    kbTo: 'scale(1.0) translate(-1.0%, -0.8%)',
  }),
  Object.freeze({
    id: 'prologue_03',
    act: 'PROLOGUE · III',
    title: 'CHAMBERS OF THE ABYSS',
    imgPath: './assets/story/prologue_03_abyssal_depths.jpg',
    voPath: './assets/audio/vo_v16/prologue_03.ogg',
    speaker: 'HANDLER VANE',
    caption: 'Below 300m, sunlight dies. Rely on your floodlight, sonar, and steel hull.',
    durationSec: 7.8,
    kbFrom: 'scale(1.0) translate(-1.2%, 0.8%)',
    kbTo: 'scale(1.08) translate(1.4%, -1.2%)',
  }),
  Object.freeze({
    id: 'prologue_04',
    act: 'PROLOGUE · IV',
    title: 'CALL TO DIVE',
    imgPath: './assets/story/prologue_04_call_to_dive.jpg',
    voPath: './assets/audio/vo_v16/prologue_04.ogg',
    speaker: 'HANDLER VANE',
    caption: 'Dry-Dock is pressurized. Harvest rare ore and chart the Ironreef abyss.',
    durationSec: 7.2,
    kbFrom: 'scale(1.05) translate(0%, 1.2%)',
    kbTo: 'scale(1.0) translate(0%, -0.6%)',
  }),
]);

const STORY_CSS = `
.ir-v16-story { position:fixed; inset:0; z-index:98; background:#0A1015; color:#F2EFE9; font-family:'Chakra Petch',system-ui,sans-serif; display:none; flex-direction:column; justify-content:space-between; overflow:hidden; opacity:0; transition:opacity 240ms ease; }
.ir-v16-story[data-open="true"] { display:flex; opacity:1; }
.ir-v16-story-stage { position:absolute; inset:0; overflow:hidden; background:#0D0A12; }
.ir-v16-story-img { position:absolute; inset:-4%; width:108%; height:108%; object-fit:cover; opacity:0; transition:opacity 540ms ease,transform 7.4s linear; will-change:transform,opacity; }
.ir-v16-story-img[data-active="true"] { opacity:0.92; }
.ir-v16-story[data-reduced="true"] .ir-v16-story-img { inset:0; width:100%; height:100%; transition:opacity 280ms ease; transform:none !important; }
.ir-v16-story-scrim { position:absolute; inset:0; background:linear-gradient(180deg,rgba(10,16,21,0.72) 0%,rgba(10,16,21,0.12) 28%,rgba(10,16,21,0.18) 64%,rgba(10,16,21,0.92) 100%); pointer-events:none; }
.ir-v16-motes { position:absolute; inset:0; pointer-events:none; overflow:hidden; }
.ir-v16-mote { position:absolute; width:4px; height:4px; border-radius:50%; background:rgba(103,232,249,0.45); animation:irV16MoteFloat 9s linear infinite; }
.ir-v16-story[data-reduced="true"] .ir-v16-mote { animation:none; opacity:0.25; }
@keyframes irV16MoteFloat { 0% { transform:translateY(12vh) scale(0.8); opacity:0; } 25% { opacity:0.65; } 80% { opacity:0.5; } 100% { transform:translateY(-28vh) scale(1.2); opacity:0; } }
.ir-v16-story-top { position:relative; z-index:2; display:flex; align-items:center; justify-content:space-between; padding:18px 32px; }
.ir-v16-story-act { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.18em; color:#67E8F9; }
.ir-v16-story-title { font-family:'Orbitron',sans-serif; font-size:clamp(20px,2.4vw,30px); font-weight:900; letter-spacing:0.12em; color:#F2EFE9; margin-top:2px; }
.ir-v16-story-dots { display:flex; gap:8px; align-items:center; font-family:'Orbitron',sans-serif; font-size:12px; color:#FDE68A; font-variant-numeric:tabular-nums; }
.ir-v16-story-dot { width:24px; height:4px; background:rgba(143,167,181,0.38); }
.ir-v16-story-dot[data-on="true"] { background:#F59E0B; box-shadow:0 0 8px rgba(245,158,11,0.65); }
.ir-v16-story-bot { position:relative; z-index:2; display:flex; flex-direction:column; align-items:center; gap:14px; padding:0 32px 26px; }
.ir-v16-story-cap { max-width:min(700px,88vw); padding:10px 20px; background:rgba(10,16,21,0.92); border:1px solid rgba(34,211,238,0.38); border-left:3px solid #F59E0B; text-align:center; }
.ir-v16-story-spk { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.14em; color:#FDE68A; margin-bottom:4px; }
.ir-v16-story-txt { font-size:16px; font-weight:600; line-height:1.38; color:#F2EFE9; }
.ir-v16-story-ctrls { display:flex; gap:12px; align-items:center; }
.ir-v16-story-btn { display:inline-flex; align-items:center; gap:6px; padding:8px 16px; background:#111B24; border:1px solid rgba(34,211,238,0.52); color:#E6F0F5; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.09em; cursor:pointer; }
.ir-v16-story-btn[data-primary="true"] { border-color:#F59E0B; color:#FDE68A; background:rgba(245,158,11,0.18); }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V16_STORY_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V16_STORY_STYLE_ID; document.head.appendChild(s); }
  s.textContent = STORY_CSS;
}

export function createV16StoryCinematics({
  mountEl = typeof document !== 'undefined' ? document.body : null,
  onStart = () => {},
  onFinish = () => {},
  onPlayVo = null,
  reducedMotion = false,
} = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { playPrologue: () => {}, skip: () => {}, isActive: () => false, destroy: () => {} };
  }
  injectStyle();

  const el = document.createElement('div');
  el.className = 'ir-v16-story';
  el.id = 'ir-v16-story-cinematic';
  el.dataset.open = 'false';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Ironreef Prologue Storyboard');

  const imgsHtml = PROLOGUE_PLATES.map((p, idx) =>
    `<img class="ir-v16-story-img" data-plate="${idx}" data-src="${p.imgPath}" alt="${p.title}" data-active="false"/>`).join('');
  const motesHtml = Array.from({ length: 6 }, (_, i) =>
    `<span class="ir-v16-mote" style="left:${12 + i * 15}%;top:${55 + (i % 3) * 14}%;animation-delay:${i * -1.4}s;"></span>`).join('');
  const dotsHtml = PROLOGUE_PLATES.map((_, i) => `<span class="ir-v16-story-dot" data-dot="${i}" data-on="false"></span>`).join('');

  el.innerHTML = `
    <div class="ir-v16-story-stage">${imgsHtml}<div class="ir-v16-story-scrim"></div><div class="ir-v16-motes" aria-hidden="true">${motesHtml}</div></div>
    <div class="ir-v16-story-top">
      <div><div class="ir-v16-story-act" id="ir-v16-st-act">PROLOGUE</div><div class="ir-v16-story-title" id="ir-v16-st-title"></div></div>
      <div class="ir-v16-story-dots">${dotsHtml}<span id="ir-v16-st-count">1/${PROLOGUE_PLATES.length}</span></div>
    </div>
    <div class="ir-v16-story-bot">
      <div class="ir-v16-story-cap" aria-live="polite"><div class="ir-v16-story-spk" id="ir-v16-st-spk"></div><div class="ir-v16-story-txt" id="ir-v16-st-txt"></div></div>
      <div class="ir-v16-story-ctrls">
        <button class="ir-v16-story-btn" id="ir-v16-st-next" data-primary="true" type="button">${svgIcon('player_arrow', 14)} NEXT [ENTER]</button>
        <button class="ir-v16-story-btn" id="ir-v16-st-skip" type="button">SKIP [SPACE / ESC]</button>
      </div>
    </div>`;
  mountEl.appendChild(el);

  const refs = {
    imgs: Array.from(el.querySelectorAll('.ir-v16-story-img')),
    dots: Array.from(el.querySelectorAll('.ir-v16-story-dot')),
    act: el.querySelector('#ir-v16-st-act'),
    title: el.querySelector('#ir-v16-st-title'),
    count: el.querySelector('#ir-v16-st-count'),
    spk: el.querySelector('#ir-v16-st-spk'),
    txt: el.querySelector('#ir-v16-st-txt'),
    nextBtn: el.querySelector('#ir-v16-st-next'),
    skipBtn: el.querySelector('#ir-v16-st-skip'),
  };

  let active = false, finished = false, plateIdx = 0, timerId = 0, audioEl = null, prevFocus = null, activeFinishCb = null;

  function stopAudio() {
    if (audioEl) {
      try { audioEl.pause(); audioEl.src = ''; } catch (_) {}
      audioEl = null;
    }
  }

  function showPlate(idx) {
    if (!active) return;
    if (idx >= PROLOGUE_PLATES.length) { finish(false); return; }
    plateIdx = idx;
    const plate = PROLOGUE_PLATES[idx];
    const isReduced = reducedMotion || Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    el.dataset.reduced = String(isReduced);

    refs.imgs.forEach((im, i) => {
      const on = i === idx;
      if ((on || i === idx + 1) && !im.getAttribute('src') && im.dataset.src) im.src = im.dataset.src;
      im.dataset.active = String(on);
      if (on && !isReduced) {
        im.style.transition = 'opacity 540ms ease';
        im.style.transform = plate.kbFrom;
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (!active || plateIdx !== idx) return;
            im.style.transition = `opacity 540ms ease, transform ${plate.durationSec}s linear`;
            im.style.transform = plate.kbTo;
          });
        }
      }
    });
    refs.dots.forEach((d, i) => { d.dataset.on = String(i <= idx); });
    if (refs.act) refs.act.textContent = plate.act;
    if (refs.title) refs.title.textContent = plate.title;
    if (refs.count) refs.count.textContent = `${idx + 1}/${PROLOGUE_PLATES.length}`;
    if (refs.spk) refs.spk.textContent = plate.speaker;
    if (refs.txt) {
      const lines = paginateSubtitleLines(plate.caption, 40, 2)[0] || [plate.caption];
      refs.txt.innerHTML = lines.join('<br/>');
    }

    stopAudio();
    if (typeof onPlayVo === 'function') {
      try { onPlayVo(plate); } catch (_) {}
    } else if (typeof Audio !== 'undefined') {
      try {
        audioEl = new Audio(plate.voPath);
        audioEl.volume = 0.92;
        audioEl.play().catch(() => {});
      } catch (_) {}
    }

    if (timerId) clearTimeout(timerId);
    timerId = setTimeout(() => showPlate(idx + 1), Math.round(plate.durationSec * 1000));
  }

  function finish(skipped = false) {
    if (!active && finished) return;
    active = false;
    if (finished) return;
    finished = true;
    if (timerId) { clearTimeout(timerId); timerId = 0; }
    stopAudio();
    el.dataset.open = 'false';
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true);
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected !== false) {
      try { prevFocus.focus({ preventScroll: true }); } catch (_) {}
    }
    const cb = activeFinishCb;
    activeFinishCb = null;
    if (typeof onFinish === 'function') { try { onFinish({ skipped }); } catch (_) {} }
    if (typeof cb === 'function' && cb !== onFinish) { try { cb({ skipped }); } catch (_) {} }
  }

  const onKeyDown = (ev) => {
    if (!active) return;
    if (ev.code === 'Space' || ev.code === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      finish(true);
    } else if (ev.code === 'Enter') {
      ev.preventDefault(); ev.stopPropagation();
      showPlate(plateIdx + 1);
    }
  };

  refs.nextBtn?.addEventListener('click', () => showPlate(plateIdx + 1));
  refs.skipBtn?.addEventListener('click', () => finish(true));
  el.querySelector('.ir-v16-story-stage')?.addEventListener('click', () => showPlate(plateIdx + 1));

  return {
    playPrologue(cb = null) {
      activeFinishCb = typeof cb === 'function' ? cb : null;
      finished = false;
      active = true;
      prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
      el.dataset.open = 'true';
      if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true);
      try { onStart(); } catch (_) {}
      showPlate(0);
      refs.nextBtn?.focus?.({ preventScroll: true });
    },
    skip: () => finish(true),
    isActive: () => active,
    destroy() {
      if (timerId) { clearTimeout(timerId); timerId = 0; }
      stopAudio();
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true);
      active = false;
      el.remove();
    },
  };
}
