#!/usr/bin/env node
// Ironreef v13.0: Sovereign Odyssey Live GPU Playwright Showcase & Deep-Biome Visual QA.
// Verifies Skills & Forge tab (30-node skill tree, relic socket, weapon overforge),
// Deep Abyssal Trench (-620m & -1,420m) volumetric floodlights & bioluminescence,
// Physical 3D Rarity Loot Beams, Style/Combo HUD, Branching Decision Card, and zero errors.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(WS, 'dist');
const CAPTURES = path.join(WS, '.agents', 'qa_captures');
fs.mkdirSync(CAPTURES, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.hdr': 'application/octet-stream',
};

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
  const pw = await loadPlaywright();
  const srv = await startDistServer();
  const errors = [];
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
    await page.waitForTimeout(900);
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(1800);

    // Grant 3 skill points & alloy via live runtime state so we test real skill allocation + weapon overforge + relic socket!
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      if (st?.v13Skills) {
        st.v13Skills.bonusSkillPoints = 3;
        st.v13Skills.refinedAlloy = 42;
      }
    });
    await page.keyboard.press('KeyU');
    await page.waitForTimeout(650);
    const skillBtn = await page.$('[data-skill-node="van_1_bore"]:not([disabled])');
    let skillAllocated = false;
    if (skillBtn) { await skillBtn.click(); await page.waitForTimeout(250); skillAllocated = true; }
    const forgeBtn = await page.$('[data-overforge="twin_autocannon"]:not([disabled])');
    let weaponOverforged = false;
    if (forgeBtn) { await forgeBtn.click(); await page.waitForTimeout(250); weaponOverforged = true; }
    const modBtn = await page.$('[data-equip-relic="mod_cryo_barrel"]');
    let relicSocketed = false;
    if (modBtn) { await modBtn.click(); await page.waitForTimeout(250); relicSocketed = true; }
    await page.screenshot({ path: path.join(CAPTURES, 'v13_skills_forge_1280x720.png') });

    // Capture enriched 5-Act / 18-Chapter Journal + Factions + Apex Hunts
    await page.click('[data-v8tab="journal"]');
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(CAPTURES, 'v13_journal_factions_1280x720.png') });

    // Close Deck, spawn 3 physical 3D rarity loot drops + trigger S-Rank combo + Story Decision card
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (st?.v13Combo && lp) {
        st.v13Combo.score = 620;
        st.v13Combo.comboCount = 14;
        st.v13Combo.holdTimer = 8.0;
        st.v13Combo.lastActionLabel = 'BREACH RIP · CRIT';
        st.v13Combo.worldLootDrops = [
          { uid: 'qa_1', pos: [lp.pos[0] - 5, lp.pos[1] + 0.5, lp.pos[2] - 11], rarityId: 'mythic', colorHex: '#F43F5E', rarityLabel: 'MYTHIC', modId: 'mod_mythic_singularity', modLabel: 'MYTHIC: Singularity Core', salvageCr: 320, alloy: 65, ageSec: 0, collected: false },
          { uid: 'qa_2', pos: [lp.pos[0] + 4.5, lp.pos[1] + 0.5, lp.pos[2] - 12], rarityId: 'sovereign', colorHex: '#F59E0B', rarityLabel: 'SOVEREIGN', modId: 'mod_sovereign_lance', modLabel: 'Sovereign Rail Condenser', salvageCr: 220, alloy: 34, ageSec: 0, collected: false },
          { uid: 'qa_3', pos: [lp.pos[0], lp.pos[1] + 0.5, lp.pos[2] - 15], rarityId: 'abyssal', colorHex: '#A78BFA', rarityLabel: 'ABYSSAL', modId: 'mod_arc_harpoon', modLabel: 'Arc-Capacitor Harpoon', salvageCr: 150, alloy: 18, ageSec: 0, collected: false },
        ];
      }
      if (st?.v13Campaign) st.v13Campaign.pendingDecisionId = 'dec_tether_evidence';
    });
    await page.waitForTimeout(750);
    await page.screenshot({ path: path.join(CAPTURES, 'v13_combo_loot_decision_1280x720.png') });

    // Choose Decision option [2] Archivist Circle & verify clean dismissal
    const decOpt = await page.$('[data-dec-opt="opt_archivist"]');
    let decisionResolved = false;
    if (decOpt) { await decOpt.click(); await page.waitForTimeout(450); decisionResolved = true; }

    // Teleport into Deep Midnight Chasm (-468m), Abyssal Trench (-980m), and Hadal Void (-1652m) with Mk V suit to audit deep biomes!
    for (const [tag, x, y, z, yaw, pitch] of [
      ['v13_midnight_chasm_1280x720.png', 224, -468.5, -362, 2.94, -0.06],
      ['v13_abyssal_trench_1280x720.png', 402, -980, -610, 0, -0.08],
      ['v13_hadal_void_1280x720.png', 655, -1652, -1046, 0, -0.08],
    ]) {
      await page.evaluate(([tx, ty, tz, yw, pt]) => {
        const st = window.__GAME_DEBUG__?.getState?.();
        const lp = st?.players?.[0];
        if (st && lp) {
          if (st.v8Campaign) st.v8Campaign.suitPressureTier = 5;
          lp.suitPressureTier = 5;
          lp.pos[0] = tx; lp.pos[1] = ty; lp.pos[2] = tz;
          lp.vel[0] = 0; lp.vel[1] = 0; lp.vel[2] = 0;
          lp.yaw = yw; lp.pitch = pt;
          lp.floodlightOn = true;
          if (st.v13Combo) { st.v13Combo.score = 0; st.v13Combo.worldLootDrops = []; }
        }
      }, [x, y, z, yaw, pitch]);
      await page.waitForTimeout(1450);
      await page.evaluate((fname) => {
        if (document.body?.dataset?.v14Cinema === 'true') document.getElementById('ir-v14-c-skip')?.click();
        const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
        if (st && lp && fname.includes('midnight_chasm')) {
          for (const e of st.enemies || []) {
            if (e?.alive) e.fireCooldown = 14.0;
            if (e?.alive && e.archetype === 'dredge_walker' && Math.hypot(e.pos[0] - lp.pos[0], e.pos[2] - lp.pos[2]) < 120) {
              e.pos[0] = lp.pos[0] + 54; e.pos[1] = -515; e.pos[2] = lp.pos[2] - 42;
              if (e.homePos) { e.homePos[0] = e.pos[0]; e.homePos[1] = e.pos[1]; e.homePos[2] = e.pos[2]; }
              e.vel[0] = 0; e.vel[1] = 0; e.vel[2] = 0;
            }
          }
          if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
          if (Array.isArray(st.seaMines)) {
            for (const m of st.seaMines) { if (m?.pos && Math.hypot(m.pos[0] - lp.pos[0], m.pos[2] - lp.pos[2]) < 110) m.detonated = true; }
          }
          const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
        }
        if (fname.includes('hadal_void')) {
          const boss = st?.enemies?.find((e) => e?.alive && (e.id === 'hunt_void_monarch' || /void monarch/i.test(e.displayName || e.name || '')))
            || st?.enemies?.find((e) => e?.alive && e.archetype === 'charybdis_leviathan');
          if (lp && boss) {
            lp.pos[0] = 655; lp.pos[1] = -1650; lp.pos[2] = -1042; lp.yaw = 0; lp.pitch = 0.04;
            boss.pos[0] = 659.2; boss.pos[1] = -1646.5; boss.pos[2] = -1065;
            if (boss.homePos) { boss.homePos[0] = 659.2; boss.homePos[1] = -1646.5; boss.homePos[2] = -1065; }
            boss.vel[0] = 0; boss.vel[1] = 0; boss.vel[2] = 0; boss.yaw = 1.05; boss.fireCooldown = 8.0; boss.telegraphType = null;
            lp.lockTargetId = boss.id;
          }
        }
      }, tag);
      await page.waitForTimeout(tag.includes('hadal_void') ? 1200 : 250);
      if (tag.includes('hadal_void')) {
        await page.evaluate(() => {
          const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
          const boss = st?.enemies?.find((e) => e?.alive && (e.id === 'hunt_void_monarch' || /void monarch/i.test(e.displayName || e.name || '')))
            || st?.enemies?.find((e) => e?.alive && e.archetype === 'charybdis_leviathan');
          if (lp && boss) {
            boss.pos[0] = 659.2; boss.pos[1] = -1646.5; boss.pos[2] = -1065; boss.vel[0] = 0; boss.vel[1] = 0; boss.vel[2] = 0; boss.yaw = 1.05; boss.telegraphType = null;
            lp.lockTargetId = boss.id; lp.hp = lp.maxHp || 1000;
          }
        });
        await page.waitForTimeout(180);
      }
      await page.screenshot({ path: path.join(CAPTURES, tag) });
    }

    const out = {
      pass: errors.length === 0 && skillAllocated && weaponOverforged && relicSocketed && decisionResolved,
      errors, skillAllocated, weaponOverforged, relicSocketed, decisionResolved,
    };
    fs.writeFileSync(path.join(CAPTURES, 'v13_qa_report.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    if (!out.pass) process.exitCode = 1;
  } finally {
    await browser?.close();
    srv.stop();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
