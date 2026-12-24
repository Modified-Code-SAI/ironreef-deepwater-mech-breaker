// Ironreef v8.0: Clean Edge-Anchored Diegetic Bathysphere HUD (Plate 01 Design).
// Strictly inside #hud-safezone (32:9 centered 16:9 clamp), zero emojis, tabular-nums,
// full readable Act/Mission objective card, Voiced Character Portrait Comms Banner,
// Locomotion Stance badge (WALKING / SWIMMING / ANCHORED), Weapon Thermal Heat Gauge ([R] VENT),
// and Depth / Pressure Rating indicator.

import { evaluateDepthEnvelope, getNextSuitPressureSpec, getSuitPressureSpec } from '../sim/v11_abyss_and_suit.mjs';

export const V8_HUD_STYLE_ID = 'ironreef-v8-hud-styles';

const HUD_CSS = `
.ir-v8-hud { --ir-primary:#22D3EE; --ir-accent:#F59E0B; --ir-danger:#EF4444; --ir-safe:#5EEAD4; position:fixed; top:0; bottom:0; left:50%; transform:translateX(-50%) scale(var(--ir-hud-scale,1)); width:min(100vw,calc(100vh * 16 / 9)); pointer-events:none; z-index:46; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; display:none; }
.ir-v8-hud[data-safezone="true"] { position:absolute; inset:0; left:0; transform:scale(var(--ir-hud-scale,1)); transform-origin:center center; width:100%; height:100%; }
.ir-v8-hud[data-visible="true"] { display:block; }
.ir-v8-obj { position:absolute; top:14px; left:18px; max-width:min(360px,28%); padding:10px 14px; background:rgba(8,17,30,0.90); border:1px solid rgba(34,211,238,0.40); border-left:3px solid #F59E0B; clip-path:polygon(0% 0%,calc(100% - 10px) 0%,100% 10px,100% 100%,10px 100%,0% calc(100% - 10px)); }
.ir-v8-obj-act { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.08em; color:#FDE68A; }
.ir-v8-obj-step { font-size:13px; font-weight:700; color:#F8FAFC; margin-top:3px; line-height:1.25; }
.ir-v8-obj-hint { font-size:12px; color:#CBD5E1; margin-top:2px; line-height:1.22; }
.ir-v8-obj-warn { font-size:12px; font-weight:700; color:#FDE68A; margin-top:4px; }
.ir-v8-obj-dist { font-size:12px; color:#67E8F9; font-variant-numeric:tabular-nums; margin-top:3px; }
.ir-v8-comms { position:absolute; top:56px; right:18px; width:min(360px,26.5%); display:none; align-items:flex-start; gap:10px; padding:9px 12px; background:rgba(8,17,30,0.92); border:1px solid rgba(34,211,238,0.46); border-right:3px solid #22D3EE; clip-path:polygon(10px 0%,100% 0%,100% calc(100% - 10px),calc(100% - 10px) 100%,0% 100%,0% 10px); }
.ir-v8-comms[data-active="true"] { display:flex; }
.ir-v8-comms-img { width:52px; height:52px; border-radius:2px; object-fit:cover; border:1px solid rgba(34,211,238,0.5); flex-shrink:0; background:#0B1826; }
.ir-v8-comms-body { flex:1; min-width:0; }
.ir-v8-comms-spk { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.09em; color:#22D3EE; }
.ir-v8-comms-wave { height:5px; margin:2px 0 4px; background:repeating-linear-gradient(90deg,rgba(34,211,238,0.85) 0px,rgba(34,211,238,0.85) 2px,transparent 2px,transparent 5px); opacity:0.65; animation:irV8Wave 0.6s linear infinite; }
.ir-v8-comms-txt { font-size:12.5px; line-height:1.3; color:#F2EFE9; }
@keyframes irV8Wave { from { background-position-x:0; } to { background-position-x:10px; } }
.ir-v8-stance { position:absolute; bottom:94px; left:18px; padding:3px 10px; background:rgba(8,17,30,0.92); border:1px solid rgba(34,211,238,0.48); border-left:3px solid #22D3EE; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.10em; color:#67E8F9; clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%); }
.ir-v8-stance[data-mode="walking"] { border-color:#F59E0B; border-left-color:#F59E0B; color:#FDE68A; }
.ir-v8-stance[data-mode="anchored"] { border-color:#5EEAD4; border-left-color:#5EEAD4; color:#5EEAD4; }
.ir-v8-suit-pill { position:absolute; bottom:126px; left:18px; padding:3px 10px; background:rgba(8,17,30,0.92); border:1px solid rgba(34,211,238,0.42); border-left:3px solid #38BDF8; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.08em; color:#BAE6FD; font-variant-numeric:tabular-nums; clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%); }
.ir-v8-suit-pill[data-upgrade="true"] { border-color:rgba(245,158,11,0.75); border-left-color:#F59E0B; color:#FDE68A; }
.ir-v8-depth-warn { position:absolute; top:58px; left:50%; transform:translateX(-50%); display:none; padding:6px 16px; background:rgba(12,18,30,0.94); border:1px solid #F59E0B; border-top:3px solid #F59E0B; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.08em; color:#FDE68A; font-variant-numeric:tabular-nums; white-space:nowrap; clip-path:polygon(8px 0,calc(100% - 8px) 0,100% 50%,calc(100% - 8px) 100%,8px 100%,0 50%); }
.ir-v8-depth-warn[data-zone="caution"] { display:block; }
.ir-v8-depth-warn[data-zone="crush"] { display:block; border-color:#EF4444; border-top-color:#EF4444; color:#FECACA; animation:irV8CrushPulse 0.7s ease-in-out infinite alternate; }
@keyframes irV8CrushPulse { from { opacity:0.86; } to { opacity:1; box-shadow:0 0 18px rgba(239,68,68,0.45); } }
.ir-v8-heat-box { position:absolute; bottom:66px; right:18px; width:277px; box-sizing:border-box; padding:6px 10px 7px; background:rgba(8,17,30,0.92); border:1px solid rgba(34,211,238,0.40); clip-path:polygon(0 0,calc(100% - 9px) 0,100% 9px,100% 100%,9px 100%,0 calc(100% - 9px)); }
.ir-v8-heat-row { display:flex; justify-content:space-between; align-items:center; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.04em; margin-bottom:4px; }
.ir-v8-heat-track { position:relative; height:7px; background:rgba(13,10,18,0.92); border:1px solid rgba(242,239,233,0.18); overflow:hidden; }
.ir-v8-heat-fill { height:100%; width:0%; background:linear-gradient(90deg,#22D3EE 0%,#F59E0B 66%,#F43F5E 100%); transition:width 60ms linear; }
.ir-v8-heat-track::after { content:''; position:absolute; inset:0; background:repeating-linear-gradient(90deg,transparent 0 24%,rgba(13,10,18,0.65) 24% 25%); pointer-events:none; }
.ir-v8-keys { position:absolute; bottom:8px; left:50%; transform:translateX(-50%); padding:3px 12px; border-radius:3px; background:rgba(4,12,24,0.74); border:1px solid rgba(34,211,238,0.22); font-family:'Orbitron',sans-serif; font-size:12px; letter-spacing:0.05em; color:rgba(226,241,248,0.82); white-space:nowrap; transition:opacity 420ms ease-out; }
.ir-v8-keys[data-idle="true"] { opacity:0.55; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V8_HUD_STYLE_ID);
  if (!s) {
    s = document.createElement('style');
    s.id = V8_HUD_STYLE_ID;
    document.head.appendChild(s);
  }
  s.textContent = HUD_CSS;
}

export function createV8DiegeticHud({ mountEl = null } = {}) {
  if (typeof document === 'undefined' || !mountEl) {
    return { setVisible: () => {}, update: () => {}, showComms: () => {}, destroy: () => {} };
  }
  injectStyle();
  const el = document.createElement('div');
  el.className = 'ir-v8-hud';
  el.id = 'ir-v8-diegetic-hud';
  el.dataset.visible = 'false';
  el.dataset.safezone = String(mountEl.id === 'hud-safezone');
  el.innerHTML = `
    <div class="ir-v8-obj" id="ir-v8-obj" aria-live="polite">
      <div class="ir-v8-obj-act" id="ir-v8-obj-act">ACT I · M1 · FIRST LIGHT</div>
      <div class="ir-v8-obj-step" id="ir-v8-obj-step">Press [Q] to Ping Sonar</div>
      <div class="ir-v8-obj-hint" id="ir-v8-obj-hint">Follow the Gold Star &amp; Sonar Trail</div>
      <div class="ir-v8-obj-warn" id="ir-v8-obj-warn" style="display:none;"></div>
      <div class="ir-v8-obj-dist" id="ir-v8-obj-dist">OUTPOST SOLIS · 88M</div>
    </div>
    <div class="ir-v8-comms" id="ir-v8-comms" data-active="false" role="status" aria-live="polite">
      <img class="ir-v8-comms-img" id="ir-v8-comms-img" src="./assets/portraits/char_vane.png" alt="Speaker" />
      <div class="ir-v8-comms-body">
        <div class="ir-v8-comms-spk" id="ir-v8-comms-spk">HANDLER VANE</div>
        <div class="ir-v8-comms-wave" aria-hidden="true"></div>
        <div class="ir-v8-comms-txt" id="ir-v8-comms-txt"></div>
      </div>
    </div>
    <div class="ir-v8-depth-warn" id="ir-v8-depth-warn" data-zone="safe" role="alert"></div>
    <div class="ir-v8-suit-pill" id="ir-v8-suit-pill" data-upgrade="false">MK I &middot; MAX 350M</div>
    <div class="ir-v8-stance" id="ir-v8-stance" data-mode="swimming">SWIMMING</div>
    <div class="ir-v8-heat-box" id="ir-v8-heat-box">
      <div class="ir-v8-heat-row">
        <span id="ir-v8-weapon-name" style="color:#E2F1F8;">TWIN AUTOCANNON</span>
        <span id="ir-v8-vent-cue" style="color:#FBBF24;">[R] VENT</span>
      </div>
      <div class="ir-v8-heat-track"><div class="ir-v8-heat-fill" id="ir-v8-heat-fill"></div></div>
    </div>
    <div class="ir-v8-keys">[M] MAP &middot; [I] SUIT &middot; [K] REWARDS &middot; [Q] SONAR</div>
  `;
  mountEl.appendChild(el);

  let commsRemSec = 0;
  let lastTickMs = 0;
  let idleHintTimer = 0;
  // Cache queried DOM nodes once (zero per-frame querySelector overhead!)
  const refs = {
    obj: el.querySelector('#ir-v8-obj'),
    actEl: el.querySelector('#ir-v8-obj-act'),
    stepEl: el.querySelector('#ir-v8-obj-step'),
    hintEl: el.querySelector('#ir-v8-obj-hint'),
    warnEl: el.querySelector('#ir-v8-obj-warn'),
    distEl: el.querySelector('#ir-v8-obj-dist'),
    commsBox: el.querySelector('#ir-v8-comms'),
    commsImg: el.querySelector('#ir-v8-comms-img'),
    commsSpk: el.querySelector('#ir-v8-comms-spk'),
    commsTxt: el.querySelector('#ir-v8-comms-txt'),
    stanceEl: el.querySelector('#ir-v8-stance'),
    suitPill: el.querySelector('#ir-v8-suit-pill'),
    depthWarn: el.querySelector('#ir-v8-depth-warn'),
    heatFill: el.querySelector('#ir-v8-heat-fill'),
    wName: el.querySelector('#ir-v8-weapon-name'),
    ventCue: el.querySelector('#ir-v8-vent-cue'),
    keysPill: el.querySelector('.ir-v8-keys'),
  };
  let lastObjKey = '';

  return {
    setVisible(vis) {
      el.dataset.visible = String(Boolean(vis));
    },
    ensureMountedIn(targetEl) {
      if (targetEl && el.parentElement !== targetEl) {
        targetEl.appendChild(el);
        el.dataset.safezone = String(targetEl.id === 'hud-safezone');
      }
    },
    wakeHint() {
      idleHintTimer = 0;
      if (refs.keysPill) refs.keysPill.dataset.idle = 'false';
    },
    showComms({ speaker = 'HANDLER VANE', text = '', portraitUrl = './assets/portraits/char_vane.png', accentHex = '#22D3EE', durationSec = 5.4 } = {}) {
      if (!refs.commsBox || !text) return;
      if (refs.commsImg) refs.commsImg.src = portraitUrl || './assets/portraits/char_vane.png';
      if (refs.commsSpk) { refs.commsSpk.textContent = speaker; refs.commsSpk.style.color = accentHex || '#22D3EE'; }
      if (refs.commsTxt) refs.commsTxt.textContent = text;
      refs.commsBox.style.borderRightColor = accentHex || '#22D3EE';
      refs.commsBox.dataset.active = 'true';
      if (typeof document !== 'undefined' && document.body?.dataset) document.body.dataset.v8CommsActive = 'true';
      commsRemSec = durationSec;
    },
    update({ guidance = null, player = null, weaponLabel = 'TWIN AUTOCANNON', showObjective = true, keyLabels = null, salvageBank = 0, riftState = null } = {}) {
      if (keyLabels && refs.keysPill) {
        const nextK = `[${keyLabels.map || 'M'}] MAP · [U] SKILLS · [I] SUIT · [K] REWARDS`;
        if (refs.keysPill.textContent !== nextK) refs.keysPill.textContent = nextK;
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dt = lastTickMs > 0 ? Math.min(0.25, (now - lastTickMs) / 1000) : 0.016;
      lastTickMs = now;
      idleHintTimer += dt;
      if (refs.keysPill) refs.keysPill.dataset.idle = String(idleHintTimer > 4.5);

      const bossOpen = typeof document !== 'undefined' && document.body?.dataset?.v15BossOpen === 'true';
      const bossName = typeof document !== 'undefined' ? (document.body?.dataset?.v15BossName || 'APEX LEVIATHAN') : 'APEX LEVIATHAN';
      const activeObj = riftState?.riftActive
        ? { badge: `ABYSSAL RIFT · FLOOR ${riftState.riftFloor || 1}`, title: 'COMBAT TRIAL', plainAction: `Eliminate Rift Hostiles (${riftState.riftKills || 0}/${riftState.riftGoalKills || 3})`, howToHint: 'Clear all guardians to descend deeper', distanceM: Math.ceil(riftState.riftTimerSec || 0), depthCue: 'RIFT ACTIVE', isCombat: true }
        : bossOpen
          ? { badge: 'APEX ENCOUNTER · ACTIVE', title: bossName, plainAction: 'Break Stagger Bar, then Rip [RMB]', howToHint: 'Parry [X] gold telegraphs · Vent [R] heat', distanceM: Math.round(player?.depthM || 0), depthCue: 'BOSS ARENA', isCombat: true }
          : guidance;

      if (refs.obj) refs.obj.style.display = showObjective && activeObj ? 'block' : 'none';
      if (activeObj) {
        const dVert = Math.round(activeObj.verticalDeltaM || 0);
        const dirTag = dVert < -8 ? `▼ ${Math.abs(dVert)}M` : dVert > 8 ? `▲ ${dVert}M` : 'LEVEL';
        const distM = Math.round(activeObj.distanceM || 0);
        const stepTxt = activeObj.plainAction || activeObj.shortLabel || '';
        const hintTxt = activeObj.howToHint || '';
        const warnTxt = activeObj.suitWarning || '';
        const distStr = activeObj.isCombat ? (riftState?.riftActive ? `${distM}S REMAINING · ${activeObj.depthCue}` : `DEPTH -${distM}M · ${activeObj.depthCue}`) : `${distM}M · ${activeObj.depthCue || dirTag}`;
        const objKey = `${activeObj.chapterCode || activeObj.badge}|${activeObj.title || ''}|${stepTxt}|${distStr}|${warnTxt}`;
        if (objKey !== lastObjKey) {
          lastObjKey = objKey;
          if (refs.actEl) refs.actEl.textContent = `${activeObj.badge || activeObj.chapterCode || 'MISSION'} · ${(activeObj.title || activeObj.chapterTitle || '').toUpperCase()}`;
          if (refs.stepEl) refs.stepEl.textContent = stepTxt;
          if (refs.hintEl) refs.hintEl.textContent = hintTxt;
          if (refs.warnEl) {
            refs.warnEl.style.display = warnTxt ? 'block' : 'none';
            refs.warnEl.textContent = warnTxt;
          }
          if (refs.distEl) refs.distEl.textContent = distStr;
        }
      }
      if (player) {
        if (refs.stanceEl) {
          const mode = player.magLocked ? 'anchored' : player.locomotionMode === 'seafloor_walk' ? 'walking' : 'swimming';
          if (refs.stanceEl.dataset.mode !== mode) {
            refs.stanceEl.dataset.mode = mode;
            refs.stanceEl.textContent = mode === 'anchored' ? 'ANCHORED' : mode === 'walking' ? 'WALKING' : 'SWIMMING';
          }
        }
        const suitTier = Math.max(1, Math.min(5, Math.floor(Number(player.suitPressureTier) || 1)));
        const spec = getSuitPressureSpec(suitTier);
        const ratedM = Math.round(Number(player.effectiveRatedDepthM) || Number(player._openWorldRatedDepthM) || spec.ratedDepthM || 350);
        const nextSpec = getNextSuitPressureSpec(suitTier);
        const canUp = Boolean(nextSpec && (Number(salvageBank) || 0) >= nextSpec.cost);
        if (refs.suitPill) {
          const roman = ['I', 'II', 'III', 'IV', 'V'][suitTier - 1] || String(suitTier);
          const pillTxt = canUp ? `MK ${roman} · MAX ${ratedM}M · UPGRADE READY` : `MK ${roman} · MAX ${ratedM}M`;
          if (refs.suitPill.textContent !== pillTxt) refs.suitPill.textContent = pillTxt;
          refs.suitPill.dataset.upgrade = String(canUp);
        }
        if (refs.depthWarn) {
          const env = evaluateDepthEnvelope(player.depthM || 0, ratedM);
          const z = env.zone || 'safe';
          if (refs.depthWarn.dataset.zone !== z) refs.depthWarn.dataset.zone = z;
          if (z !== 'safe') {
            const dInt = Math.round(Number(player.depthM) || 0);
            const msg = z === 'crush'
              ? `CRUSH DEPTH (-${dInt}M / ${ratedM}M) — ASCEND OR UPGRADE SUIT`
              : `PRESSURE LIMIT (-${dInt}M / ${ratedM}M) — UPGRADE SUIT IN HANGAR`;
            if (refs.depthWarn.textContent !== msg) refs.depthWarn.textContent = msg;
          }
        }
        const heat = Math.max(0, Math.min(100, Number(player.weaponHeat) || 0));
        if (refs.heatFill) refs.heatFill.style.width = `${Math.round(heat)}%`;
        if (refs.wName && refs.wName.textContent !== weaponLabel) refs.wName.textContent = weaponLabel;
        if (refs.ventCue) {
          const cueTxt = player.overheatedTimer > 0 ? 'OVERHEAT · [R]' : heat >= 60 ? '[R] VENT!' : '[R] VENT';
          if (refs.ventCue.textContent !== cueTxt) refs.ventCue.textContent = cueTxt;
          refs.ventCue.style.color = player.overheatedTimer > 0 ? '#FDA4AF' : heat >= 60 ? '#FDE68A' : '#A5D8E6';
        }
        if (heat > 15 || player.magLocked) idleHintTimer = 0;
      }
      if (commsRemSec > 0) {
        commsRemSec = Math.max(0, commsRemSec - dt);
        if (commsRemSec <= 0 && refs.commsBox) {
          refs.commsBox.dataset.active = 'false';
          if (typeof document !== 'undefined' && document.body?.dataset) document.body.dataset.v8CommsActive = 'false';
        }
      }
    },
    destroy() {
      el.remove();
    },
  };
}
