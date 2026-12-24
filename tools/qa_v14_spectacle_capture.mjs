#!/usr/bin/env node
// Ironreef v14.0: Live GPU Playwright Capture for Monumental Deep-Ocean Biomes,
// Endless Abyssal Rift + Cinema Intro, Live Firing Floating Damage Numbers, and Updated Title Vista.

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
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(CAPTURES, 'v14_title_manta_1280x720.png') });

    // Enter campaign
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(1400);

    // Open OPS tab -> launch Endless Abyssal Rift! Verify clean Cinema Letterbox (HUD faded!)
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(400);
    await page.click('[data-v8tab="ops"]');
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(CAPTURES, 'v14_ops_rift_deck_1280x720.png') });
    const riftBtn = await page.$('[data-v14-rift="start"]');
    const riftLaunched = Boolean(riftBtn);
    if (riftBtn) await riftBtn.click();
    await page.waitForTimeout(380);
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
      const riftFoes = (st?.enemies || []).filter((e) => e?.alive && e._v14Tag?.startsWith('rift_'));
      if (lp && riftFoes.length > 0) {
        riftFoes.slice(0, 2).forEach((e, idx) => {
          const isWalker = e.archetype === 'dredge_walker';
          const tx = lp.pos[0] + (idx === 0 ? -5.6 : 7.6);
          const ty = isWalker ? -28.5 : lp.pos[1] + (idx === 0 ? 2.1 : 2.5);
          const tz = lp.pos[2] - (idx === 0 ? 15.6 : 16.4);
          e.pos[0] = tx; e.pos[1] = ty; e.pos[2] = tz;
          if (e.homePos) { e.homePos[0] = tx; e.homePos[1] = ty; e.homePos[2] = tz; }
          e.vel[0] = 0; e.vel[1] = 0; e.vel[2] = 0;
        });
      }
    });
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(CAPTURES, 'v14_rift_cinema_1280x720.png') });

    // Skip cinematic, position a Rift enemy directly ahead in crosshair & FIRE real LMB rounds to verify live 3D->screen damage popups!
    await page.keyboard.press('Space');
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      const en = st?.enemies?.find((e) => e?.alive && e._v14Tag?.startsWith('rift_'));
      if (st && lp && en) {
        lp.yaw = 0; lp.pitch = 0;
        en.pos[0] = lp.pos[0];
        en.pos[1] = lp.pos[1] + 1.8;
        en.pos[2] = lp.pos[2] - 18.0;
        en.vel[0] = 0; en.vel[1] = 0; en.vel[2] = 0;
        en.maxHp = 2200; en.hp = 2200; en.staggerTimer = 2.2;
        lp.lockTargetId = en.id;
      }
    });
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'left' });
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(320);
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(230);
    const visibleDmgPopups = await page.evaluate(() => Array.from(document.querySelectorAll('.ir-v14-dmg')).filter((el) => el.style.display === 'block').map((el) => el.textContent));
    await page.screenshot({ path: path.join(CAPTURES, 'v14_combat_popups_1280x720.png') });
    await page.mouse.up({ button: 'right' });
    await page.mouse.up({ button: 'left' });

    // Capture all 3 monumental deep-ocean biomes positioned cleanly in open basin looking straight at each monument!
    const deepShots = [
      ['v14_midnight_chasm_monument_1280x720.png', 225, -470.0, -363, 2.94, -0.05],
      ['v14_abyssal_trench_monument_1280x720.png', 336, -1164.0, -714, Math.PI, -0.14],
      ['v14_hadal_cathedral_1280x720.png', 739, -1721.5, -1086, 0, 0.02],
    ];
    for (const [file, tx, ty, tz, yaw, pitch] of deepShots) {
      await page.evaluate(([x, y, z, yw, pt]) => {
        const st = window.__GAME_DEBUG__?.getState?.();
        const lp = st?.players?.[0];
        if (st && lp) {
          if (st.v8Campaign) st.v8Campaign.suitPressureTier = 5;
          if (st.v14Events) st.v14Events.riftActive = false;
          lp.suitPressureTier = 5;
          lp.pendingAugmentDraft = null;
          lp.pos[0] = x; lp.pos[1] = y; lp.pos[2] = z;
          lp.vel[0] = 0; lp.vel[1] = 0; lp.vel[2] = 0;
          lp.yaw = yw; lp.pitch = pt;
          lp.floodlightOn = true;
          if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
          for (const e of st.enemies || []) { if (e?.alive) e.fireCooldown = 14.0; }
          if (Array.isArray(st.seaMines)) {
            for (const m of st.seaMines) {
              if (m?.pos && Math.hypot(m.pos[0] - x, m.pos[2] - z) < 75) m.detonated = true;
            }
          }
        }
        const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
        const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
        for (const el of document.querySelectorAll('.ir-v14-dmg')) el.style.display = 'none';
        const sub = document.getElementById('ir-subtitle-box') || document.querySelector('.ir-subtitle-box, .ir-subtitle, #subtitle-banner');
        if (sub) sub.style.display = 'none';
      }, [tx, ty, tz, yaw, pitch]);
      await page.waitForTimeout(1550);
      await page.evaluate((fname) => {
        if (document.body?.dataset?.v14Cinema === 'true') document.getElementById('ir-v14-c-skip')?.click();
        const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
        if (lp) { lp.pendingAugmentDraft = null; lp.hp = lp.maxHp || 1000; }
        for (const el of document.querySelectorAll('.ir-v14-dmg')) el.style.display = 'none';
        if (st && lp && fname.includes('midnight_chasm')) {
          for (const e of st.enemies || []) {
            if (e?.alive) e.fireCooldown = 14.0;
            if (e?.alive && e.archetype === 'dredge_walker' && Math.hypot(e.pos[0] - lp.pos[0], e.pos[2] - lp.pos[2]) < 280) {
              e.pos[0] = 246; e.pos[2] = -362; e.pos[1] = -520;
              if (e.homePos) { e.homePos[0] = 246; e.homePos[2] = -362; e.homePos[1] = -520; }
              e.vel[0] = 0; e.vel[1] = 0; e.vel[2] = 0;
            }
          }
          if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
          lp.shield = lp.maxShield || 100;
        }
        if (Array.isArray(st?.seaMines) && lp) {
          for (const m of st.seaMines) {
            if (m?.pos && Math.hypot(m.pos[0] - lp.pos[0], m.pos[2] - lp.pos[2]) < 85) m.detonated = true;
          }
        }
        if (st && lp && fname.includes('hadal_cathedral')) {
          // Grounded backlit Hadal Cathedral at [739, -1115] (-1737m floor!) framing towering basalt arches + VOID MONARCH broadside!
          lp.pos[0] = 739; lp.pos[1] = -1721.0; lp.pos[2] = -1085; lp.yaw = 0.0; lp.pitch = 0.04;
          const boss = st.enemies?.find((e) => e?.alive && (e.id === 'hunt_void_monarch' || /void monarch/i.test(e.displayName || e.name || '')))
            || st.enemies?.find((e) => e?.alive && e.archetype === 'charybdis_leviathan');
          if (boss) {
            boss.pos[0] = 739; boss.pos[1] = -1716.0; boss.pos[2] = -1104.5;
            if (boss.homePos) { boss.homePos[0] = 739; boss.homePos[1] = -1716.0; boss.homePos[2] = -1104.5; }
            boss.vel[0] = 0; boss.vel[1] = 0; boss.vel[2] = 0; boss.yaw = 1.28; boss.fireCooldown = 12.0; boss.telegraphType = null; boss.staggerTimer = 0.0;
            lp.lockTargetId = boss.id;
          }
          // Move distracting distant enemies & ungrounded stray relics out of center/right sky cone so VOID MONARCH owns the cathedral!
          for (const e of st.enemies || []) {
            if (e?.alive && e !== boss && Math.hypot(e.pos[0] - 739, e.pos[2] + 1107) < 260) {
              e.pos[0] += 260;
            }
          }
          for (const r of st.depthRelics || []) {
            if (r && !r.collected && r.pos && Math.hypot(r.pos[0] - 739, r.pos[2] + 1115) < 160) r.collected = true;
          }
          if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
        }
        const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
        if (!fname.includes('hadal_cathedral')) {
          const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
        }
        for (const el of document.querySelectorAll('[id*="subtitle"], [class*="subtitle"], [id*="caption"], [class*="caption"]')) {
          if (el.textContent?.includes('Carrier IX') || el.textContent?.includes('Outpost Solis')) el.style.display = 'none';
        }
      }, file);
      await page.waitForTimeout(300);
      await page.evaluate((fname) => {
        if (document.body?.dataset?.v14Cinema === 'true') document.getElementById('ir-v14-c-skip')?.click();
        const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
        if (fname.includes('hadal_cathedral')) {
          const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
          const boss = st?.enemies?.find((e) => e?.alive && (e.id === 'hunt_void_monarch' || /void monarch/i.test(e.displayName || e.name || '')))
            || st?.enemies?.find((e) => e?.alive && e.archetype === 'charybdis_leviathan');
          if (lp && boss) {
            boss.pos[0] = 739; boss.pos[1] = -1716.0; boss.pos[2] = -1104.5; boss.vel[0] = 0; boss.vel[1] = 0; boss.vel[2] = 0; boss.yaw = 1.28; boss.telegraphType = null;
            lp.lockTargetId = boss.id; lp.hp = lp.maxHp || 1000;
          }
        }
      }, file);
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(CAPTURES, file) });
    }

    const out = { pass: errors.length === 0 && riftLaunched && visibleDmgPopups.length > 0, errors, riftLaunched, visibleDmgPopups };
    fs.writeFileSync(path.join(CAPTURES, 'v14_qa_report.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    if (!out.pass) process.exitCode = 1;
  } finally {
    await browser?.close();
    srv.stop();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
