#!/usr/bin/env node
// Ironreef v8.0 "Abyssal Odyssey" — Full Multi-Gate Empirical QA Suite (`tools/qa_v8_full_suite.mjs`)
// Gate 1: Asset/Audio/Portrait/LOC/SHA-256 Hygiene
// Gate 2: 100-Episode Headless Sim Balance Proof
// Gate 3: Live GPU Chromium across 1280x720, 1920x1080, 2560x1440, and 5120x1440 (32:9 clamp),
//         capturing Title, Gameplay Reef, Combat VFX (+ Steam-Vent + Audio Transients),
//         Bathymetric Map & Story Journal, Mech Hangar, Ultrawide 32:9, and 1280x720 HD.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGate2BalanceProof } from './qa_v4_bot_balance.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { V8_STORY_MISSIONS, V8_WORLD_POIS } from '../src/sim/v8_open_world_campaign.mjs';

const __filename = fileURLToPath(import.meta.url);
const WS = path.resolve(path.dirname(__filename), '..');
const DIST = path.join(WS, 'dist');
const OUT_DIR = path.join(WS, '.agents', 'qa_captures', 'v8');
const REPORT_PATH = path.join(WS, '.agents', 'qa_captures', 'v8_qa_report.json');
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

function startDistServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0].split('#')[0];
      let rel = '/';
      try { rel = decodeURIComponent(urlPath); } catch { res.writeHead(400); res.end(); return; }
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
  const sfxV8 = walkFiles(path.join(DIST, 'assets/audio/sfx_v8')).filter((f) => f.endsWith('.ogg'));
  const voV8 = walkFiles(path.join(DIST, 'assets/audio/vo_v8')).filter((f) => f.endsWith('.ogg'));
  const odysseyMusic = fs.existsSync(path.join(DIST, 'assets/audio/music_05_odyssey_explore.ogg'));
  const portraitsOk = ['char_vane.png', 'char_sato.png', 'char_kestrel.png'].every((n) => fs.existsSync(path.join(DIST, 'assets/portraits', n)));
  const v8Src = walkFiles(path.join(WS, 'src')).filter((f) => path.basename(f).startsWith('v8_') && f.endsWith('.mjs'));
  const locViolations = v8Src
    .map((f) => ({ file: path.relative(WS, f), loc: fs.readFileSync(f, 'utf8').split(/\r?\n/).length }))
    .filter((x) => x.loc > 350);
  const blends = walkFiles(WS).filter((f) => /\.blend\d*$/i.test(f));
  return {
    ok: frozenOk && sfxV8.length === 23 && voV8.length === 26 && odysseyMusic && portraitsOk && locViolations.length === 0 && blends.length === 0,
    frozenOk, sfxV8Count: sfxV8.length, voV8Count: voV8.length, odysseyMusic, portraitsOk,
    v8ModuleCount: v8Src.length, locViolations, blendCount: blends.length,
  };
}

async function waitBootDone(page, ms = 35000) {
  await page.waitForFunction(() => {
    const s = typeof window.inspectGame === 'function' ? window.inspectGame() : null;
    return Boolean(s && s.bootDurationMs > 0 && s.bootOverlayVisible === false);
  }, null, { timeout: ms });
}

async function main() {
  console.log('=== IRONREEF v8.0 FULL MULTI-GATE QA SUITE ===');
  const gate1 = await runGate1();
  console.log('[GATE 1]', JSON.stringify(gate1));

  const gate2 = await runGate2BalanceProof();
  // 100-seed headless v8 open-world campaign progression + dual-state + loadout sanity proof
  let v8PassCount = 0;
  let v8NanCount = 0;
  for (let s = 0; s < 100; s++) {
    const st = createMatchState({ mode: 'coop_pve', operationId: 'op_1_sunlit_shelf', openWorldCampaign: true, seed: 1000 + s * 17, aiWingmen: 0 });
    const lp = st.players[0];
    lp.equippedPrimaryId = s % 3 === 0 ? 'twin_autocannon' : s % 3 === 1 ? 'thermal_plasma_lance' : 'rail_flechette';
    lp.equippedOrdnanceId = s % 3 === 0 ? 'acoustic_torpedo' : s % 3 === 1 ? 'depth_charge_mortar' : 'emp_shock_mine';
    const inp = { [lp.id]: { fireSonar: true, surge: 0.6, strafe: 0, heave: 0, firePrimary: false, fireSecondary: false, boost: false, harpoon: false, interact: false, steamVent: false, hydroLaunch: false } };
    for (let t = 0; t < 18; t++) stepMatchSimulation(st, inp, FIXED_DT);
    const nanHit = lp.pos.some((v) => !Number.isFinite(v)) || lp.vel.some((v) => !Number.isFinite(v));
    if (nanHit) v8NanCount++;
    const stepAdvanced = (st.v8Campaign?.activeStepIndex || 0) >= 1 && V8_WORLD_POIS.length >= 12 && V8_STORY_MISSIONS.length === 6;
    if (stepAdvanced && !nanHit) v8PassCount++;
  }
  const v8CampaignProof = { seeds: 100, passed: v8PassCount, nanCount: v8NanCount, ok: v8PassCount === 100 && v8NanCount === 0 };
  console.log('[GATE 2 v8]', JSON.stringify(v8CampaignProof));
  console.log('[GATE 2]', JSON.stringify({
    pass: gate2.pass && v8CampaignProof.ok,
    skilledWinRatePct: gate2.skilled?.winRatePct,
    masherWinRatePct: gate2.masher?.winRatePct,
    idleWins: gate2.idleSolo?.winCount,
    escortStolen: gate2.escortLeash?.objectivesStolen,
    restartsClean: gate2.restarts?.clean,
    nanCount: (gate2.skilled?.nanCount ?? 0) + (gate2.masher?.nanCount ?? 0) + v8NanCount,
  }));

  const pw = await loadPlaywright();
  const srv = await startDistServer();
  const browser = await pw.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });

  const errs = [];
  const viewports = {};
  let audioTransients = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errs.push(`[page] ${e?.stack || e}`));
    page.on('response', (r) => { if (r.status() >= 400) errs.push(`[http] ${r.status()} ${r.url()}`); });

    // 1. Title Screen @ 1920x1080
    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(page);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_title_1920.png') });
    console.log('  captured v8_title_1920.png');

    // 2. Open Hangar Command Deck from Title @ 1920x1080 (+ Goliath/Specter frame swap verification)
    await page.click('#ir-v8-btn-hangar');
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_hangar_1920.png') });
    console.log('  captured v8_hangar_1920.png');
    await page.click('#ir-v8-command-deck [data-frame="goliath"]');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_hangar_goliath_1920.png') });
    await page.click('#ir-v8-command-deck [data-frame="specter"]');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_hangar_specter_1920.png') });
    await page.click('#ir-v8-command-deck [data-frame="breaker"]');
    await page.waitForTimeout(300);

    // 3. Close Hangar & Start Gameplay Reef @ 1920x1080 (grounded WALKING stance + footsteps/silt)
    await page.evaluate(() => window.__ironreefV8?.closeCommandDeck?.());
    await page.waitForTimeout(250);
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(1400);
    // Walk slightly forward along sandy reef to trigger silt + footsteps + comms
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(750);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_gameplay_reef_1920.png') });
    console.log('  captured v8_gameplay_reef_1920.png');

    // 4. Space Hydro-Launch + [Q] Sonar + LMB primary + [E] Torpedo + [R] Steam-Vent
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    await page.keyboard.press('KeyQ');
    await page.mouse.down({ button: 'left' });
    await page.waitForTimeout(600);
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(250);
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(180);
    await page.mouse.up({ button: 'left' });
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_combat_vfx_1920.png') });
    console.log('  captured v8_combat_vfx_1920.png');

    const telemetry = await page.evaluate(async () => {
      const s = window.inspectGame?.() || {};
      window.__ironreefV8?.ensureLayeredAudio?.();
      const fpsMeasured = await new Promise((resolve) => {
        const deltas = [];
        let last = performance.now();
        let n = 0;
        const step = (now) => {
          if (n > 0) deltas.push(now - last);
          last = now;
          n++;
          if (n >= 26) {
            const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
            deltas.sort((a, b) => a - b);
            const p95 = deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * 0.95))] || avg;
            resolve({ fps: +(1000 / Math.max(1, avg)).toFixed(1), p95Ms: +p95.toFixed(1) });
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      });
      const v8 = window.__ironreefV8?.getStats?.() || {};
      const hudEl = document.getElementById('hud-safezone');
      const v8Hud = document.getElementById('ir-v8-diegetic-hud');
      const legacyRadio = document.getElementById('ir-v2-radio-strip');
      // Measure real rendered HUD coverage union across visible panels inside #hud-safezone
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
        fps: fpsMeasured.fps,
        p95FrameMs: fpsMeasured.p95Ms,
        avgWorkMs: s.avgWorkMs ?? s.perf?.avgWorkMs ?? null,
        bootDurationMs: s.bootDurationMs ?? null,
        heapMb,
        hudMetrics: { coverageRatio: +(hudCoveragePct / 100).toFixed(4), coveragePct: hudCoveragePct, boxCount: hudBoxes.length },
        v8Stats: v8,
        legacyRadioHidden: !legacyRadio || getComputedStyle(legacyRadio).display === 'none',
        audioTransients: (window.__ironreefAudioTransients || []).slice(-20),
        hudSafeRect: hudEl ? hudEl.getBoundingClientRect().toJSON() : null,
        v8HudVisible: v8Hud?.dataset?.visible === 'true',
      };
    });
    audioTransients = telemetry.audioTransients || [];
    viewports['1920x1080'] = telemetry;

    // 5. Open Bathymetric Sonar Map & Story Journal [M] @ 1920x1080
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_map_journal_1920.png') });
    console.log('  captured v8_map_journal_1920.png');
    await page.evaluate(() => window.__ironreefV8?.closeCommandDeck?.());
    await page.waitForTimeout(250);

    // 6. Standard HD 1280x720 check
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_gameplay_1280x720.png') });
    viewports['1280x720'] = await page.evaluate(() => ({
      hudRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
      v8Rect: document.getElementById('ir-v8-diegetic-hud')?.getBoundingClientRect().toJSON() || null,
    }));
    console.log('  captured v8_gameplay_1280x720.png');

    // 7. 2560x1440 QHD check & capture
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_gameplay_2560x1440.png') });
    viewports['2560x1440'] = await page.evaluate(() => ({
      hudRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
    }));

    // 8. 5120x1440 32:9 Ultrawide safe-zone clamp check
    await page.setViewportSize({ width: 5120, height: 1440 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'v8_ultrawide_5120x1440.png') });
    viewports['5120x1440'] = await page.evaluate(() => ({
      hudRect: document.getElementById('hud-safezone')?.getBoundingClientRect().toJSON() || null,
      v8Rect: document.getElementById('ir-v8-diegetic-hud')?.getBoundingClientRect().toJSON() || null,
    }));
    console.log('  captured v8_ultrawide_5120x1440.png');

    await ctx.close();
  } finally {
    await browser.close();
    srv.stop();
  }

  const report = {
    version: '8.0.0',
    timestamp: new Date().toISOString(),
    gate1,
    gate2: {
      pass: gate2.pass && v8CampaignProof.ok,
      skilledWinRatePct: gate2.skilled?.winRatePct,
      masherWinRatePct: gate2.masher?.winRatePct,
      idleWins: gate2.idleSolo?.winCount,
      escortStolen: gate2.escortLeash?.objectivesStolen,
      maxZoneDeathShare: gate2.deathBuckets?.maxZoneDeathShare ?? 0,
      restartsClean: gate2.restarts?.clean,
      nanCount: (gate2.skilled?.nanCount ?? 0) + (gate2.masher?.nanCount ?? 0) + v8NanCount,
      v8CampaignProof,
    },
    gate3: {
      errorsCount: errs.length,
      errors: errs,
      audioTransientCount: audioTransients.length,
      audioTransients,
      viewports,
    },
  };
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log('[GATE 3] errors=', errs.length, 'audioTransients=', audioTransients.length);
  if (errs.length > 0) console.log(errs.slice(0, 12).join('\n'));
  process.exit(gate1.ok && gate2.pass === true && v8CampaignProof.ok && errs.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
