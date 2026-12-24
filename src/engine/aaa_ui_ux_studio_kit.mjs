/**
 * AAA Game UI/UX, Live-3D Menu Flow, Chamfered Genre Gauges & Contextual Prompt Kit (v12.0).
 * Theme tokens, vector icons, CSS builder, and micro-synth extracted to `./aaa_ui_ux_themes.mjs`.
 */

import {
  AAA_SVG_ICONS,
  GENRE_THEMES,
  buildAAAStudioUiCss,
  createUiMicroSynth,
  stripEmojis,
} from './aaa_ui_ux_themes.mjs';

export { AAA_SVG_ICONS };

export function createAAAStudioUISystem({
  theme = 'anime_kinetic',
  gameTitle = 'Z-SPARKING ARENA',
  tagline = 'HIGH-SPEED 3D AERIAL COMBAT',
  roster = [
    { id: 'hero_1', name: 'KAKAROT', portraitUrl: './assets/ui/portrait_hero.png', accent: '#f59e0b', stats: [92, 88, 95] },
  ],
  arenas = [
    { id: 'arena_1', name: 'ROCKY WASTELAND', previewUrl: './assets/references/02_environment_world_vista.png' },
  ],
  abilities = [
    { key: 'LMB', icon: 'strike', cooldownMax: 0 },
    { key: 'Q', icon: 'beam', cooldownMax: 4 },
    { key: 'SHIFT', icon: 'flight', cooldownMax: 2 },
    { key: 'F', icon: 'aura', cooldownMax: 12 },
  ],
  controlsReference = [
    ['Move / Ascend / Dive', 'WASD + Space / Ctrl'],
    ['Z-Burst Homing Dash', 'Shift'],
    ['Melee Rush / Ki Blast', 'LMB / RMB'],
    ['Signature Beam / Vanish', 'Q / E'],
    ['Transform / Charge Ki', 'F / Hold C'],
  ],
  enableOnlineMultiplayer = false,
  onStartMatch = () => {},
  onCharacterPreviewChange = () => {},
  onArenaPreviewChange = () => {},
  onHostOnlineRoom = async () => 'DBZ4',
  onJoinOnlineRoom = async () => true,
  onQualityChange = () => {},
  onVolumeChange = () => {},
} = {}) {
  const cfg = GENRE_THEMES[theme] || GENRE_THEMES.anime_kinetic;
  const sfx = createUiMicroSynth();
  let selectedCharIdx = 0;
  let selectedArenaIdx = 0;
  let showTelemetry = false;
  let state = 'TITLE'; // TITLE | SELECT | ONLINE | PLAYING | PAUSED

  const style = document.createElement('style');
  style.textContent = buildAAAStudioUiCss(cfg);
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'aaa-ui-layer';

  const hud = document.createElement('div');
  hud.id = 'aaa-live-hud';
  hud.style.display = 'none';
  const hero0 = roster[0] || { name: 'HERO', portraitUrl: '' };
  const rival0 = roster[1] || roster[0] || { name: 'RIVAL', portraitUrl: '' };
  hud.innerHTML = `
    <div class="aaa-hud-fighter">
      <div class="aaa-hud-avatar"><img id="aaa-p1-img" src="${hero0.portraitUrl}" alt="" /></div>
      <div class="aaa-hud-gauges">
        <div class="aaa-hud-name"><span id="aaa-p1-name">${stripEmojis(hero0.name).slice(0, 12)}</span><span id="aaa-net-pill" style="font-size:12px;color:#38bdf8;"></span></div>
        <div class="aaa-bar-shell"><div class="aaa-bar-trail" id="aaa-p1-trail"></div><div class="aaa-bar-hp" id="aaa-p1-hp"></div></div>
        <div class="aaa-ki-shell"><div class="aaa-bar-ki" id="aaa-p1-ki"></div></div>
      </div>
    </div>
    <div class="aaa-hud-rival" id="aaa-rival-hud">
      <div class="aaa-hud-avatar" style="border-color:${cfg.secondaryAccent};"><img id="aaa-p2-img" src="${rival0.portraitUrl}" alt="" /></div>
      <div class="aaa-hud-gauges">
        <div class="aaa-hud-name"><span id="aaa-p2-name">${stripEmojis(rival0.name).slice(0, 12)}</span></div>
        <div class="aaa-bar-shell"><div class="aaa-bar-trail" id="aaa-p2-trail"></div><div class="aaa-bar-hp" id="aaa-p2-hp"></div></div>
        <div class="aaa-ki-shell"><div class="aaa-bar-ki" id="aaa-p2-ki"></div></div>
      </div>
    </div>
    <div class="aaa-reticle" id="aaa-lock-reticle">${AAA_SVG_ICONS.reticle}</div>
    <div class="aaa-ctx-prompt" id="aaa-ctx-prompt"></div>
    <div class="aaa-skill-cluster">
      ${abilities.slice(0, 4).map((ab, idx) => `
        <div class="aaa-skill-icon">
          ${AAA_SVG_ICONS[ab.icon] || AAA_SVG_ICONS.strike}
          <span class="aaa-keycap">${stripEmojis(ab.key).slice(0, 5)}</span>
          <div class="aaa-cd-mask" id="aaa-sk-cd-${idx}"></div>
        </div>
      `).join('')}
    </div>
    <div id="aaa-opt-telemetry" style="display:none;position:fixed;bottom:14px;left:20px;font-size:12px;color:#94a3b8;font-weight:700;">60 FPS</div>
  `;
  root.appendChild(hud);

  const titleBlade = document.createElement('div');
  titleBlade.className = 'aaa-blade-screen';
  titleBlade.innerHTML = `
    <div class="aaa-blade-col">
      <div class="aaa-kicker">${stripEmojis(tagline)}</div>
      <div class="aaa-logo">${stripEmojis(gameTitle)}</div>
      <button class="aaa-nav-btn" data-primary="true" id="aaa-go-quick"><span>QUICK BATTLE</span><span>&#9656;</span></button>
      <button class="aaa-nav-btn" id="aaa-go-select"><span>FIGHTERS &amp; STAGE</span><span>&#9656;</span></button>
      ${enableOnlineMultiplayer ? `<button class="aaa-nav-btn" id="aaa-go-online"><span>ONLINE VERSUS</span><span>&#9656;</span></button>` : ''}
      <button class="aaa-nav-btn" id="aaa-go-settings"><span>CONTROLS &amp; OPTIONS</span><span>&#9656;</span></button>
    </div>
  `;
  root.appendChild(titleBlade);

  const selectBlade = document.createElement('div');
  selectBlade.className = 'aaa-blade-screen';
  selectBlade.style.display = 'none';
  selectBlade.innerHTML = `
    <div class="aaa-blade-col">
      <div class="aaa-kicker">SELECT FIGHTER &amp; BATTLEGROUND</div>
      <div class="aaa-logo" id="aaa-sel-char-title" style="font-size:34px;margin-bottom:2px;">${stripEmojis(hero0.name)}</div>
      <div class="aaa-roster-grid" id="aaa-roster-grid">
        ${roster.map((c, idx) => `
          <div class="aaa-char-tile" data-idx="${idx}" data-active="${idx === 0}">
            <img src="${c.portraitUrl}" alt="${stripEmojis(c.name)}" />
          </div>
        `).join('')}
      </div>
      <div class="aaa-stat-bars">
        <div class="aaa-stat-row"><span>SPEED</span><div class="aaa-stat-track"><div class="aaa-stat-fill" id="aaa-st-0" style="width:${(hero0.stats?.[0] ?? 88)}%"></div></div></div>
        <div class="aaa-stat-row"><span>POWER</span><div class="aaa-stat-track"><div class="aaa-stat-fill" id="aaa-st-1" style="width:${(hero0.stats?.[1] ?? 85)}%"></div></div></div>
        <div class="aaa-stat-row"><span>ENERGY</span><div class="aaa-stat-track"><div class="aaa-stat-fill" id="aaa-st-2" style="width:${(hero0.stats?.[2] ?? 90)}%"></div></div></div>
      </div>
      <button class="aaa-nav-btn" id="aaa-cycle-arena"><span id="aaa-arena-label">STAGE: ${stripEmojis(arenas[0]?.name || 'ARENA')}</span><span>&#8635;</span></button>
      <button class="aaa-nav-btn" data-primary="true" id="aaa-launch-selected"><span>LAUNCH BATTLE</span><span>&#9656;</span></button>
      <button class="aaa-nav-btn" id="aaa-back-from-select"><span>BACK</span><span>&#8592;</span></button>
    </div>
  `;
  root.appendChild(selectBlade);

  const onlineBlade = document.createElement('div');
  onlineBlade.className = 'aaa-blade-screen';
  onlineBlade.style.display = 'none';
  onlineBlade.innerHTML = `
    <div class="aaa-blade-col">
      <div class="aaa-kicker">P2P ROLLBACK NETPLAY</div>
      <div class="aaa-logo" style="font-size:34px;">ONLINE VERSUS</div>
      <button class="aaa-nav-btn" data-primary="true" id="aaa-host-btn"><span>CREATE ROOM CODE</span><span>+</span></button>
      <div id="aaa-room-badge" style="display:none;padding:12px;background:${cfg.surfaceBg};text-align:center;font-family:${cfg.displayFont};font-size:24px;letter-spacing:0.22em;color:${cfg.primaryAccent};clip-path:${cfg.clipPlate};">----</div>
      <input class="aaa-code-input" id="aaa-join-inp" maxlength="8" placeholder="ROOM CODE" />
      <button class="aaa-nav-btn" id="aaa-join-btn"><span>JOIN OPPONENT</span><span>&#9656;</span></button>
      <button class="aaa-nav-btn" id="aaa-back-from-online"><span>BACK</span><span>&#8592;</span></button>
    </div>
  `;
  root.appendChild(onlineBlade);

  const pauseBlade = document.createElement('div');
  pauseBlade.className = 'aaa-blade-screen';
  pauseBlade.style.display = 'none';
  pauseBlade.innerHTML = `
    <div class="aaa-blade-col">
      <div class="aaa-kicker">PAUSED</div>
      <div class="aaa-logo" style="font-size:34px;">OPTIONS &amp; CONTROLS</div>
      <div class="aaa-stat-bars" style="gap:8px;padding:14px;">
        ${controlsReference.map(([act, keys]) => `
          <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;">
            <span style="color:#cbd5e1;">${stripEmojis(act)}</span>
            <span style="color:${cfg.primaryAccent};font-family:${cfg.displayFont};letter-spacing:0.06em;">${stripEmojis(keys)}</span>
          </div>
        `).join('')}
      </div>
      <button class="aaa-nav-btn" id="aaa-opt-qual"><span>QUALITY: AUTO 60 FPS</span><span>&#8635;</span></button>
      <button class="aaa-nav-btn" id="aaa-opt-fps"><span>FPS OVERLAY: OFF</span><span>&#8635;</span></button>
      <button class="aaa-nav-btn" data-primary="true" id="aaa-resume-game"><span>RESUME</span><span>&#9656;</span></button>
      <button class="aaa-nav-btn" id="aaa-quit-title"><span>MAIN MENU</span><span>&#8592;</span></button>
    </div>
  `;
  root.appendChild(pauseBlade);
  document.body.appendChild(root);

  root.querySelectorAll('button, .aaa-char-tile').forEach((el) => {
    el.addEventListener('mouseenter', () => sfx.hover());
  });

  const setScreen = (next) => {
    state = next;
    titleBlade.style.display = next === 'TITLE' ? 'flex' : 'none';
    selectBlade.style.display = next === 'SELECT' ? 'flex' : 'none';
    onlineBlade.style.display = next === 'ONLINE' ? 'flex' : 'none';
    pauseBlade.style.display = next === 'PAUSED' ? 'flex' : 'none';
    hud.style.display = (next === 'PLAYING' || next === 'PAUSED') ? 'block' : 'none';
  };

  let promptTimer = null;
  const flashContextualPrompt = (twoWordLabel, durationMs = 2100) => {
    const el = hud.querySelector('#aaa-ctx-prompt');
    if (!el) return;
    const words = stripEmojis(twoWordLabel).split(/\s+/).slice(0, 4).join(' ');
    el.textContent = words;
    el.style.opacity = '1';
    if (promptTimer) clearTimeout(promptTimer);
    promptTimer = setTimeout(() => { el.style.opacity = '0'; }, durationMs);
  };

  const launchMatch = (mode = 'vs_cpu', roomCode = '') => {
    sfx.confirm();
    const chosenChar = roster[selectedCharIdx] || hero0;
    const chosenArena = arenas[selectedArenaIdx] || arenas[0];
    hud.querySelector('#aaa-p1-name').textContent = stripEmojis(chosenChar.name).slice(0, 12);
    if (chosenChar.portraitUrl) hud.querySelector('#aaa-p1-img').src = chosenChar.portraitUrl;
    setScreen('PLAYING');
    onStartMatch({ mode, roomCode, character: chosenChar, arena: chosenArena });
  };

  titleBlade.querySelector('#aaa-go-quick').addEventListener('click', () => launchMatch('vs_cpu'));
  titleBlade.querySelector('#aaa-go-select').addEventListener('click', () => { sfx.confirm(); setScreen('SELECT'); });
  if (enableOnlineMultiplayer && titleBlade.querySelector('#aaa-go-online')) {
    titleBlade.querySelector('#aaa-go-online').addEventListener('click', () => { sfx.confirm(); setScreen('ONLINE'); });
  }
  titleBlade.querySelector('#aaa-go-settings').addEventListener('click', () => { sfx.confirm(); setScreen('PAUSED'); });

  selectBlade.querySelectorAll('.aaa-char-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      sfx.confirm();
      selectedCharIdx = Number(tile.dataset.idx) || 0;
      selectBlade.querySelectorAll('.aaa-char-tile').forEach((t) => { t.dataset.active = String(t === tile); });
      const c = roster[selectedCharIdx];
      if (c) {
        selectBlade.querySelector('#aaa-sel-char-title').textContent = stripEmojis(c.name);
        [0, 1, 2].forEach((sIdx) => {
          selectBlade.querySelector(`#aaa-st-${sIdx}`).style.width = `${c.stats?.[sIdx] ?? 85}%`;
        });
        onCharacterPreviewChange(c, selectedCharIdx);
      }
    });
  });

  selectBlade.querySelector('#aaa-cycle-arena').addEventListener('click', () => {
    sfx.confirm();
    selectedArenaIdx = (selectedArenaIdx + 1) % Math.max(arenas.length, 1);
    const ar = arenas[selectedArenaIdx];
    selectBlade.querySelector('#aaa-arena-label').textContent = `STAGE: ${stripEmojis(ar?.name || 'ARENA')}`;
    if (ar) onArenaPreviewChange(ar, selectedArenaIdx);
  });
  selectBlade.querySelector('#aaa-launch-selected').addEventListener('click', () => launchMatch('vs_cpu'));
  selectBlade.querySelector('#aaa-back-from-select').addEventListener('click', () => { sfx.back(); setScreen('TITLE'); });

  onlineBlade.querySelector('#aaa-host-btn').addEventListener('click', async () => {
    sfx.confirm();
    const code = await onHostOnlineRoom();
    const badge = onlineBlade.querySelector('#aaa-room-badge');
    badge.style.display = 'block';
    badge.textContent = `CODE: ${code}`;
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
  });
  onlineBlade.querySelector('#aaa-join-btn').addEventListener('click', async () => {
    const code = onlineBlade.querySelector('#aaa-join-inp').value.trim().toUpperCase();
    if (!code) return;
    const ok = await onJoinOnlineRoom(code);
    if (ok) launchMatch('online_p2p', code);
  });
  onlineBlade.querySelector('#aaa-back-from-online').addEventListener('click', () => { sfx.back(); setScreen('TITLE'); });

  const qualCycle = ['auto', 'ultra', 'high', 'balanced'];
  let qualIdx = 0;
  pauseBlade.querySelector('#aaa-opt-qual').addEventListener('click', () => {
    sfx.confirm();
    qualIdx = (qualIdx + 1) % qualCycle.length;
    const q = qualCycle[qualIdx];
    pauseBlade.querySelector('#aaa-opt-qual span').textContent = `QUALITY: ${q.toUpperCase()}`;
    onQualityChange(q);
  });
  pauseBlade.querySelector('#aaa-opt-fps').addEventListener('click', () => {
    sfx.confirm();
    showTelemetry = !showTelemetry;
    pauseBlade.querySelector('#aaa-opt-fps span').textContent = `FPS OVERLAY: ${showTelemetry ? 'ON' : 'OFF'}`;
    hud.querySelector('#aaa-opt-telemetry').style.display = showTelemetry ? 'block' : 'none';
  });
  pauseBlade.querySelector('#aaa-resume-game').addEventListener('click', () => {
    sfx.confirm();
    setScreen(state === 'PAUSED' ? 'PLAYING' : 'TITLE');
  });
  pauseBlade.querySelector('#aaa-quit-title').addEventListener('click', () => { sfx.back(); setScreen('TITLE'); });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state === 'PLAYING') { sfx.back(); setScreen('PAUSED'); }
      else if (state === 'PAUSED') { sfx.confirm(); setScreen('PLAYING'); }
      else if (state === 'SELECT' || state === 'ONLINE') { sfx.back(); setScreen('TITLE'); }
    }
  });

  return {
    startImmediateForAgent: () => launchMatch('vs_cpu'),
    setScreen,
    flashContextualPrompt,
    setPlayerVitals(hpCur, hpMax, kiPct = 100) {
      const hpPct = Math.max(0, Math.min(100, (hpCur / Math.max(hpMax, 1)) * 100));
      hud.querySelector('#aaa-p1-hp').style.width = `${hpPct}%`;
      hud.querySelector('#aaa-p1-trail').style.width = `${hpPct}%`;
      hud.querySelector('#aaa-p1-ki').style.width = `${Math.max(0, Math.min(100, kiPct))}%`;
    },
    setRivalVitals(hpCur, hpMax, kiPct = 100, visible = true) {
      hud.querySelector('#aaa-rival-hud').style.display = visible ? 'flex' : 'none';
      const hpPct = Math.max(0, Math.min(100, (hpCur / Math.max(hpMax, 1)) * 100));
      hud.querySelector('#aaa-p2-hp').style.width = `${hpPct}%`;
      hud.querySelector('#aaa-p2-trail').style.width = `${hpPct}%`;
      hud.querySelector('#aaa-p2-ki').style.width = `${Math.max(0, Math.min(100, kiPct))}%`;
    },
    setLockOnReticle(visible, screenX = window.innerWidth * 0.5, screenY = window.innerHeight * 0.5) {
      const ret = hud.querySelector('#aaa-lock-reticle');
      ret.style.opacity = visible ? '1' : '0';
      if (visible) {
        ret.style.left = `${screenX}px`;
        ret.style.top = `${screenY}px`;
      }
    },
    setAbilityCooldown(slotIdx, remainingSec) {
      const el = hud.querySelector(`#aaa-sk-cd-${slotIdx}`);
      if (!el) return;
      if (remainingSec > 0.05) {
        el.style.display = 'flex';
        el.textContent = remainingSec >= 1 ? Math.ceil(remainingSec) : remainingSec.toFixed(1);
      } else {
        el.style.display = 'none';
      }
    },
    setNetStatus(shortTag = '') {
      hud.querySelector('#aaa-net-pill').textContent = stripEmojis(shortTag).slice(0, 8);
    },
    setFps(fps) {
      if (showTelemetry) hud.querySelector('#aaa-opt-telemetry').textContent = `${Math.round(fps)} FPS`;
    },
  };
}
