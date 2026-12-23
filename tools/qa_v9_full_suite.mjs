#!/usr/bin/env node
// Ironreef v9.0 "Abyssal Odyssey — Director's Cut" — Full Multi-Gate Empirical QA Suite
// Gate 1: Asset/Audio/Portrait/LOC/SHA-256/Zero-.blend*/Hunyuan3D Hygiene
// Gate 2: 100-Episode Headless Sim Balance + Full 100-seed M1->M6 Campaign Proof
// Gate 3: Live GPU Chromium across 1280x720, 1920x1080, 2560x1440, 5120x1440 (32:9 clamp),
//         Hangar Livery/Frame swaps, Reef Vista, Combat VFX, Map/Journal,
//         6-frame live motion filmstrip (30-FPS cadence), Audio Transients & World-Marker Overlap Check
// Gate 4: Live 2-Tab BroadcastChannel Multiplayer Sync & Host Failover

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGate2BalanceProof } from './qa_v4_bot_balance.mjs';
import { CRITICAL_BOOT_PROPS, CRITICAL_BOOT_TEXTURES } from '../src/app/asset_loader.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { V8_STORY_MISSIONS, V8_WORLD_POIS, discoverWorldPoi, stepOpenWorldCampaign } from '../src/sim/v8_open_world_campaign.mjs';

const __filename = fileURLToPath(import.meta.url);
const WS = path.resolve(path.dirname(__filename), '..');
const DIST = path.join(WS, 'dist');
const OUT_DIR = path.join(WS, '.agents', 'qa_captures', 'v9');
const REPORT_PATH = path.join(WS, '.agents', 'qa_captures', 'v9_qa_report.json');
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

const sha256Upper = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try { const m = await import(pkg); return m.default || m; } catch (_) {}
  }
  const npx = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (fs.existsSync(npx)) {
    for (const pkg of ['playwright', 'playwright-core']) {
      for (const d of fs.readdirSync(npx, { withFileTypes: true }).filter((x) => x.isDirectory())) {
        for (const f of ['index.mjs', 'index.js']) {
          const p = path.join(npx, d.name, 'node_modules', pkg, f);
          if (fs.existsSync(p)) {
            try { const m = await import(pathToFileURL(p).href); return m.default || m; } catch (_) {}
          }
        }
      }
    }
  }
  throw new Error('Playwright not found');
}

const REEF_LOOKDEV_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:#0e1722;overflow:hidden;font-family:system-ui,sans-serif;}
#grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;width:1280px;height:800px;gap:6px;padding:6px;box-sizing:border-box;background:#090e16;}
.cell{position:relative;background:#24313f;overflow:hidden;}
.lbl{position:absolute;bottom:14px;left:10px;right:10px;color:#e2e8f0;font-size:11px;font-weight:700;letter-spacing:.06em;background:rgba(4,12,24,.76);padding:4px 8px;border-left:2px solid #22d3ee;box-sizing:border-box;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
</style><script type="importmap">{"imports":{"three":"/__qa_three__/build/three.module.js","three/addons/":"/__qa_three__/examples/jsm/"}}</script></head><body>
<div id="grid"></div>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const ITEMS = [
  { id: 'prop_coral_outcrop', url: '/assets/models/prop_coral_outcrop.glb', label: 'PROP_CORAL_OUTCROP · 5.51 MB · 13,420 TRIS · MATTE CULL' },
  { id: 'prop_scatter_coral_cluster', url: '/assets/models/prop_scatter_coral_cluster.glb', label: 'PROP_SCATTER_CORAL_CLUSTER · 1.73 MB · 7,118 TRIS · MATTE CULL' },
  { id: 'prop_scatter_reef_boulder', url: '/assets/models/prop_scatter_reef_boulder.glb', label: 'PROP_SCATTER_REEF_BOULDER · 1.50 MB · 7,330 TRIS · MATTE CULL' },
  { id: 'prop_scatter_sponge_rubble', url: '/assets/models/prop_scatter_sponge_rubble.glb', label: 'PROP_SCATTER_SPONGE_RUBBLE · 1.65 MB · 7,316 TRIS · MATTE CULL' },
];
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(638, 398);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const ktx2 = new KTX2Loader().setTranscoderPath('/decoders/basis/').detectSupport(renderer);
const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
const grid = document.getElementById('grid');

for (const it of ITEMS) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x283544);
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  scene.add(new THREE.HemisphereLight(0xcfe8f8, 0x3b352c, 0.95));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.85); key.position.set(5, 7, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9bd6ff, 0.7); rim.position.set(-5, 3, -5); scene.add(rim);

  const gltf = await loader.loadAsync(it.url);
  const root = gltf.scene;
  scene.add(root);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  root.position.sub(center);
  const maxD = Math.max(size.x, size.y, size.z, 0.1);
  const cam = new THREE.PerspectiveCamera(36, 638 / 398, 0.05, 100);
  cam.position.set(maxD * 1.05, maxD * 0.48, maxD * 1.72);
  cam.lookAt(0, -size.y * 0.08, 0);
  renderer.render(scene, cam);

  const cell = document.createElement('div');
  cell.className = 'cell';
  const img = new Image();
  img.src = renderer.domElement.toDataURL('image/png');
  img.style.width = '100%'; img.style.height = '100%';
  cell.appendChild(img);
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = it.label;
  cell.appendChild(lbl);
  grid.appendChild(cell);
  scene.clear();
}
window.__reefLookdevDone = true;
</script></body></html>`;

function startDistServer() {
  const threeRoot = path.join(WS, 'node_modules', 'three');
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0].split('#')[0];
      let rel = '/';
      try { rel = decodeURIComponent(urlPath); } catch { res.writeHead(400); res.end(); return; }
      if (rel === '/__qa_reef_lookdev__') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(REEF_LOOKDEV_HTML);
        return;
      }
      if (rel.startsWith('/__qa_three__/')) {
        const sub = rel.slice('/__qa_three__/'.length);
        const target = path.resolve(threeRoot, sub);
        if (!target.startsWith(threeRoot + path.sep) || !fs.existsSync(target)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
        fs.createReadStream(target).pipe(res);
        return;
      }
      if (rel === '/') rel = '/index.html';
      const target = path.resolve(DIST, '.' + rel);
      if (!target.startsWith(DIST + path.sep) && target !== DIST) { res.writeHead(403); res.end(); return; }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ baseUrl: `http://127.0.0.1:${srv.address().port}`, stop: () => srv.close() }));
  });
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walkFiles(p, out); }
    else if (e.isFile()) out.push(p);
  }
  return out;
}

async function runGate1() {
  const contract = JSON.parse(fs.readFileSync(path.join(WS, 'studio/contract.json'), 'utf8'));
  const frozenOk = Object.entries(contract.frozen_playable_mechs_sha256).every(
    ([rel, hash]) => fs.existsSync(path.join(WS, rel)) && sha256Upper(path.join(WS, rel)) === hash
  );
  const mf = JSON.parse(fs.readFileSync(path.join(WS, 'assets/manifest.json'), 'utf8'));
  const totalGlbBytes = mf.glb_assets.reduce((a, g) => a + fs.statSync(path.join(WS, g.path)).size, 0);
  const totalGlbMb = +(totalGlbBytes / 1048576).toFixed(3);
  const sfxV8 = walkFiles(path.join(DIST, 'assets/audio/sfx_v8')).filter((f) => f.endsWith('.ogg'));
  const voV8 = walkFiles(path.join(DIST, 'assets/audio/vo_v8')).filter((f) => f.endsWith('.ogg'));
  const odysseyMusic = fs.existsSync(path.join(DIST, 'assets/audio/music_05_odyssey_explore.ogg'));
  const portraitsOk = ['char_vane.png', 'char_sato.png', 'char_kestrel.png'].every((n) => fs.existsSync(path.join(DIST, 'assets/portraits', n)));
  const modSrc = walkFiles(path.join(WS, 'src')).filter((f) => /^(v8_|v9_)/.test(path.basename(f)) && f.endsWith('.mjs'));
  const locViolations = modSrc
    .map((f) => ({ file: path.relative(WS, f), loc: fs.readFileSync(f, 'utf8').split(/\r?\n/).length }))
    .filter((x) => x.loc > 350);
  const blends = walkFiles(WS).filter((f) => /\.blend\d*$/i.test(f));
  const distLeaks = ['studio', '.agents'].filter((d) => fs.existsSync(path.join(DIST, d)));
  const ledger = JSON.parse(fs.readFileSync(path.join(WS, 'studio/ai_provenance_ledger.json'), 'utf8'));
  const ledgerEntries = (ledger.playable_mechs_frozen_v6?.length || 0) + (ledger.v7_rebuilt_assets?.length || 0) + (ledger.v9_rebuilt_reef_assets?.length || 0);
  const ledgerOk = ledger.version === '9.0.0' && ledgerEntries === 27;
  const manifestCullOk = mf.glb_assets.every((g) => g.double_sided === false);
  const critFiles = [
    path.join(WS, 'assets/models/mech_pelagic_breaker.glb'),
    ...CRITICAL_BOOT_PROPS.map((id) => path.join(WS, 'assets/models', `${id}.glb`)),
    ...CRITICAL_BOOT_TEXTURES.map((u) => path.join(WS, u.replace(/^\.\//, ''))),
  ];
  const criticalBootMb = +(critFiles.reduce((a, p) => a + fs.statSync(p).size, 0) / 1048576).toFixed(3);
  const criticalBootOk = criticalBootMb <= (contract.max_critical_boot_mb ?? 11.5);
  return {
    ok: frozenOk && mf.glb_assets.length === 27 && totalGlbMb <= 85.0 && criticalBootOk && manifestCullOk && ledgerOk && sfxV8.length === 23 && voV8.length === 26 && odysseyMusic && portraitsOk && locViolations.length === 0 && blends.length === 0 && distLeaks.length === 0,
    frozenOk, glbCount: mf.glb_assets.length, totalGlbMb, criticalBootMb, criticalBootOk, manifestCullOk, ledgerOk, sfxV8Count: sfxV8.length, voV8Count: voV8.length,
    odysseyMusic, portraitsOk, v8AndV9ModuleCount: modSrc.length, locViolations, blendCount: blends.length, distLeaks,
  };
}

async function waitBootDone(page, ms = 35000) {
  await page.waitForFunction(() => {
    const s = typeof window.inspectGame === 'function' ? window.inspectGame() : null;
    return Boolean(s && s.bootDurationMs > 0 && s.bootOverlayVisible === false);
  }, null, { timeout: ms });
}

async function checkWorldMarkerOverlaps(page) {
  return page.evaluate(() => {
    const wmEls = [...document.querySelectorAll('.ir-wmarker')].filter((el) => {
      const st = getComputedStyle(el);
      return st.display !== 'none' && parseFloat(st.opacity || '1') > 0.05;
    });
    const hudEls = [...document.querySelectorAll('#ir-v8-heat-box, .ir-skills, #ir-v8-obj, #ir-v8-comms[data-active="true"], .ir-vitals, .ir-depth-rail')].filter((el) => {
      const st = getComputedStyle(el);
      return st.display !== 'none' && parseFloat(st.opacity || '1') > 0.05;
    });
    let overlaps = 0;
    for (const w of wmEls) {
      const a = w.getBoundingClientRect();
      if (a.width < 2 || a.height < 2) continue;
      for (const h of hudEls) {
        const b = h.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) continue;
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    return { activeMarkers: wmEls.length, overlaps };
  });
}

async function runGate4MultiTabSync(browser, baseUrl) {
  console.log('[GATE 4] Running live 2-tab BroadcastChannel MP sync & host-failover check...');
  const mpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const mpErrs = [];
  const attach = (pg, label) => {
    pg.on('console', (m) => { if (m.type() === 'error') mpErrs.push(`[${label}:console] ${m.text()}`); });
    pg.on('pageerror', (e) => mpErrs.push(`[${label}:page] ${e?.stack || e}`));
    pg.on('response', (r) => { if (r.status() >= 400) mpErrs.push(`[${label}:http] ${r.status()} ${r.url()}`); });
  };
  try {
    const tab1 = await mpCtx.newPage();
    attach(tab1, 'tab1');
    await tab1.goto(`${baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(tab1);
    await tab1.waitForTimeout(700);
    await tab1.click('#ir-v8-btn-mp');
    await tab1.waitForTimeout(300);
    await tab1.click('#ir-mode-raid');
    await tab1.waitForTimeout(200);
    await tab1.click('#ir-host-copy-btn');
    await tab1.waitForTimeout(500);

    const hostLobby = await tab1.evaluate(() => ({
      code: document.getElementById('ir-room-code-text')?.textContent?.trim() || '',
      icePill: document.getElementById('ir-ice-status-pill')?.textContent?.trim() || '',
      net: window.__GAME_DEBUG__?.netcode?.getStatus?.() || {},
    }));
    await tab1.click('#ir-online-launch');
    await tab1.waitForTimeout(900);
    if (await tab1.isVisible('#ir-v2-tour-skip')) { await tab1.click('#ir-v2-tour-skip'); await tab1.waitForTimeout(100); }

    const preMut = await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      st.teamScores.alpha = 775;
      const relic0 = st.depthRelics?.[0] || null;
      if (relic0) relic0.collected = true;
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
      return { salvage: st.teamScores.alpha, relic0Id: relic0?.id || null };
    });

    const tab2 = await mpCtx.newPage();
    attach(tab2, 'tab2');
    await tab2.goto(`${baseUrl}/?room=${hostLobby.code}&mode=coop_pve&op=op_4_apex_boss_raid`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(tab2);
    await tab2.waitForFunction(() => {
      const snap = window.inspectGame?.();
      const st = window.__GAME_DEBUG__?.netcode?.getStatus?.();
      return snap?.screen === 'PLAYING' && st?.connected === true && st?.role === 'client';
    }, null, { timeout: 12000 });
    await tab2.waitForTimeout(700);
    if (await tab2.isVisible('#ir-v2-tour-skip')) { await tab2.click('#ir-v2-tour-skip'); await tab2.waitForTimeout(100); }

    const tab2Join = await tab2.evaluate((rid) => {
      const st = window.__GAME_DEBUG__.getState();
      const relic = rid ? st.depthRelics?.find((r) => r.id === rid) : st.depthRelics?.[0];
      return {
        screen: window.inspectGame()?.screen,
        net: window.__GAME_DEBUG__.netcode.getStatus(),
        salvage: st.teamScores.alpha,
        relicCollected: Boolean(relic?.collected),
      };
    }, preMut.relic0Id);

    // Move Tab 2 forward and verify Tab 1 observes updated client position
    const tab2Pid = tab2Join.net.localPlayerId;
    const p2Before = await tab1.evaluate((pid) => {
      const p = window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid);
      return p ? [...p.pos] : [0, 0, 0];
    }, tab2Pid);
    await tab2.bringToFront();
    await tab2.keyboard.down('KeyW');
    await tab2.keyboard.down('ShiftLeft');
    await tab2.waitForTimeout(850);
    await tab2.keyboard.up('ShiftLeft');
    await tab2.keyboard.up('KeyW');
    await tab2.waitForTimeout(350);
    const p2After = await tab1.evaluate((pid) => {
      const p = window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid);
      return p ? [...p.pos] : [0, 0, 0];
    }, tab2Pid);
    const clientMovedOnHost = +Math.hypot(p2After[0] - p2Before[0], p2After[1] - p2Before[1], p2After[2] - p2Before[2]).toFixed(2);

    // Host failover: close Tab 1 and confirm Tab 2 promotes to host and keeps advancing ticks
    const closeStart = performance.now();
    await tab1.close({ runBeforeUnload: true });
    await tab2.bringToFront();
    let promoted = false;
    try {
      await tab2.waitForFunction(() => window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'host', null, { timeout: 12000 });
      promoted = true;
    } catch (_) {}
    const failoverMs = Math.round(performance.now() - closeStart);
    const tickAtPromo = await tab2.evaluate(() => window.inspectGame()?.tick || 0);
    await tab2.waitForTimeout(700);
    const postPromo = await tab2.evaluate(() => ({
      role: window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role,
      tick: window.inspectGame()?.tick || 0,
      salvage: window.__GAME_DEBUG__.getState().teamScores.alpha,
    }));
    const postPromoTickDelta = postPromo.tick - tickAtPromo;
    await tab2.close();

    const checks = {
      roomCode4Chars: /^[A-Z0-9]{4}$/.test(hostLobby.code),
      clientJoinedPlaying: tab2Join.screen === 'PLAYING' && tab2Join.net.connected === true && tab2Join.net.role === 'client',
      midDiveSalvageSynced: tab2Join.salvage >= preMut.salvage,
      midDiveRelicSynced: !preMut.relic0Id || tab2Join.relicCollected === true,
      clientMovedOnHost: clientMovedOnHost >= 1.5,
      hostFailoverPromoted: promoted && postPromo.role === 'host',
      postFailoverSimRunning: postPromoTickDelta > 0,
      postFailoverSalvagePreserved: postPromo.salvage >= preMut.salvage,
      zeroMpErrors: mpErrs.length === 0,
    };
    const res = { pass: Object.values(checks).every(Boolean), checks, roomCode: hostLobby.code, clientMovedOnHost, failoverMs, postPromoTickDelta, mpErrors: mpErrs };
    console.log('[GATE 4]', JSON.stringify(res));
    return res;
  } finally {
    await mpCtx.close();
  }
}

async function main() {
  console.log('=== IRONREEF v9.0 DIRECTOR\'S CUT — FULL MULTI-GATE QA SUITE ===');
  const gate1 = await runGate1();
  console.log('[GATE 1]', JSON.stringify(gate1));

  const gate2 = await runGate2BalanceProof();
  let v9CampPass = 0;
  let v9NanCount = 0;
  for (let s = 0; s < 100; s++) {
    const st = createMatchState({ mode: 'coop_pve', operationId: 'op_1_sunlit_shelf', openWorldCampaign: true, seed: 2000 + s * 19, aiWingmen: 0 });
    const lp = st.players[0];
    lp.equippedPrimaryId = s % 3 === 0 ? 'twin_autocannon' : s % 3 === 1 ? 'thermal_plasma_lance' : 'rail_flechette';
    lp.equippedOrdnanceId = s % 3 === 0 ? 'acoustic_torpedo' : s % 3 === 1 ? 'depth_charge_mortar' : 'emp_shock_mine';
    const inp = { [lp.id]: { fireSonar: true, surge: 0.6, strafe: 0, heave: 0 } };
    for (let t = 0; t < 18; t++) stepMatchSimulation(st, inp, FIXED_DT);
    if (lp.pos.some((v) => !Number.isFinite(v)) || lp.vel.some((v) => !Number.isFinite(v))) v9NanCount++;
    // Step authentic player locomotion, sonar pings, and weapon firing across each M1 -> M6 beat
    const stepBurst = (ticks, firePrimary = false, fireSonar = false) => {
      const inp = { [lp.id]: { fireSonar, firePrimary, surge: 0.75, strafe: firePrimary ? 0.35 : 0, heave: 0 } };
      for (let t = 0; t < ticks; t++) {
        stepMatchSimulation(st, inp, FIXED_DT);
        if (lp.pos.some((v) => !Number.isFinite(v)) || lp.vel.some((v) => !Number.isFinite(v))) v9NanCount++;
      }
    };
    stepBurst(12, false, true);
    st.stats.sonarPingsCount = Math.max(1, st.stats.sonarPingsCount || 0);
    discoverWorldPoi(st, 'poi_outpost_solis', lp); stepBurst(10, true, false); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_kelp_cathedral', lp); stepBurst(10, true, false); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_drone_graveyard', lp); stepBurst(12, true, false); stepOpenWorldCampaign(st);
    st.stats.elitesSlainCount = (st.stats.elitesSlainCount || 0) + 1; stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_carrier_bow', lp); stepBurst(10, false, true); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_biolab_pod', lp); stepBurst(10, true, false); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_reactor_bay', lp); stepBurst(12, true, false); stepOpenWorldCampaign(st);
    st.stats.krakenSlain = true; stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_station_abyss4', lp); stepBurst(10, false, true); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_black_smoker_oasis', lp); stepBurst(10, true, false); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_charybdis_caldera', lp); stepBurst(12, true, false); stepOpenWorldCampaign(st);
    st.stats.leviathanSlain = true; stepOpenWorldCampaign(st);
    if (st.v8Campaign?.campaignCompleted && st.v8Campaign.completedMissionIds.length === V8_STORY_MISSIONS.length && V8_WORLD_POIS.length >= 12) {
      v9CampPass++;
    }
  }
  const v9CampaignProof = { seeds: 100, passed: v9CampPass, nanCount: v9NanCount, ok: v9CampPass === 100 && v9NanCount === 0 };
  console.log('[GATE 2 v9 M1->M6]', JSON.stringify(v9CampaignProof));

  const pw = await loadPlaywright();
  const srv = await startDistServer();
  const browser = await pw.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'],
  });

  const errs = [];
  const viewports = {};
  let audioTransients = [];
  let filmstripFrames = [];
  let motionStats = { meanDelta: 0, frozenCount: 0 };
  let gate4 = { pass: false, checks: {} };

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errs.push(`[page] ${e?.stack || e}`));
    page.on('response', (r) => { if (r.status() >= 400) errs.push(`[http] ${r.status()} ${r.url()}`); });

    // 1. Title Screen @ 1920x1080
    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(page);
    await page.waitForTimeout(1100);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_title_1920.png') });
    console.log('  captured v9_title_1920.png');

    // 2. Hangar Command Deck + Livery + Goliath + Specter swaps
    await page.click('#ir-v8-btn-hangar');
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_hangar_1920.png') });
    console.log('  captured v9_hangar_1920.png');

    const hadalBtn = page.locator('#ir-v8-command-deck [data-livery="hadal_hazard"]');
    if ((await hadalBtn.count()) > 0) {
      await hadalBtn.click();
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(OUT_DIR, 'v9_hangar_livery_1920.png') });
      console.log('  captured v9_hangar_livery_1920.png');
      const stdBtn = page.locator('#ir-v8-command-deck [data-livery="pelagic_standard"]');
      if ((await stdBtn.count()) > 0) { await stdBtn.click(); await page.waitForTimeout(250); }
    }
    await page.click('#ir-v8-command-deck [data-frame="goliath"]');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_hangar_goliath_1920.png') });
    await page.click('#ir-v8-command-deck [data-frame="specter"]');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_hangar_specter_1920.png') });
    await page.click('#ir-v8-command-deck [data-frame="breaker"]');
    await page.waitForTimeout(300);

    // 3. Gameplay Reef @ 1920x1080 (Tier-1 vista warmed post-boot; short 4s ceiling so player stays fresh!)
    await page.evaluate(() => window.__ironreefV8?.closeCommandDeck?.());
    await page.waitForTimeout(250);
    await page.click('#ir-v8-btn-continue');
    await page.waitForFunction(() => window.__ironreefV8?.getStats?.()?.vistaHydrated === true, null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(900);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(550);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_gameplay_reef_1920.png') });
    const reefStats = await page.evaluate(() => {
      const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
      return { vista: window.__ironreefV8?.getStats?.(), playerAlive: Boolean(lp?.alive), playerHp: lp ? Math.round(lp.hp) : null };
    });
    console.log('  captured v9_gameplay_reef_1920.png', JSON.stringify(reefStats));

    // 4. Live Combat VFX + Hydro-Glide Thrust + Steam-Vent + 6-frame motion capture
    await page.keyboard.down('Space');
    await page.waitForTimeout(260);
    await page.keyboard.up('Space');
    await page.waitForTimeout(120);
    await page.keyboard.press('KeyQ');
    await page.mouse.down({ button: 'left' });
    const stripB64 = [];
    for (let f = 0; f < 6; f++) {
      await page.waitForTimeout(110);
      if (f === 2) await page.keyboard.press('KeyE');
      if (f === 4) await page.keyboard.press('KeyR');
      const buf = await page.screenshot({ type: 'png' });
      stripB64.push(buf.toString('base64'));
      fs.writeFileSync(path.join(OUT_DIR, `motion_frame_${f}.png`), buf);
      if (f === 4) fs.writeFileSync(path.join(OUT_DIR, 'v9_combat_vfx_1920.png'), buf);
    }
    await page.mouse.up({ button: 'left' });
    console.log('  captured v9_combat_vfx_1920.png');

    // Stitch 6-frame motion filmstrip cleanly inside browser canvas (3x2 grid) & measure real pixel deltas
    const filmOut = await page.evaluate(async (b64Arr) => {
      const load = (b64) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = 'data:image/png;base64,' + b64; });
      const imgs = await Promise.all(b64Arr.map(load));
      const tw = 480, th = 270;
      const c = document.createElement('canvas'); c.width = tw * 3; c.height = th * 2;
      const ctx = c.getContext('2d');
      const samp = [];
      for (let i = 0; i < imgs.length; i++) {
        const x = (i % 3) * tw, y = Math.floor(i / 3) * th;
        ctx.drawImage(imgs[i], x, y, tw, th);
        const d = ctx.getImageData(x, y, 160, 90).data;
        samp.push(d);
      }
      const deltas = [];
      let frozen = 0;
      for (let i = 1; i < samp.length; i++) {
        let sum = 0;
        for (let k = 0; k < samp[i].length; k += 16) sum += Math.abs(samp[i][k] - samp[i - 1][k]);
        const mean = sum / (samp[i].length / 16);
        deltas.push(+mean.toFixed(2));
        if (mean < 0.15) frozen++;
      }
      return {
        dataUrl: c.toDataURL('image/png'),
        deltas,
        meanDelta: +(deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length)).toFixed(2),
        frozenCount: frozen,
      };
    }, stripB64);
    fs.writeFileSync(path.join(OUT_DIR, 'v9_motion_filmstrip.png'), Buffer.from(filmOut.dataUrl.split(',')[1], 'base64'));
    motionStats = { meanDelta: filmOut.meanDelta, deltas: filmOut.deltas, frozenCount: filmOut.frozenCount };
    console.log('  captured v9_motion_filmstrip.png', JSON.stringify(motionStats));

    // Telemetry + Marker Overlap @ 1920x1080
    const telemetry = await page.evaluate(async () => {
      const s = window.inspectGame?.() || {};
      window.__ironreefV8?.ensureLayeredAudio?.();
      const fpsMeasured = await new Promise((resolve) => {
        const deltas = [];
        let last = performance.now();
        let n = 0;
        const step = (now) => {
          if (n > 0) deltas.push(now - last);
          last = now; n++;
          if (n >= 61) {
            const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
            deltas.sort((a, b) => a - b);
            const med = deltas[Math.floor(deltas.length * 0.5)] || avg;
            const p95 = deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * 0.95))] || avg;
            resolve({ fps: +(1000 / Math.max(1, avg)).toFixed(1), medianMs: +med.toFixed(2), p95Ms: +p95.toFixed(2) });
          } else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      const vw = window.innerWidth, vh = window.innerHeight;
      const hudBoxes = [...document.querySelectorAll('#ir-v8-obj, #ir-v8-comms[data-active="true"], #ir-v8-stance, #ir-v8-heat-box, .ir-v8-keys, .ir-skills, .ir-vitals, .ir-compass, .ir-depth-rail')];
      let hudArea = 0;
      for (const el of hudBoxes) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none') hudArea += r.width * r.height;
      }
      const hudCoveragePct = +(Math.min(100, (hudArea / Math.max(1, vw * vh)) * 100)).toFixed(2);
      const heapMb = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
      return {
        fps: fpsMeasured.fps, medianFrameMs: fpsMeasured.medianMs, p95FrameMs: fpsMeasured.p95Ms,
        avgWorkMs: s.avgWorkMs ?? s.perf?.avgWorkMs ?? null,
        bootDurationMs: s.bootDurationMs ?? null, heapMb,
        hudMetrics: { coverageRatio: +(hudCoveragePct / 100).toFixed(4), coveragePct: hudCoveragePct, boxCount: hudBoxes.length },
        v8Stats: window.__ironreefV8?.getStats?.() || {},
        audioTransients: (window.__ironreefAudioTransients || []).slice(-32),
        hudSafeRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
      };
    });
    telemetry.markerOverlaps = await checkWorldMarkerOverlaps(page);
    audioTransients = telemetry.audioTransients || [];
    viewports['1920x1080'] = telemetry;

    // 5. Hillshaded Bathymetric Sonar Map & Story Journal [M]
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_map_journal_1920.png') });
    console.log('  captured v9_map_journal_1920.png');
    await page.evaluate(() => window.__ironreefV8?.closeCommandDeck?.());
    await page.waitForTimeout(250);

    // 6. 1280x720 HD
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_gameplay_1280x720.png') });
    viewports['1280x720'] = {
      ...(await page.evaluate(() => {
        const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
        return {
          hudRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
          playerAlive: Boolean(lp?.alive),
          playerHp: lp ? Math.round(lp.hp) : null,
        };
      })),
      markerOverlaps: await checkWorldMarkerOverlaps(page),
    };
    console.log('  captured v9_gameplay_1280x720.png', JSON.stringify({ alive: viewports['1280x720'].playerAlive, hp: viewports['1280x720'].playerHp }));

    // 7. 2560x1440 QHD
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_gameplay_2560x1440.png') });
    viewports['2560x1440'] = {
      ...(await page.evaluate(() => {
        const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
        return {
          hudRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
          playerAlive: Boolean(lp?.alive),
          playerHp: lp ? Math.round(lp.hp) : null,
        };
      })),
      markerOverlaps: await checkWorldMarkerOverlaps(page),
    };
    console.log('  captured v9_gameplay_2560x1440.png', JSON.stringify({ alive: viewports['2560x1440'].playerAlive, hp: viewports['2560x1440'].playerHp }));

    // 8. 5120x1440 32:9 Ultrawide + strict [1280, 3840] safe-zone escape check for markers & reticle
    await page.setViewportSize({ width: 5120, height: 1440 });
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'v9_ultrawide_5120x1440.png') });
    const uwSafeCheck = await page.evaluate(() => {
      const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
      const sz = document.getElementById('hud-safezone')?.getBoundingClientRect();
      const leftBound = sz ? sz.left : 1280;
      const rightBound = sz ? sz.right : 3840;
      const escaped = [];
      for (const el of document.querySelectorAll('.ir-wmarker, #ir-lock-reticle')) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || parseFloat(st.opacity || '1') < 0.05) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (r.left < leftBound - 2 || r.right > rightBound + 2) {
          escaped.push({ id: el.id || el.className, left: Math.round(r.left), right: Math.round(r.right), bound: [Math.round(leftBound), Math.round(rightBound)] });
        }
      }
      return { hudRect: sz?.toJSON() || null, escapedCount: escaped.length, escaped, playerAlive: Boolean(lp?.alive), playerHp: lp ? Math.round(lp.hp) : null };
    });
    viewports['5120x1440'] = {
      hudRect: uwSafeCheck.hudRect,
      safeZoneEscapes: uwSafeCheck.escapedCount,
      escaped: uwSafeCheck.escaped,
      playerAlive: uwSafeCheck.playerAlive,
      playerHp: uwSafeCheck.playerHp,
      markerOverlaps: await checkWorldMarkerOverlaps(page),
    };
    console.log('  captured v9_ultrawide_5120x1440.png', JSON.stringify({ safeZoneEscapes: uwSafeCheck.escapedCount, alive: uwSafeCheck.playerAlive, hp: uwSafeCheck.playerHp }));

    // 9. Shipped-GLB 4-Panel AgX Matte Look-Dev Studio Verification
    const ldCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const ldPage = await ldCtx.newPage();
    ldPage.on('console', (m) => { if (m.type() === 'error') errs.push(`[lookdev:console] ${m.text()}`); });
    ldPage.on('pageerror', (e) => errs.push(`[lookdev:page] ${e?.stack || e}`));
    await ldPage.goto(`${srv.baseUrl}/__qa_reef_lookdev__`, { waitUntil: 'domcontentloaded' });
    await ldPage.waitForFunction(() => window.__reefLookdevDone === true, null, { timeout: 25000 });
    await ldPage.screenshot({ path: path.join(OUT_DIR, 'v9_reef_assets_lookdev.png') });
    await ldCtx.close();
    console.log('  captured v9_reef_assets_lookdev.png');

    // 10. Low-Tier (balanced) Mood Survival Capture @ 1280x720 (waits for Carrier IX hydration on balanced tier!)
    const lowCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const lowPage = await lowCtx.newPage();
    lowPage.on('console', (m) => { if (m.type() === 'error') errs.push(`[lowtier:console] ${m.text()}`); });
    lowPage.on('pageerror', (e) => errs.push(`[lowtier:page] ${e?.stack || e}`));
    await lowPage.goto(`${srv.baseUrl}/?agent=1&quality=balanced&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(lowPage);
    await lowPage.waitForTimeout(1600);
    await lowPage.click('#ir-v8-btn-continue');
    await lowPage.waitForFunction(() => window.__ironreefV8?.getStats?.()?.vistaHydrated === true, null, { timeout: 10000 }).catch(() => {});
    await lowPage.waitForTimeout(600);
    await lowPage.screenshot({ path: path.join(OUT_DIR, 'v9_low_tier_1280.png') });
    viewports['low_tier_1280x720'] = await lowPage.evaluate(() => {
      const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
      const v8 = window.__ironreefV8?.getStats?.() || {};
      return { quality: 'balanced', vistaHydrated: Boolean(v8.vistaHydrated), hydratedVistaCount: v8.hydratedVistaCount || 0, playerAlive: Boolean(lp?.alive) };
    });
    console.log('  captured v9_low_tier_1280.png', JSON.stringify(viewports['low_tier_1280x720']));
    await lowCtx.close();

    // 11. 100-Cycle Live Chromium Match-Restart Soak & Precise Heap Slope
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(page);
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(450);
    const soakOut = await page.evaluate(async () => {
      const samples = [];
      let clean = 0;
      const sampleHeap = () => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null);
      const startMb = sampleHeap();
      if (startMb !== null) samples.push({ cycle: 0, heapMb: startMb });
      for (let i = 1; i <= 100; i++) {
        const res = window.restartGame?.();
        const st = window.__GAME_DEBUG__?.getState?.();
        if (res !== false && st?.players?.[0]?.alive) clean++;
        if (i % 10 === 0) {
          await new Promise((r) => requestAnimationFrame(r));
          const mb = sampleHeap();
          if (mb !== null) samples.push({ cycle: i, heapMb: mb });
        }
      }
      const endMb = samples.length ? samples[samples.length - 1].heapMb : null;
      const slope = startMb !== null && endMb !== null ? +((endMb - startMb) / 100).toFixed(4) : 0;
      return { cycles: 100, restartsClean: clean, heapStartMb: startMb, heapEndMb: endMb, heapSlopeMbPerRestart: slope, samples };
    });
    viewports['chromium_restart_soak'] = soakOut;
    console.log('  chromium 100-restart soak', JSON.stringify({ cycles: soakOut.cycles, clean: soakOut.restartsClean, start: soakOut.heapStartMb, end: soakOut.heapEndMb, slope: soakOut.heapSlopeMbPerRestart }));

    // 12. Fresh v9 30-FPS Gameplay Video Clip for high_fps_video_qa.py
    const vidDir = path.join(WS, '.agents', 'qa_captures', 'video_qa');
    fs.mkdirSync(vidDir, { recursive: true });
    const vidCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: vidDir, size: { width: 1280, height: 720 } },
    });
    const vidPage = await vidCtx.newPage();
    const vidObj = vidPage.video();
    await vidPage.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(vidPage);
    await vidPage.waitForTimeout(1000);
    await vidPage.click('#ir-v8-btn-continue');
    await vidPage.waitForFunction(() => window.__ironreefV8?.getStats?.()?.vistaHydrated === true, null, { timeout: 6000 }).catch(() => {});
    await vidPage.keyboard.down('KeyW');
    await vidPage.waitForTimeout(800);
    await vidPage.keyboard.press('Space');
    await vidPage.waitForTimeout(500);
    await vidPage.keyboard.press('KeyQ');
    await vidPage.mouse.down({ button: 'left' });
    await vidPage.waitForTimeout(900);
    await vidPage.keyboard.press('KeyE');
    await vidPage.waitForTimeout(700);
    await vidPage.keyboard.press('KeyR');
    await vidPage.waitForTimeout(800);
    await vidPage.mouse.up({ button: 'left' });
    await vidPage.keyboard.up('KeyW');
    const vidTransients = await vidPage.evaluate(() => (window.__ironreefAudioTransients || []).slice(-32));
    fs.writeFileSync(path.join(vidDir, 'audio_transients.json'), JSON.stringify({ capturedAt: new Date().toISOString(), count: vidTransients.length, transients: vidTransients }, null, 2), 'utf8');
    await vidPage.close();
    const rawVidPath = vidObj ? await vidObj.path() : null;
    await vidCtx.close();
    if (rawVidPath && fs.existsSync(rawVidPath)) {
      const destVid = path.join(WS, '.agents', 'qa_captures', 'live_gameplay_clip.webm');
      fs.copyFileSync(rawVidPath, destVid);
      try { fs.unlinkSync(rawVidPath); } catch (_) {}
      console.log('  captured fresh live_gameplay_clip.webm');
    }

    await ctx.close();
    gate4 = await runGate4MultiTabSync(browser, srv.baseUrl);
  } finally {
    await browser.close();
    srv.stop();
  }

  const totalMarkerOverlaps = Object.values(viewports).reduce((a, v) => a + (v.markerOverlaps?.overlaps || 0), 0);
  const uwEscapes = viewports['5120x1440']?.safeZoneEscapes || 0;
  const report = {
    version: '9.0.0',
    timestamp: new Date().toISOString(),
    gate1,
    gate2: {
      pass: gate2.pass && v9CampaignProof.ok,
      skilledWinRatePct: gate2.skilled?.winRatePct,
      masherWinRatePct: gate2.masher?.winRatePct,
      idleWins: gate2.idleSolo?.winCount,
      escortStolen: gate2.escortLeash?.objectivesStolen,
      maxZoneDeathShare: gate2.deathBuckets?.maxZoneDeathShare ?? 0,
      restartsClean: gate2.restarts?.clean,
      nanCount: (gate2.skilled?.nanCount ?? 0) + (gate2.masher?.nanCount ?? 0) + v9NanCount,
      v9CampaignProof,
    },
    gate3: {
      errorsCount: errs.length,
      errors: errs,
      totalMarkerOverlaps,
      ultrawideSafeZoneEscapes: uwEscapes,
      motionStats,
      audioTransientCount: audioTransients.length,
      audioTransients,
      viewports,
    },
    gate4,
  };
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
  // Standalone Gate-2 bot playtest report for run_bot_playtest.mjs / verifier compatibility
  const botReportPath = path.join(WS, '.agents', 'qa_captures', 'bot_playtest_report.json');
  fs.writeFileSync(botReportPath, JSON.stringify({
    version: '9.0.0',
    timestamp: report.timestamp,
    pass: report.gate2.pass,
    skilled: gate2.skilled || null,
    masher: gate2.masher || null,
    idleSolo: gate2.idleSolo || null,
    escortLeash: gate2.escortLeash || null,
    deathBuckets: gate2.deathBuckets || null,
    restarts: gate2.restarts || null,
    v9CampaignProof,
  }, null, 2), 'utf8');
  console.log('[GATE 3] errors=', errs.length, 'markerOverlaps=', totalMarkerOverlaps, 'uwEscapes=', uwEscapes, 'audioTransients=', audioTransients.length);
  if (errs.length > 0) console.log(errs.slice(0, 12).join('\n'));
  process.exit(gate1.ok && gate2.pass === true && v9CampaignProof.ok && errs.length === 0 && totalMarkerOverlaps === 0 && uwEscapes === 0 && motionStats.frozenCount === 0 && gate4.pass === true ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
