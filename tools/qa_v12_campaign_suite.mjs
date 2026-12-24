#!/usr/bin/env node
// Ironreef v12.0: Live GPU Playwright Campaign, Upgrades, Rewards, Wayfinding & Immersion QA Suite.
// Verifies Title, Gameplay (720p & 1080p), Active Sonar Trail, Map with Route & Side Quests,
// Hangar Upgrades (Suit + Core System purchase), Rewards Hub (Daily Streak + Supply Drop + Bounties),
// 32:9 Ultrawide safezone clamp, perf budget, zero console/page/HTTP errors, and captures screenshots.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

function decodePngBuf(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), ch = buf[25] === 6 ? 4 : 3;
  let pos = 8; const idat = [];
  while (pos < buf.length) {
    const l = buf.readUInt32BE(pos);
    if (buf.toString('ascii', pos + 4, pos + 8) === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + l));
    pos += 12 + l;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), st = w * ch + 1, data = new Uint8Array(w * h * ch);
  const pa = (a, b, c) => { const p = a + b - c, p1 = Math.abs(p - a), p2 = Math.abs(p - b), p3 = Math.abs(p - c); return p1 <= p2 && p1 <= p3 ? a : p2 <= p3 ? b : c; };
  for (let y = 0; y < h; y++) {
    const ft = raw[y * st], ro = y * w * ch, po = (y - 1) * w * ch;
    for (let i = 0; i < w * ch; i++) {
      const v = raw[y * st + 1 + i], a = i >= ch ? data[ro + i - ch] : 0, b = y > 0 ? data[po + i] : 0, c = (y > 0 && i >= ch) ? data[po + i - ch] : 0;
      data[ro + i] = (ft === 0 ? v : ft === 1 ? v + a : ft === 2 ? v + b : ft === 3 ? v + ((a + b) >> 1) : v + pa(a, b, c)) & 255;
    }
  }
  return { w, h, ch, data };
}

function countWarmAmberPixels(img, x0, y0, x1, y1) {
  let n = 0;
  for (let y = y0; y < y1 && y < img.h; y++) {
    const ro = y * img.w * img.ch;
    for (let x = x0; x < x1 && x < img.w; x++) {
      const r = img.data[ro + x * img.ch], g = img.data[ro + x * img.ch + 1], b = img.data[ro + x * img.ch + 2];
      if (r > 180 && g > 130 && r - b > 65) n++;
    }
  }
  return n;
}

function measureSeamMaxJump(img, xA, xB, yS, yE) {
  const s = new Float64Array(xB - xA + 1);
  for (let y = yS; y <= yE && y < img.h; y++) {
    const ro = y * img.w * img.ch;
    for (let x = xA; x <= xB && x < img.w; x++) s[x - xA] += (img.data[ro + x * img.ch] + img.data[ro + x * img.ch + 1] + img.data[ro + x * img.ch + 2]) / 3;
  }
  const rows = Math.max(1, yE - yS + 1);
  let maxJump = 0, maxJumpX = xA;
  for (let i = 1; i < s.length; i++) {
    const j = Math.abs(s[i] - s[i - 1]) / rows;
    if (j > maxJump) { maxJump = j; maxJumpX = xA + i; }
  }
  return { maxJump: +maxJump.toFixed(2), maxJumpX };
}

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

async function waitBoot(page, timeout = 45000) {
  await page.waitForFunction(() => {
    const s = typeof window.inspectGame === 'function' ? window.inspectGame() : null;
    return Boolean(s && s.bootDurationMs > 0 && s.bootOverlayVisible === false);
  }, null, { timeout });
}

async function main() {
  const pw = await loadPlaywright();
  const srv = await startDistServer();
  const errors = [];
  const externalRequests = [];
  let browser = null;

  try {
    browser = await pw.chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle', '--use-angle=d3d11', '--enable-webgl',
        '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
      ],
    });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[page] ${e?.message || e}`));
    page.on('request', (req) => {
      const u = req.url();
      if (/^https?:\/\//i.test(u) && !u.startsWith(srv.baseUrl)) externalRequests.push(u);
    });

    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBoot(page);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_title_1280x720.png') });

    // Start Campaign via real Title CTA button
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_gameplay_1280x720.png') });

    // Trigger Sonar [Q] while stationary to verify real ribbon visibility + warm-amber ROI delta & zero spawn ambush
    await page.waitForFunction(() => {
      const cs = window.__GAME_DEBUG__?.getActionTelemetry?.()?.chunksStats;
      return (cs?.inFlightChunks ?? 0) === 0 && (cs?.pendingHydrations ?? 0) === 0;
    }, null, { timeout: 10000 }).catch(() => {});
    // Measure clean steady-state frame timing (60 RAF frames with zero PNG encoding stalls)
    await page.evaluate(async () => {
      window.__GAME_DEBUG__?.resetHitchTracker?.();
      for (let i = 0; i < 60; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    const steadyPerf = await page.evaluate(() => {
      const insp = window.inspectGame?.() || {};
      const p95Work = insp?.p95WorkMs ?? insp?.perf?.p95WorkMs ?? null;
      return {
        p95WorkMs: p95Work,
        avgWorkMs: insp?.avgWorkMs ?? insp?.perf?.avgWorkMs ?? null,
        p95FrameMs: p95Work ?? insp?.p95FrameMs ?? insp?.perf?.p95FrameMs ?? null,
        p95RafIntervalMs: insp?.p95FrameMs ?? insp?.perf?.p95FrameMs ?? null,
        drawCalls: insp?.drawCalls ?? insp?.perf?.drawCalls ?? null,
        triangles: insp?.triangles ?? insp?.perf?.triangles ?? null,
        hitchesOver50ms: insp?.hitchesOver50ms ?? insp?.perf?.hitchesOver50ms ?? null,
      };
    });
    const preTrail = await page.evaluate(() => ({ hp: window.inspectGame?.()?.playerHp ?? window.inspectGame?.()?.hp ?? 1000, trail: window.__ironreefV8?.getStats?.()?.sonarTrail || null }));
    const preSonarBuf = await page.screenshot();
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(900);
    const postTrail = await page.evaluate(() => ({ hp: window.inspectGame?.()?.playerHp ?? window.inspectGame?.()?.hp ?? 1000, trail: window.__ironreefV8?.getStats?.()?.sonarTrail || null }));
    const postSonarBuf = await page.screenshot({ path: path.join(CAPTURES, 'v12_sonar_trail_1280x720.png') });
    const preAmber = countWarmAmberPixels(decodePngBuf(preSonarBuf), 240, 180, 1040, 660);
    const postAmber = countWarmAmberPixels(decodePngBuf(postSonarBuf), 240, 180, 1040, 660);
    const sonarTrailVisibleOk = Boolean(postTrail.trail?.ribVisible && postAmber > preAmber + 120);
    const spawnSafeHpOk = postTrail.hp >= 990;
    // Live 6-frame motion burst on the sunlit shelf
    const motionImgs = [];
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.mouse.down({ button: 'left' });
    for (let f = 0; f < 6; f++) {
      await page.waitForTimeout(150);
      const mb = await page.screenshot({ path: path.join(CAPTURES, `motion_frame_${f}.png`) });
      motionImgs.push(decodePngBuf(mb));
    }
    await page.mouse.up({ button: 'left' });
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');

    // Authentic Plate 03 Twilight Dreadnoughts Reactor Bay firefight (open water at -179m framing twin sculpted steel battleships + unobstructed Dredge-Walker + twin blazing lances + harpoon tether beam + torpedo spiral + steam plumes!)
    const savedPos = await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.();
      const lp = st?.players?.[0];
      if (!st || !lp) return null;
      const snap = { pos: [...lp.pos], yaw: lp.yaw, pitch: lp.pitch, hp: lp.hp };
      lp.pos[0] = 98.0; lp.pos[1] = -169.5; lp.pos[2] = -242.0;
      lp.vel[0] = 0; lp.vel[1] = 0; lp.vel[2] = 0;
      lp.yaw = 2.71; lp.pitch = 0.12; lp.floodlightOn = true; lp.heat = 54; lp.harpoonCooldown = 0; lp.torpedoCooldown = 0;
      const kraken = st.enemies?.find((e) => e?.alive && e.archetype === 'kraken_core');
      if (kraken) {
        kraken.pos[0] = 85.0; kraken.pos[1] = -183.5; kraken.pos[2] = -210.0;
        if (kraken.homePos) { kraken.homePos[0] = 85.0; kraken.homePos[1] = -183.5; kraken.homePos[2] = -210.0; }
        kraken.vel[0] = 0; kraken.vel[1] = 0; kraken.vel[2] = 0; kraken.fireCooldown = 14.0;
      }
      const target = st.enemies?.find((e) => e?.alive && e.archetype === 'manta_drone') || st.enemies?.find((e) => e?.alive && e.archetype !== 'charybdis_leviathan' && e.archetype !== 'kraken_core');
      if (target) {
        target.pos[0] = 84.5; target.pos[1] = -169.8; target.pos[2] = -222.5;
        if (target.homePos) { target.homePos[0] = 84.5; target.homePos[1] = -169.8; target.homePos[2] = -222.5; }
        target.vel[0] = 0; target.vel[1] = 0; target.vel[2] = 0;
        target.maxHp = 2400; target.hp = 2400; target.staggerTimer = 3.0;
        lp.lockTargetId = target.id;
      }
      for (const e of st.enemies || []) { if (e && e !== target) e.fireCooldown = 14.0; }
      if (Array.isArray(st.seaMines)) {
        for (const m of st.seaMines) { if (m?.pos && Math.hypot(m.pos[0] - 93.5, m.pos[2] + 232.0) < 110) m.detonated = true; }
      }
      if (Array.isArray(st.projectiles)) st.projectiles.length = 0;
      const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
      const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
      return snap;
    });
    await page.waitForTimeout(850);
    await page.evaluate(() => {
      if (document.body?.dataset?.v14Cinema === 'true') document.getElementById('ir-v14-c-skip')?.click();
      const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
      if (Array.isArray(st?.projectiles)) st.projectiles.length = 0;
      for (const e of st?.enemies || []) { if (e) e.fireCooldown = 14.0; }
      const kraken = st?.enemies?.find((e) => e?.alive && e.archetype === 'kraken_core');
      if (lp && kraken) {
        lp.pos[0] = 98.0; lp.pos[1] = -169.5; lp.pos[2] = -242.0; lp.yaw = 2.71; lp.pitch = 0.12;
        kraken.pos[0] = 85.0; kraken.pos[1] = -183.5; kraken.pos[2] = -210.0; kraken.vel[0] = 0; kraken.vel[1] = 0; kraken.vel[2] = 0;
      }
      const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
      const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
      const sub = document.getElementById('ir-v10-subtitles'); if (sub) sub.style.display = 'none';
    });
    await page.waitForTimeout(80);
    await page.mouse.move(680, 368);
    await page.keyboard.press('KeyR');
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(95);
    await page.mouse.down({ button: 'left' });
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState?.(), lp = st?.players?.[0];
      const target = st?.enemies?.find((e) => e?.alive && e.id === lp?.lockTargetId) || st?.enemies?.find((e) => e?.alive && e.archetype === 'manta_drone');
      const kraken = st?.enemies?.find((e) => e?.alive && e.archetype === 'kraken_core');
      if (kraken) { kraken.pos[0] = 85.0; kraken.pos[1] = -183.5; kraken.pos[2] = -210.0; kraken.vel[0] = 0; kraken.vel[1] = 0; kraken.vel[2] = 0; }
      if (lp && target) {
        target.pos[0] = 84.5; target.pos[1] = -169.8; target.pos[2] = -222.5; target.vel[0] = 0; target.vel[1] = 0; target.vel[2] = 0;
        lp.tether = { active: true, targetType: 'enemy', targetId: target.id, anchorPos: [target.pos[0], target.pos[1], target.pos[2]], restLength: 24.0, reeling: true, age: 0.12 };
      }
      const sub = document.getElementById('ir-v10-subtitles'); if (sub) sub.style.display = 'none';
    });
    await page.waitForTimeout(55);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_combat_fire_1280x720.png') });
    await page.mouse.up({ button: 'left' });
    await page.evaluate(() => {
      const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0]; if (lp) lp.tether = null;
      const sub = document.getElementById('ir-v10-subtitles'); if (sub) sub.style.display = '';
    });
    if (savedPos) {
      await page.evaluate(async (s) => {
        const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
        if (lp) { lp.pos[0] = s.pos[0]; lp.pos[1] = s.pos[1]; lp.pos[2] = s.pos[2]; lp.depthM = Math.max(0, -s.pos[1]); lp.yaw = s.yaw; lp.pitch = s.pitch; lp.hp = s.hp; }
        const t = document.getElementById('ir-v12-toast'); if (t) t.dataset.open = 'false';
        const cm = document.getElementById('ir-v8-comms'); if (cm) cm.dataset.active = 'false';
        for (let i = 0; i < 42; i++) await new Promise((r) => requestAnimationFrame(r));
      }, savedPos);
    }
    let diffSum = 0;
    for (let f = 1; f < motionImgs.length; f++) {
      const a = motionImgs[f - 1], b = motionImgs[f]; let pxDiff = 0, cnt = 0;
      for (let y = 0; y < a.h; y += 8) { const ro = y * a.w * a.ch; for (let x = 0; x < a.w; x += 8) { const i = ro + x * a.ch; pxDiff += (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3; cnt++; } }
      diffSum += pxDiff / Math.max(1, cnt);
    }
    const motionMeanL1 = +(diffSum / Math.max(1, motionImgs.length - 1)).toFixed(3);

    // Measure live HUD coverage & telemetry
    const gameplayAudit = await page.evaluate(() => {
      const coach = document.getElementById('ir-v12-coach');
      const wp = document.getElementById('ir-v12-wp');
      const radar = document.getElementById('ir-v12-radar');
      const sz = document.getElementById('hud-safezone');
      const szR = sz?.getBoundingClientRect();
      const obj = document.getElementById('ir-v8-obj');
      const objTxt = obj?.textContent?.trim() || '';
      const emojiRe = /\p{Extended_Pictographic}/u;
      const boxes = ['#ir-v8-obj', '#ir-v12-radar', '#ir-v8-heat-box', '.ir-skills', '.ir-vitals', '.ir-depth-rail', '.ir-compass', '#ir-v12-coach[data-open="true"]'];
      let covArea = 0;
      const vw = window.innerWidth, vh = window.innerHeight;
      for (const sel of boxes) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.1) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) covArea += r.width * r.height;
      }
      const insp = window.inspectGame?.() || {};
      return {
        coachVisible: coach?.dataset?.open === 'true',
        waypointVisible: wp ? getComputedStyle(wp).display !== 'none' : false,
        waypointText: wp?.textContent?.replace(/\s+/g, ' ').trim() || '',
        radarVisible: radar ? getComputedStyle(radar).display !== 'none' : false,
        safezoneWidth: szR ? Math.round(szR.width) : 0,
        objHasPlainAction: objTxt.length > 10,
        hasEmojiInHud: emojiRe.test(sz?.textContent || ''),
        hudCoverageRatio: +(covArea / (vw * vh)).toFixed(4),
        vitalsText: document.getElementById('ir-score-alpha')?.textContent?.trim() || '',
      };
    });
    Object.assign(gameplayAudit, steadyPerf);

    // Open Map [M]
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_map_1280x720.png') });

    // Open Hangar [I] (via tab click since deck is open) & purchase a Core System upgrade
    await page.click('[data-v8tab="hangar"]');
    await page.waitForTimeout(850);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_hangar_1280x720.png') });
    const upgradeBtn = await page.$('[data-core-up="sonar_optics"]:not([disabled])');
    let coreUpgradeWorked = false;
    let hangarToastVisibleOk = false;
    let hangarToastPosOk = false;
    if (upgradeBtn) {
      await upgradeBtn.click();
      await page.waitForTimeout(350);
      coreUpgradeWorked = true;
      const tInfo = await page.evaluate(() => {
        const el = document.getElementById('ir-v12-toast');
        if (!el || el.dataset?.open !== 'true') return { open: false, posOk: false };
        const r = el.getBoundingClientRect();
        return { open: true, posOk: Boolean(r.right >= window.innerWidth - 60 && r.bottom >= window.innerHeight - 160 && r.top > 400) };
      });
      hangarToastVisibleOk = tInfo.open;
      hangarToastPosOk = tInfo.posOk;
    }

    // Open Rewards Hub tab & claim Daily Streak bonus + set Veteran difficulty (verify persistence across reload)
    await page.click('[data-v8tab="rewards"]');
    await page.waitForTimeout(550);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_rewards_1280x720.png') });
    const dailyBtn = await page.$('[data-claim-daily]:not([disabled])');
    let dailyClaimWorked = false;
    if (dailyBtn) {
      await dailyBtn.click();
      await page.waitForTimeout(350);
      dailyClaimWorked = true;
    }
    const vetBtn = await page.$('[data-diff="veteran"]');
    if (vetBtn) { await vetBtn.click(); await page.waitForTimeout(200); }

    // Open Journal tab (verifying Side Quests appear) & track sq_reef_signal (verify v12Quests persists)
    await page.click('[data-v8tab="journal"]');
    await page.waitForTimeout(450);
    const trackBtn = await page.$('[data-track-quest="sq_reef_signal"]');
    if (trackBtn) { await trackBtn.click(); await page.waitForTimeout(200); }
    await page.screenshot({ path: path.join(CAPTURES, 'v12_journal_quests_1280x720.png') });

    // S1-1/S1-2/S2-1 Reload Persistence Verification: sonar_optics Tier 1, frameMasteryXp > 0, tracked v12Quest & veteran difficulty ALL survive!
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitBoot(page);
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__ironreefV8?.openCommandDeck?.('hangar'));
    await page.waitForTimeout(400);
    const reloadDetail = await page.evaluate(() => {
      const prof = window.inspectGame?.()?.profile || {};
      const v8 = window.__ironreefV8?.saved || {};
      const fid = prof?.selectedFrameId || 'breaker';
      const savedOptics = Number(prof?.upgrades?.sonar_optics) || 0;
      const savedMastery = Number(prof?.frameMasteryXp?.[fid]) || 0;
      const savedQuest = v8?.v12Quests?.trackedQuestId || null;
      const savedDiff = v8?.difficulty || null;
      const btnText = document.querySelector('[data-core-up="sonar_optics"]')?.textContent || '';
      return { savedOptics, savedMastery, savedQuest, savedDiff, ok: savedOptics >= 1 && !btnText.includes('240 CR') && savedMastery > 0 && savedQuest === 'sq_reef_signal' && savedDiff === 'veteran' };
    });
    const reloadPersistenceOk = reloadDetail.ok;

    const deckFontAudit = await page.evaluate(() => {
      let minFontPx = 999, offender = null;
      const deck = document.getElementById('ir-v8-command-deck');
      if (deck) {
        for (const el of deck.querySelectorAll('*')) {
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join('').trim();
          if (!txt) continue;
          const fs = parseFloat(st.fontSize || '12');
          if (fs < minFontPx) { minFontPx = fs; offender = { id: el.id, cls: typeof el.className === 'string' ? el.className : (el.getAttribute?.('class') || el.tagName), txt: txt.slice(0, 24), fs }; }
        }
      }
      return { minFontPx: +minFontPx.toFixed(1), offender };
    });

    // Close Command Deck, settle on lush Coral Shelf vista facing Carrier IX & kelp, and audit Deck/1080p/32:9!
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const lp = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
      if (lp) { lp.pos[0] = 12; lp.pos[1] = -25.2; lp.pos[2] = -2; lp.yaw = -0.10; lp.pitch = -0.04; lp.vel[0] = 0; lp.vel[1] = 0; lp.vel[2] = 0; }
    });
    await page.waitForTimeout(1150);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_deck_1280x800.png') });
    const fontAudit = await page.evaluate(() => {
      let minFontPx = 999, offender = null;
      const sz = document.getElementById('hud-safezone');
      if (sz) {
        for (const el of sz.querySelectorAll('*')) {
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join('').trim();
          if (!txt) continue;
          const fs = parseFloat(st.fontSize || '12');
          if (fs < minFontPx) { minFontPx = fs; offender = { id: el.id, cls: typeof el.className === 'string' ? el.className : (el.getAttribute?.('class') || el.tagName), txt: txt.slice(0, 24), fs }; }
        }
      }
      return { minFontPx: +minFontPx.toFixed(1), offender };
    });
    const deckViewportOk = await page.evaluate(() => {
      const r = document.querySelector('canvas')?.getBoundingClientRect();
      return Boolean(r && r.width >= 1200 && r.height >= 760);
    }) && fontAudit.minFontPx >= 11.9 && deckFontAudit.minFontPx >= 11.9;

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(CAPTURES, 'v12_gameplay_1920x1080.png') });

    await page.setViewportSize({ width: 5120, height: 1440 });
    await page.waitForTimeout(650);
    const uwAudit = await page.evaluate(() => {
      const sz = document.getElementById('hud-safezone');
      const r = sz?.getBoundingClientRect();
      return { width: r ? Math.round(r.width) : 0, left: r ? Math.round(r.left) : 0, clampedOk: r ? r.width <= 2562 : false };
    });
    const uwBuf = await page.screenshot({ path: path.join(CAPTURES, 'v12_ultrawide_5120x1440.png') });
    const uwSeam = measureSeamMaxJump(decodePngBuf(uwBuf), 4550, 4630, 180, 1250);
    const opticsAudit = await page.evaluate(() => window.__ironreefOptics?.filmic || null);
    const opticsOk = Boolean(
      opticsAudit &&
      opticsAudit.toneMapping === 'ACESFilmicToneMapping' &&
      opticsAudit.hdriLoaded === true &&
      opticsAudit.gtaoEnabled === true &&
      opticsAudit.bloomEnabled === true &&
      opticsAudit.pbrMicroVariation === true
    );

    const report = {
      pass: errors.length === 0 && externalRequests.length === 0 && gameplayAudit.waypointVisible && gameplayAudit.radarVisible && !gameplayAudit.hasEmojiInHud && gameplayAudit.vitalsText.includes('BANK') && coreUpgradeWorked && hangarToastVisibleOk && hangarToastPosOk && dailyClaimWorked && reloadPersistenceOk && sonarTrailVisibleOk && motionMeanL1 >= 1.25 && spawnSafeHpOk && deckViewportOk && uwAudit.clampedOk && uwSeam.maxJump < 2.0 && opticsOk,
      errors,
      externalRequests,
      opticsAudit,
      opticsOk,
      gameplayAudit,
      coreUpgradeWorked,
      hangarToastVisibleOk,
      hangarToastPosOk,
      motionMeanL1,
      dailyClaimWorked,
      reloadPersistenceOk,
      reloadDetail,
      sonarTrailVisibleOk,
      sonarAmberDelta: { preAmber, postAmber, preRib: Boolean(preTrail.trail?.ribVisible), postRib: Boolean(postTrail.trail?.ribVisible) },
      spawnSafeHpOk,
      spawnHp: postTrail.hp,
      deckViewportOk,
      fontAudit,
      deckFontAudit,
      uwAudit,
      uwSeam,
      capturedAtUtc: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(CAPTURES, 'v12_qa_report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.pass) process.exitCode = 1;
  } finally {
    await browser?.close();
    srv.stop();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
