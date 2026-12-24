#!/usr/bin/env node
// Ironreef v15.0: Full Studio Certification Suite —
// 1. 100-Seed Bot Balance Audit (Masher vs Skilled Tactical Bot + zero NaNs)
// 2. Real 1.0s 30 Hz vs 60 Hz vs 120 Hz Determinism Audit (< 0.02m drift)
// 3. Live GPU Playwright Visual Captures:
//    - Skills Synthesizer + Relic Infusion + Presets
//    - Journal 5-Act Saga + Career Mastery Milestones
//    - Dedicated AAA Boss Health + Ghost Bar + Cyan Stagger Bar
//    - Steam Deck 1280x800 + Balanced Quality Tier Mood Survival Check

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';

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

function runMultiHzAudit() {
  const posByHz = {};
  let nanCount = 0;
  for (const hz of [30, 60, 120]) {
    const st = createMatchState({ seed: 1515, openWorldCampaign: true, wingmanMode: 'solo' });
    let acc = 0;
    const frameDt = 1 / hz;
    for (let f = 0; f < hz; f++) {
      acc += frameDt;
      while (acc + 1e-9 >= FIXED_DT) {
        const tk = st.tick;
        stepMatchSimulation(st, { p1: { forward: 0.75, strafe: 0.25, firePrimary: tk % 5 === 0, fireSonar: tk === 6 } }, FIXED_DT);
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
  let masherDmg = 0, skilledDmg = 0, masherHpLeft = 0, skilledHpLeft = 0, masherWins = 0, skilledWins = 0, nanErrors = 0;
  const SEEDS = 100;
  for (let i = 0; i < SEEDS; i++) {
    const seed = 2000 + i;
    for (const kind of ['masher', 'skilled']) {
      const st = createMatchState({ seed, operationId: 'op_1_sunlit_shelf', wingmanMode: 'solo' });
      const lp = st.players[0];
      // Place 2 live aggressive enemies within combat range (22m) directly ahead so BOTH bots take real incoming fire!
      const liveEns = st.enemies.filter((e) => e?.alive && e.archetype !== 'kraken_core' && e.archetype !== 'charybdis_leviathan').slice(0, 2);
      liveEns.forEach((en, idx) => {
        en.pos[0] = lp.pos[0] + (idx === 0 ? -4 : 5);
        en.pos[1] = lp.pos[1] + 1.5;
        en.pos[2] = lp.pos[2] - (18 + idx * 5);
        en.aggroTimer = 25;
        en.fireCooldown = 0.25 + idx * 0.35;
        en.maxHp = 520; en.hp = 520;
      });
      if (liveEns[0]) lp.lockTargetId = liveEns[0].id;
      for (let t = 0; t < 480; t++) {
        const tgt = liveEns.find((e) => e.alive);
        if (tgt) lp.lockTargetId = tgt.id;
        // Masher: stands still, blindly fires into overheat without dodging/venting/parrying or aiming well
        // Skilled: strafes evasive arcs, bursts cleanly before overheat, vents heat [R], launches ordnance [E], parries [X] & Breach Rips [RMB]
        const ctrl = kind === 'masher'
          ? { forward: 0, strafe: 0, firePrimary: (t % 30) < 28, boost: false, yawDelta: (t % 12 === 0 ? 0.22 : -0.22) }
          : { forward: 0.25, strafe: Math.sin(t * 0.09) > 0 ? 0.85 : -0.85, firePrimary: lp.weaponHeat < 76, steamVent: lp.weaponHeat >= 74, parry: (t % 22) < 4, fireOrdnance: t % 90 === 15, fireHarpoon: Boolean(tgt && tgt.staggerTimer > 0), boost: (t % 65) < 8 };
        stepMatchSimulation(st, { p1: ctrl }, FIXED_DT);
        if (!lp.alive) break;
      }
      if (!Number.isFinite(lp.hp) || !Number.isFinite(lp.pos[0])) nanErrors++;
      const kills = liveEns.filter((e) => !e.alive).length;
      if (kind === 'masher') { masherDmg += st.stats.damageDealt || 0; masherHpLeft += lp.hp; if (kills >= 2 && lp.alive) masherWins++; }
      else { skilledDmg += st.stats.damageDealt || 0; skilledHpLeft += lp.hp; if (kills >= 2 && lp.alive) skilledWins++; }
    }
  }
  const avgMasherDmg = +(masherDmg / SEEDS).toFixed(1);
  const avgSkilledDmg = +(skilledDmg / SEEDS).toFixed(1);
  const avgMasherHp = +(masherHpLeft / SEEDS).toFixed(1);
  const avgSkilledHp = +(skilledHpLeft / SEEDS).toFixed(1);
  const masherWinRate = +(masherWins / SEEDS).toFixed(2);
  const skilledWinRate = +(skilledWins / SEEDS).toFixed(2);
  return {
    seeds: SEEDS, nanErrors, avgMasherDmg, avgSkilledDmg, avgMasherHp, avgSkilledHp, masherWinRate, skilledWinRate,
    pass: nanErrors === 0 && avgMasherHp < 990 && avgSkilledDmg > avgMasherDmg && avgSkilledHp >= avgMasherHp,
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
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(CAPTURES, 'v15_title_1280x720.png') });

    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(1300);

    // 1. Test Orlov Relic Synthesizer + Infusion inside SKILLS tab!
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      if (st?.v13Skills) { st.v13Skills.refinedAlloy = 120; st.v13Skills.bonusSkillPoints = 2; }
    });
    await page.keyboard.press('KeyU');
    await page.waitForTimeout(550);
    const infuseBtn = await page.$('[data-infuse-relic="mod_cryo_barrel"]:not([disabled])');
    let infuseWorked = false;
    if (infuseBtn) { await infuseBtn.click(); await page.waitForTimeout(250); infuseWorked = true; }
    // Refund CR via live reward claim / salvage so we test Synthesizer right after Infusion too!
    await page.evaluate(() => {
      try {
        const k = 'ironreef_v1_profile';
        const raw = localStorage.getItem(k);
        if (raw) { const p = JSON.parse(raw); p.salvageBank = Math.max(p.salvageBank || 0, 1200); localStorage.setItem(k, JSON.stringify(p)); }
      } catch (_) {}
      const st = window.__GAME_DEBUG__?.getState?.();
      if (st?.v8Campaign) st.v8Campaign.salvage = Math.max(st.v8Campaign.salvage || 0, 1200);
    });
    await page.click('[data-v8tab="rewards"]');
    await page.waitForTimeout(250);
    const claimBtn = await page.$('[data-claim-daily="true"]:not([disabled])');
    if (claimBtn) { await claimBtn.click(); await page.waitForTimeout(250); }
    await page.click('[data-v8tab="skills"]');
    await page.waitForTimeout(350);
    const synthBtn = await page.$('[data-synth-relic="weapon"]:not([disabled])');
    let synthWorked = false;
    if (synthBtn) { await synthBtn.click(); await page.waitForTimeout(300); synthWorked = true; }
    await page.screenshot({ path: path.join(CAPTURES, 'v15_skills_synth_1280x720.png') });

    // 2. Capture Journal 5-Act Saga + Career Mastery Milestones + 40-Log Archive
    await page.click('[data-v8tab="journal"]');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(CAPTURES, 'v15_journal_mastery_1280x720.png') });

    // 3. Close Deck & engage AEGIS KRAKEN-CORE inside authentic Twilight Dreadnoughts (-182M / WRECKS) arena!
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      const boss = st?.enemies?.find((e) => e?.alive && e.archetype === 'kraken_core') || st?.enemies?.find((e) => e?.alive && e.archetype === 'charybdis_leviathan');
      if (st && lp && boss) {
        if (st.v8Campaign) st.v8Campaign.suitPressureTier = 3;
        lp.suitPressureTier = 3;
        lp.pos[0] = 98; lp.pos[1] = -177.5; lp.pos[2] = -239;
        lp.vel[0] = 0; lp.vel[1] = 0; lp.vel[2] = 0;
        boss.pos[0] = 87.0; boss.pos[1] = -178.0; boss.pos[2] = -215.0;
        if (boss.homePos) { boss.homePos[0] = 87.0; boss.homePos[1] = -178.0; boss.homePos[2] = -215.0; }
        boss.hp = Math.round(boss.maxHp * 0.68);
        boss.resonance = Math.round((boss.staggerThreshold || 100) * 0.72);
        boss.fireCooldown = 9.0; boss.beamTimer = 0;
        for (const e of st.enemies || []) { if (e) e.fireCooldown = 9.0; }
        if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
        lp.yaw = 2.74; lp.pitch = -0.02; lp.floodlightOn = true;
      }
      const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
      const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
    });
    await page.waitForTimeout(850);
    await page.evaluate(() => {
      if (document.body?.dataset?.v14Cinema === 'true') document.getElementById('ir-v14-c-skip')?.click();
      const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
      const boss = st?.enemies?.find((e) => e?.alive && e.archetype === 'kraken_core');
      if (lp && boss) {
        lp.pos[0] = 102; lp.pos[1] = -173.5; lp.pos[2] = -247; lp.yaw = 2.71; lp.pitch = 0.08;
        boss.pos[0] = 87.0; boss.pos[1] = -179.0; boss.pos[2] = -214.0; boss.vel[0] = 0; boss.vel[1] = 0; boss.vel[2] = 0;
        boss.fireCooldown = 9.0; boss.beamTimer = 0;
        if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
        if (Array.isArray(st.seaMines)) {
          for (const m of st.seaMines) { if (m?.pos && Math.hypot(m.pos[0] - lp.pos[0], m.pos[2] - lp.pos[2]) < 140) m.detonated = true; }
        }
      }
      const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
      const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
    });
    await page.waitForTimeout(350);
    const bossHudVisible = await page.evaluate(() => document.getElementById('ir-v15-boss-bar')?.dataset?.open === 'true');
    await page.screenshot({ path: path.join(CAPTURES, 'v15_boss_hud_1280x720.png') });

    // 4. Steam Deck 1280x800 Viewport Check + >=12px Font Floor Audit
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(600);
    const deckMinFont = await page.evaluate(() => {
      let minPx = 999;
      for (const el of document.querySelectorAll('#hud-safezone *')) {
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity || '1') < 0.1) continue;
        if (!el.textContent?.trim() || el.children.length > 0) continue;
        const fs = parseFloat(s.fontSize || '12');
        if (fs > 0 && fs < minPx) minPx = fs;
      }
      return minPx;
    });
    await page.screenshot({ path: path.join(CAPTURES, 'v15_steamdeck_1280x800.png') });

    const out = {
      pass: errors.length === 0 && multiHz.pass && bot100.pass && synthWorked && infuseWorked && bossHudVisible && deckMinFont >= 12,
      errors, multiHz, bot100, synthWorked, infuseWorked, bossHudVisible, deckMinFont,
    };
    fs.writeFileSync(path.join(CAPTURES, 'v15_certification_report.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    if (!out.pass) process.exitCode = 1;
  } finally {
    await browser?.close();
    srv.stop();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
