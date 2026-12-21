// Ironreef v8.0: Clean Edge-Anchored Diegetic Bathysphere HUD (Plate 01 Design).
// Strictly inside #hud-safezone (32:9 centered 16:9 clamp), zero emojis, tabular-nums,
// full readable Act/Mission objective card, Voiced Character Portrait Comms Banner,
// Locomotion Stance badge (WALKING / SWIMMING / ANCHORED), Weapon Thermal Heat Gauge ([R] VENT),
// and Depth / Pressure Rating indicator.

export const V8_HUD_STYLE_ID = 'ironreef-v8-hud-styles';

const HUD_CSS = `
.ir-v8-hud { position:fixed; top:0; bottom:0; left:50%; transform:translateX(-50%); width:min(100vw,calc(100vh * 16 / 9)); pointer-events:none; z-index:46; font-family:'Chakra Petch',system-ui,sans-serif; color:#F2EFE9; display:none; }
.ir-v8-hud[data-safezone="true"] { position:absolute; inset:0; left:0; transform:none; width:100%; height:100%; }
.ir-v8-hud[data-visible="true"] { display:block; }
.ir-v8-obj { position:absolute; top:14px; left:18px; max-width:min(360px,28%); padding:10px 14px; background:rgba(8,17,30,0.90); border:1px solid rgba(34,211,238,0.40); border-left:3px solid #F59E0B; clip-path:polygon(0% 0%,calc(100% - 10px) 0%,100% 10px,100% 100%,10px 100%,0% calc(100% - 10px)); }
.ir-v8-obj-act { font-family:'Orbitron',sans-serif; font-size:11.5px; font-weight:800; letter-spacing:0.09em; color:#FDE68A; }
.ir-v8-obj-step { font-size:12.5px; font-weight:600; color:#F8FAFC; margin-top:3px; line-height:1.25; }
.ir-v8-obj-dist { font-size:12px; color:#67E8F9; font-variant-numeric:tabular-nums; margin-top:3px; }
.ir-v8-comms { position:absolute; top:56px; right:18px; width:min(360px,26.5%); display:none; align-items:flex-start; gap:10px; padding:9px 12px; background:rgba(8,17,30,0.92); border:1px solid rgba(34,211,238,0.46); border-right:3px solid #22D3EE; clip-path:polygon(10px 0%,100% 0%,100% calc(100% - 10px),calc(100% - 10px) 100%,0% 100%,0% 10px); }
.ir-v8-comms[data-active="true"] { display:flex; }
.ir-v8-comms-img { width:52px; height:52px; border-radius:2px; object-fit:cover; border:1px solid rgba(34,211,238,0.5); flex-shrink:0; background:#0B1826; }
.ir-v8-comms-body { flex:1; min-width:0; }
.ir-v8-comms-spk { font-family:'Orbitron',sans-serif; font-size:11.5px; font-weight:800; letter-spacing:0.10em; color:#22D3EE; }
.ir-v8-comms-wave { height:5px; margin:2px 0 4px; background:repeating-linear-gradient(90deg,rgba(34,211,238,0.85) 0px,rgba(34,211,238,0.85) 2px,transparent 2px,transparent 5px); opacity:0.65; animation:irV8Wave 0.6s linear infinite; }
.ir-v8-comms-txt { font-size:12px; line-height:1.3; color:#F2EFE9; }
@keyframes irV8Wave { from { background-position-x:0; } to { background-position-x:10px; } }
.ir-v8-stance { position:absolute; bottom:94px; left:20px; padding:3px 10px; background:rgba(8,17,30,0.90); border:1px solid rgba(34,211,238,0.48); font-family:'Orbitron',sans-serif; font-size:11.5px; font-weight:800; letter-spacing:0.11em; color:#67E8F9; }
.ir-v8-stance[data-mode="walking"] { border-color:#F59E0B; color:#FDE68A; }
.ir-v8-stance[data-mode="anchored"] { border-color:#5EEAD4; color:#5EEAD4; }
.ir-v8-heat-box { position:absolute; bottom:96px; right:18px; width:284px; padding:7px 10px; background:rgba(8,17,30,0.90); border:1px solid rgba(34,211,238,0.40); }
.ir-v8-heat-row { display:flex; justify-content:space-between; align-items:center; font-family:'Orbitron',sans-serif; font-size:11.5px; font-weight:700; letter-spacing:0.05em; margin-bottom:4px; }
.ir-v8-heat-track { height:6px; background:rgba(15,23,42,0.92); overflow:hidden; }
.ir-v8-heat-fill { height:100%; width:0%; background:linear-gradient(90deg,#22D3EE 0%,#F59E0B 68%,#F43F5E 100%); transition:width 60ms linear; }
.ir-v8-keys { position:absolute; bottom:8px; left:50%; transform:translateX(-50%); padding:3px 12px; border-radius:999px; background:rgba(4,12,24,0.82); border:1px solid rgba(34,211,238,0.32); font-family:'Orbitron',sans-serif; font-size:11.5px; letter-spacing:0.08em; color:#E2F1F8; white-space:nowrap; }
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
    <div class="ir-v8-obj" id="ir-v8-obj">
      <div class="ir-v8-obj-act" id="ir-v8-obj-act">ACT I · M1 · FIRST LIGHT</div>
      <div class="ir-v8-obj-step" id="ir-v8-obj-step">Ping Active Sonar [Q] to scan the reef basin</div>
      <div class="ir-v8-obj-dist" id="ir-v8-obj-dist">OUTPOST SOLIS · 88M</div>
    </div>
    <div class="ir-v8-comms" id="ir-v8-comms" data-active="false">
      <img class="ir-v8-comms-img" id="ir-v8-comms-img" src="./assets/portraits/char_vane.png" alt="Speaker" />
      <div class="ir-v8-comms-body">
        <div class="ir-v8-comms-spk" id="ir-v8-comms-spk">HANDLER VANE</div>
        <div class="ir-v8-comms-wave" aria-hidden="true"></div>
        <div class="ir-v8-comms-txt" id="ir-v8-comms-txt"></div>
      </div>
    </div>
    <div class="ir-v8-stance" id="ir-v8-stance" data-mode="swimming">SWIMMING</div>
    <div class="ir-v8-heat-box" id="ir-v8-heat-box">
      <div class="ir-v8-heat-row">
        <span id="ir-v8-weapon-name" style="color:#E2F1F8;">TWIN AUTOCANNON</span>
        <span id="ir-v8-vent-cue" style="color:#FBBF24;">[R] VENT</span>
      </div>
      <div class="ir-v8-heat-track"><div class="ir-v8-heat-fill" id="ir-v8-heat-fill"></div></div>
    </div>
    <div class="ir-v8-keys">[M] MAP &middot; [J] JOURNAL &middot; [R] VENT &middot; [C] ANCHOR</div>
  `;
  mountEl.appendChild(el);

  let commsRemSec = 0;
  let lastTickMs = 0;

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
    showComms({ speaker = 'HANDLER VANE', text = '', portraitUrl = './assets/portraits/char_vane.png', accentHex = '#22D3EE', durationSec = 5.4 } = {}) {
      const box = el.querySelector('#ir-v8-comms');
      const img = el.querySelector('#ir-v8-comms-img');
      const spk = el.querySelector('#ir-v8-comms-spk');
      const txt = el.querySelector('#ir-v8-comms-txt');
      if (!box || !text) return;
      if (img) img.src = portraitUrl || './assets/portraits/char_vane.png';
      if (spk) { spk.textContent = speaker; spk.style.color = accentHex || '#22D3EE'; }
      if (txt) txt.textContent = text;
      box.style.borderRightColor = accentHex || '#22D3EE';
      box.dataset.active = 'true';
      commsRemSec = durationSec;
    },
    update({ guidance = null, player = null, weaponLabel = 'TWIN AUTOCANNON', showObjective = true } = {}) {
      const obj = el.querySelector('#ir-v8-obj');
      if (obj) obj.style.display = showObjective && guidance ? 'block' : 'none';
      if (guidance) {
        const actEl = el.querySelector('#ir-v8-obj-act');
        const stepEl = el.querySelector('#ir-v8-obj-step');
        const distEl = el.querySelector('#ir-v8-obj-dist');
        if (actEl) actEl.textContent = `${guidance.chapterCode || 'MISSION'} · ${(guidance.chapterTitle || '').toUpperCase()}`;
        if (stepEl) stepEl.textContent = guidance.shortLabel || '';
        const dVert = Math.round(guidance.verticalDeltaM || 0);
        const dirTag = dVert < -8 ? `▼ ${Math.abs(dVert)}M` : dVert > 8 ? `▲ ${dVert}M` : 'LEVEL';
        if (distEl) distEl.textContent = `${Math.round(guidance.distanceM || 0)}M · ${dirTag}`;
      }
      if (player) {
        const stEl = el.querySelector('#ir-v8-stance');
        if (stEl) {
          const mode = player.magLocked ? 'anchored' : player.locomotionMode === 'seafloor_walk' ? 'walking' : 'swimming';
          stEl.dataset.mode = mode;
          stEl.textContent = mode === 'anchored' ? 'ANCHORED' : mode === 'walking' ? 'WALKING' : 'SWIMMING';
        }
        const heat = Math.max(0, Math.min(100, Number(player.weaponHeat) || 0));
        const fill = el.querySelector('#ir-v8-heat-fill');
        const wName = el.querySelector('#ir-v8-weapon-name');
        const vent = el.querySelector('#ir-v8-vent-cue');
        if (fill) fill.style.width = `${Math.round(heat)}%`;
        if (wName) wName.textContent = weaponLabel;
        if (vent) {
          vent.textContent = player.overheatedTimer > 0 ? 'OVERHEAT · [R]' : heat >= 60 ? '[R] VENT!' : '[R] VENT';
          vent.style.color = player.overheatedTimer > 0 ? '#FDA4AF' : heat >= 60 ? '#FDE68A' : '#A5D8E6';
        }
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const dt = lastTickMs > 0 ? Math.min(0.25, (now - lastTickMs) / 1000) : 0.016;
      lastTickMs = now;
      if (commsRemSec > 0) {
        commsRemSec = Math.max(0, commsRemSec - dt);
        if (commsRemSec <= 0) {
          const box = el.querySelector('#ir-v8-comms');
          if (box) box.dataset.active = 'false';
        }
      }
    },
    destroy() {
      el.remove();
    },
  };
}
