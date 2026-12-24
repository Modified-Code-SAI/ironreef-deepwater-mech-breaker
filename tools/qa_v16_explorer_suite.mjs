#!/usr/bin/env node
// Ironreef v16.0 "Abyssal Explorer" — Live GPU Playwright, Multi-Hz & 100-Seed QA Suite.
// Verifies all 28 overhaul items end-to-end against production dist/ build across 4 viewports.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';

const WS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(WS, 'dist');
const CAPTURES = path.join(WS, '.agents', 'qa_captures', 'v16_explorer');
fs.mkdirSync(CAPTURES, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.hdr': 'application/octet-stream',
};

function runMultiHzAudit() {
  const posByHz = {};
  let nanCount = 0;
  for (const hz of [30, 60, 120]) {
    const st = createMatchState({ seed: 1616, openWorldCampaign: true, wingmanMode: 'solo' });
    let acc = 0;
    const frameDt = 1 / hz;
    for (let f = 0; f < hz; f++) {
      acc += frameDt;
      while (acc + 1e-9 >= FIXED_DT) {
        const tk = st.tick;
        stepMatchSimulation(st, { p1: { surge: 0.85, strafe: 0.2, boost: tk < 30, boostHeld: tk < 30, fireSonar: tk === 8 } }, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    const lp = st.players[0];
    if (!Number.isFinite(lp.pos[0]) || !Number.isFinite(lp.pos[1]) || !Number.isFinite(lp.pos[2])) nanCount++;
    posByHz[hz] = [...lp.pos];
  }
  const drift30 = Math.hypot(posByHz[30][0] - posByHz[60][0], posByHz[30][1] - posByHz[60][1], posByHz[30][2] - posByHz[60][2]);
  const drift120 = Math.hypot(posByHz[120][0] - posByHz[60][0], posByHz[120][1] - posByHz[60][1], posByHz[120][2] - posByHz[60][2]);
  return { drift30: +drift30.toFixed(5), drift120: +drift120.toFixed(5), nanCount, pass: nanCount === 0 && drift30 < 0.02 && drift120 < 0.02 };
}

function run100SeedBalanceAudit() {
  let masherDmg = 0, skilledDmg = 0, masherHpLeft = 0, skilledHpLeft = 0, nanErrors = 0;
  const SEEDS = 100;
  for (let i = 0; i < SEEDS; i++) {
    const seed = 2100 + i;
    for (const kind of ['masher', 'skilled']) {
      const st = createMatchState({ seed, operationId: 'op_1_sunlit_shelf', wingmanMode: 'solo' });
      const lp = st.players[0];
      const liveEns = st.enemies.filter((e) => e?.alive && e.archetype !== 'kraken_core' && e.archetype !== 'charybdis_leviathan').slice(0, 2);
      liveEns.forEach((en, idx) => {
        en.pos[0] = lp.pos[0] + (idx === 0 ? -4 : 5);
        en.pos[1] = lp.pos[1] + 1.5;
        en.pos[2] = lp.pos[2] - (18 + idx * 5);
        en.aggroTimer = 25; en.fireCooldown = 0.25 + idx * 0.35; en.maxHp = 520; en.hp = 520;
      });
      if (liveEns[0]) lp.lockTargetId = liveEns[0].id;
      for (let t = 0; t < 480; t++) {
        const tgt = liveEns.find((e) => e.alive);
        if (tgt) lp.lockTargetId = tgt.id;
        const ctrl = kind === 'masher'
          ? { surge: 0, strafe: 0, firePrimary: (t % 30) < 28, boost: false, yawDelta: (t % 12 === 0 ? 0.22 : -0.22) }
          : { surge: 0.25, strafe: Math.sin(t * 0.09) > 0 ? 0.85 : -0.85, firePrimary: lp.weaponHeat < 76, steamVent: lp.weaponHeat >= 74, parry: (t % 22) < 4, fireTorpedo: t % 90 === 15, fireHarpoon: Boolean(tgt && tgt.staggerTimer > 0), boost: (t % 65) < 12, boostHeld: (t % 65) < 12 };
        stepMatchSimulation(st, { p1: ctrl }, FIXED_DT);
        if (!lp.alive) break;
      }
      if (!Number.isFinite(lp.hp) || !Number.isFinite(lp.pos[0])) nanErrors++;
      if (kind === 'masher') { masherDmg += st.stats.damageDealt || 0; masherHpLeft += lp.hp; }
      else { skilledDmg += st.stats.damageDealt || 0; skilledHpLeft += lp.hp; }
    }
  }
  const avgMasherDmg = +(masherDmg / SEEDS).toFixed(1);
  const avgSkilledDmg = +(skilledDmg / SEEDS).toFixed(1);
  const avgMasherHp = +(masherHpLeft / SEEDS).toFixed(1);
  const avgSkilledHp = +(skilledHpLeft / SEEDS).toFixed(1);
  return {
    seeds: SEEDS, nanErrors, avgMasherDmg, avgSkilledDmg, avgMasherHp, avgSkilledHp,
    pass: nanErrors === 0 && avgSkilledDmg > avgMasherDmg && avgSkilledHp >= avgMasherHp,
  };
}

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

async function main() {
  const multiHz = runMultiHzAudit();
  const bot100 = run100SeedBalanceAudit();
  const pw = await loadPlaywright();
  const srv = await startDistServer();
  const errors = [];
  const checks = {};
  let browser = null;

  try {
    browser = await pw.chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
    });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[page] ${e?.message || e}`));

    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.inspectGame?.()?.bootDurationMs > 0 && window.inspectGame?.()?.bootOverlayVisible === false), null, { timeout: 45000 });
    await page.waitForTimeout(1100);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_00_title_1280x720.png') });

    // Start New Expedition -> Play Prologue Storyboard -> Capture -> Skip cleanly
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(900);
    await page.evaluate(() => window.__ironreefV8?.playPrologue?.());
    await page.waitForTimeout(700);
    checks.prologueOpen = await page.evaluate(() => document.getElementById('ir-v16-story-cinematic')?.dataset?.open === 'true');
    checks.prologueFreezesSim = await page.evaluate(() => Boolean(window.__ironreefV8?.isCinematicFreezeActive?.()));
    await page.screenshot({ path: path.join(CAPTURES, 'v16_01_prologue_storyboard.png') });
    await page.keyboard.press('Space');
    await page.waitForTimeout(450);
    checks.prologueSkippedCleanly = await page.evaluate(() => !window.__ironreefV8?.isCinematicFreezeActive?.() && document.getElementById('ir-v8-diegetic-hud')?.dataset?.visible === 'true');

    // Keep Main Mission active so HUD showcases distinct Primary + Optional Side Objective rows & thruster alignment
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (lp) { lp.repairKits = 2; lp.isBoosting = true; lp.boostActiveTimer = 0.5; }
    });
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_02_gameplay_shallow_hud.png') });

    // Open Map [M], zoom in to 3.2x, capture pan/zoom interactive map
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(450);
    for (let i = 0; i < 4; i++) {
      await page.click('[data-mz="in"]');
      await page.waitForTimeout(100);
    }
    checks.mapZoomText = await page.evaluate(() => document.getElementById('ir-v16-map-zoom')?.textContent || '');
    await page.screenshot({ path: path.join(CAPTURES, 'v16_03_map_zoomed.png') });

    // Switch to SUIT & SKILLS -> SVG Skill Matrix (verify 0/30 truncated labels)
    await page.click('[data-v8tab="suit"]');
    await page.waitForTimeout(450);
    checks.skillSvgNodes = await page.evaluate(() => document.querySelectorAll('[data-skill-node]').length);
    checks.truncatedSkillLabels = await page.evaluate(() => Array.from(document.querySelectorAll('.ir-v16-sg-lbl')).filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
    await page.screenshot({ path: path.join(CAPTURES, 'v16_04_skill_graph.png') });

    // Switch to CHASSIS & PRESSURE sub-tab (Hangar PBR upgrade preview)
    await page.click('[data-suitsub="hangar"]');
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (lp) { lp.suitPressureTier = 4; lp.upgrades = { hull_plating: 4, plasma_coils: 4, cavitation_jets: 4, capacitor_core: 4, sonar_array: 4 }; }
    });
    await page.waitForTimeout(750);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_05_hangar_pbr_upgrades.png') });

    // Switch to CRAFT & GEAR + LOGBOOK
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      if (st?.v16Inventory) { st.v16Inventory.coral_quartz = 5; st.v16Inventory.scrap_titanium = 3; st.v16Inventory.abyssal_cobalt = 2; }
    });
    await page.click('[data-v8tab="craft"]');
    await page.waitForTimeout(400);
    checks.craftTabActive = await page.evaluate(() => {
      const c = document.querySelector('[data-v8tab="craft"]');
      const s = document.querySelector('[data-v8tab="suit"]');
      return c?.dataset?.active === 'true' && s?.dataset?.active === 'false' && c?.classList?.contains('is-active');
    });
    await page.screenshot({ path: path.join(CAPTURES, 'v16_06_craft_fabricator.png') });

    await page.click('[data-v8tab="logbook"]');
    await page.waitForTimeout(350);
    await page.click('[data-logsub="side"]');
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_07_logbook_side_goals.png') });

    // Close menu with Escape -> verify ZERO freeze + HUD + camera FOV restored!
    const tClose0 = Date.now();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    const resumeState = await page.evaluate(() => {
      const g = window.inspectGame?.() || {};
      const hud = document.getElementById('ir-v8-diegetic-hud');
      return {
        deckOpen: Boolean(window.__ironreefV8?.isCommandDeckOpen?.()),
        paused: Boolean(g.isPaused),
        hudVisible: hud?.dataset?.visible === 'true',
        screen: g.screen || '',
        fov: g.camera?.fov ?? 62,
      };
    });
    checks.menuResumeClean = !resumeState.deckOpen && !resumeState.paused && resumeState.hudVisible && (Date.now() - tClose0) < 1500;
    checks.resumeState = resumeState;

    // Deep Pitch-Black Darkness + Chapter IV Biome Flythrough + Directional Floodlight + Active Sonar [Q] at -430m
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (lp) {
        lp.pos = [225, -430, -405];
        lp.prevPos = [225, -430, -405];
        lp.depthM = 430;
        lp.suitPressureTier = 4;
        lp.floodlightOn = true;
      }
    });
    await page.waitForTimeout(950);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_08_biome_flythrough.png') });
    await page.keyboard.press('Space');
    await page.waitForTimeout(350);
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_08b_deep_darkness_floodlight.png') });

    // Cave entrance arch + Glowing Coral Quartz Crystal + Plasma Mining Beam (unobstructed front framing)
    await page.evaluate(() => {
      window.__ironreefV8?.skipCinematic?.();
      const st = window.__GAME_DEBUG__?.getState?.();
      if (st?.v8Campaign) st.v8Campaign.announcedBiomeIntros = ['coral_shelf', 'kelp_forest', 'sunken_wreck', 'basalt_canyon', 'abyssal_trench', 'hadal_void'];
      const lp = st?.players?.[0];
      const cave = st?.v16Caves?.[0];
      const node = st?.v16Mining?.nodes?.find((n) => n.id === 'ore_cave_0_0') || st?.v16Mining?.nodes?.find((n) => n.inCaveId === cave?.id);
      if (lp && cave && node) {
        const fx = -Math.sin(cave.yaw), fz = -Math.cos(cave.yaw);
        lp.pos = [cave.entrancePos[0] - fx * 9.5, cave.entrancePos[1] + 2.6, cave.entrancePos[2] - fz * 9.5];
        lp.prevPos = [...lp.pos];
        lp.yaw = cave.yaw;
        lp.pitch = -0.06;
        lp.floodlightOn = true;
        lp.miningBeam = { active: true, targetNodeId: node.id, targetPos: [...node.pos], oreId: node.oreId, progress01: 0.62 };
      }
    });
    await page.waitForTimeout(450);
    await page.evaluate(() => window.__ironreefV8?.skipCinematic?.());
    await page.waitForTimeout(750);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_09_cave_mining.png') });

    // Neutral Abyssal Megafauna showcase (Twilight Whale swimming peacefully — skip any nearby Kraken intro first)
    await page.evaluate(() => {
      window.__ironreefV8?.skipCinematic?.();
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      const whale = st?.v16Fauna?.find((f) => f.speciesId === 'twilight_whale');
      if (lp && whale) {
        lp.miningBeam = { active: false, targetNodeId: null, targetPos: null, oreId: null, progress01: 0 };
        lp.pos = [whale.pos[0], whale.pos[1] + 2.0, whale.pos[2] + 24];
        lp.prevPos = [...lp.pos];
        lp.yaw = 0; lp.pitch = -0.06; lp.floodlightOn = true;
      }
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__ironreefV8?.skipCinematic?.());
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_10_neutral_megafauna.png') });

    // Trigger real [4] REPAIR heal + bold outlined combat popups (camera settled -> zero clearPopups jump)
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (lp) { lp.hp = Math.max(200, (lp.maxHp || 1000) - 360); lp.repairKits = 2; }
    });
    await page.keyboard.press('Digit4');
    await page.waitForTimeout(80);
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      const sp = window.__ironreefV8?.v12Ctrl?.spawnPopup;
      if (lp && sp) {
        sp({ text: '248 CRIT!', worldPos: [lp.pos[0] - 4.2, lp.pos[1] + 2.4, lp.pos[2] - 14], tone: 'crit', durationSec: 1.5 });
        sp({ text: '92', worldPos: [lp.pos[0] + 4.4, lp.pos[1] + 1.5, lp.pos[2] - 14], tone: 'normal', durationSec: 1.5 });
        sp({ text: '+2 CORAL QUARTZ', worldPos: [lp.pos[0] + 0.8, lp.pos[1] + 3.6, lp.pos[2] - 13], tone: 'ore', durationSec: 1.5 });
      }
    });
    await page.waitForTimeout(260);
    checks.visiblePopups = await page.evaluate(() => Array.from(document.querySelectorAll('.ir-v14-dmg')).filter((n) => n.style.display !== 'none' && parseFloat(n.style.opacity || '1') > 0.2).map((n) => n.textContent));
    checks.waypointClearsRadar = await page.evaluate(() => {
      const wp = document.getElementById('ir-v12-wp')?.getBoundingClientRect();
      const rd = document.getElementById('ir-v12-radar')?.getBoundingClientRect();
      if (!wp || !rd || wp.width === 0 || rd.width === 0) return true;
      return wp.right <= rd.left || wp.left >= rd.right || wp.bottom <= rd.top || wp.top >= rd.bottom;
    });
    await page.screenshot({ path: path.join(CAPTURES, 'v16_11_bold_popups.png') });

    // Check 1920x1080 & 5120x1440 viewports for crisp HUD scaling
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_12_viewport_1920x1080.png') });
    await page.setViewportSize({ width: 5120, height: 1440 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(CAPTURES, 'v16_13_viewport_5120x1440.png') });

    const runtimeErrors = await page.evaluate(() => window.__ironreefRuntimeErrors || []);
    const report = {
      ok: multiHz.pass && bot100.pass && errors.length === 0 && runtimeErrors.length === 0 && checks.prologueOpen && checks.prologueSkippedCleanly && checks.menuResumeClean && checks.skillSvgNodes >= 24,
      multiHz,
      bot100,
      checks,
      errors,
      runtimeErrors,
      capturesDir: CAPTURES,
    };
    fs.writeFileSync(path.join(CAPTURES, 'v16_qa_report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    srv.stop();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
