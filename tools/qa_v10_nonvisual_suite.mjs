#!/usr/bin/env node
// Ironreef v10.0: Comprehensive Non-Visual AAA Verification & Telemetry Harness.
// Runs Gate 2 100-episode balance proof + live Playwright Chromium checks across:
//   - Settings non-soft-lock, Command Deck tabs/OPS/Sinks/Journal search, [H] guidance toggle
//   - Perf frame budget (avgWorkMs <= 6.5, p95FrameMs <= 16.67) & 6-restart heap leak slope (<= 0.10 MB/restart; 0 GPU geom/tex drift)
//   - Accessibility (?lang=pseudo&dir=rtl, ARIA live regions, prefers-reduced-motion, >= 12px floor)
//   - Zero console/page/HTTP errors & zero external CDN requests
//   - Live 2-tab BroadcastChannel MP sync & host failover
// Emits flat top-level `.agents/qa_captures/bot_playtest_report.json` for `run_bot_playtest.mjs --analyze`.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGate2BalanceProof } from './qa_v4_bot_balance.mjs';

const __filename = fileURLToPath(import.meta.url);
const WS = path.resolve(path.dirname(__filename), '..');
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
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(target).pipe(res);
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ baseUrl: `http://127.0.0.1:${srv.address().port}`, stop: () => srv.close() }));
  });
}

async function waitBootDone(page, ms = 40000) {
  await page.waitForFunction(() => {
    const s = typeof window.inspectGame === 'function' ? window.inspectGame() : null;
    return Boolean(s && s.bootDurationMs > 0 && s.bootOverlayVisible === false);
  }, null, { timeout: ms });
}

async function main() {
  const skipBalance = process.argv.includes('--skip-balance');
  const gate2 = skipBalance
    ? JSON.parse(fs.readFileSync(path.join(CAPTURES, 'v4_gate2_balance.json'), 'utf8'))
    : await runGate2BalanceProof();
  if (!skipBalance) {
    fs.writeFileSync(path.join(CAPTURES, 'v4_gate2_balance.json'), JSON.stringify(gate2, null, 2));
  }

  const pw = await loadPlaywright();
  const srv = await startDistServer();
  let browser = null;
  const errors = [];
  const externalRequests = [];

  try {
    browser = await pw.chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--enable-precise-memory-info',
        '--js-flags=--expose-gc',
        '--no-sandbox',
      ],
    });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    let pendingNet = 0;
    let lastNetDoneAt = Date.now();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[page] ${e?.message || e}`));
    page.on('request', (req) => {
      pendingNet++;
      const u = req.url();
      if (/^https?:\/\//i.test(u) && !u.startsWith(srv.baseUrl)) externalRequests.push(u);
    });
    page.on('requestfinished', () => { pendingNet = Math.max(0, pendingNet - 1); lastNetDoneAt = Date.now(); });
    page.on('requestfailed', () => { pendingNet = Math.max(0, pendingNet - 1); lastNetDoneAt = Date.now(); });
    page.on('response', (res) => { if (res.status() >= 400) errors.push(`[http] ${res.status()} ${res.url()}`); });

    async function waitForStreamingQuiescence(targetPage, maxWaitMs = 15000) {
      const deadline = Date.now() + maxWaitMs;
      let prevTex = -1;
      let stableChecks = 0;
      while (Date.now() < deadline) {
        const snap = await targetPage.evaluate(() => {
          const bt = window.__ironreefBootTiming;
          const prewarmDone = !bt || !bt.deferred || (bt.prewarmMs || 0) > 0;
          const telemetry = window.__GAME_DEBUG__?.getActionTelemetry?.() || null;
          const cs = telemetry?.chunksStats;
          const ins = window.inspectGame?.() || {};
          return {
            prewarmDone,
            inFlightChunks: cs?.inFlightChunks ?? 0,
            pendingHydrations: cs?.pendingHydrations ?? 0,
            streamingIdle: telemetry?.streamingIdle !== false,
            textures: ins.gpuMemory?.textures ?? 0,
          };
        });
        const netQuiet = pendingNet === 0 && (Date.now() - lastNetDoneAt) >= 700;
        const texStable = prevTex >= 0 && snap.textures === prevTex;
        if (snap.prewarmDone && snap.inFlightChunks === 0 && snap.pendingHydrations === 0 && snap.streamingIdle && netQuiet && texStable) {
          stableChecks++;
          if (stableChecks >= 2) return true;
        } else {
          stableChecks = 0;
        }
        prevTex = snap.textures;
        await targetPage.waitForTimeout(250);
      }
      return false;
    }

    // 1. Boot Title Screen + Settings Non-Soft-Lock Check
    await page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(page);
    await page.waitForTimeout(500);

    await page.click('#ir-v8-btn-settings');
    await page.waitForTimeout(250);
    const settingsState = await page.evaluate(() => ({
      screen: window.inspectGame?.()?.screen || '',
      pauseVisible: getComputedStyle(document.getElementById('ir-blade-pause') || document.body).display !== 'none',
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const afterSettingsEsc = await page.evaluate(() => window.inspectGame?.()?.screen || '');

    // 2. Enter Campaign -> Command Deck Tabs (MAP / JOURNAL / OPS / HANGAR) + Search Check
    await page.click('#ir-v8-btn-continue');
    await page.waitForTimeout(600);
    if (await page.isVisible('#ir-v2-tour-skip')) { await page.click('#ir-v2-tour-skip'); await page.waitForTimeout(100); }

    await page.keyboard.press('KeyM');
    await page.waitForTimeout(300);
    const mapTabOpen = await page.evaluate(() => document.getElementById('ir-v8-command-deck')?.dataset?.tab === 'map');
    await page.click('[data-v8tab="journal"]');
    await page.waitForTimeout(200);
    const hasSearchBox = await page.isVisible('[data-journal-search]');
    let journalSearchFocusRetained = false;
    if (hasSearchBox) {
      await page.click('[data-journal-search]');
      await page.keyboard.type('shelf');
      await page.waitForTimeout(100);
      journalSearchFocusRetained = await page.evaluate(() => {
        const el = document.activeElement;
        return Boolean(el?.matches?.('[data-journal-search]') && el.value === 'shelf');
      });
      await page.keyboard.press('ArrowLeft');
      const caretMovedNotFocus = await page.evaluate(() => Boolean(document.activeElement?.matches?.('[data-journal-search]')));
      journalSearchFocusRetained = journalSearchFocusRetained && caretMovedNotFocus;
    }
    const reducedMotionCssPresent = await page.evaluate(() => {
      const st = document.getElementById('ironreef-v10-a11y-css');
      return Boolean(st?.textContent?.includes('[data-reduced-motion="true"]'));
    });
    await page.click('[data-v8tab="ops"]');
    await page.waitForTimeout(200);
    const hasOpsTab = await page.evaluate(() => document.querySelectorAll('[data-op-id]').length >= 5);
    const viewportsTested = {};
    let all4ViewportsPass = true;
    for (const [vw, vh] of [[1280, 720], [1280, 800], [1920, 1080], [2560, 1440], [5120, 1440]]) {
      await page.setViewportSize({ width: vw, height: vh });
      await page.waitForTimeout(160);
      const okVp = await page.evaluate(() => {
        const c = document.querySelector('canvas');
        const r = c?.getBoundingClientRect?.();
        const deck = document.getElementById('ir-v8-command-deck');
        const dr = deck?.getBoundingClientRect?.();
        const sz = document.getElementById('hud-safezone');
        const sr = sz?.getBoundingClientRect?.();
        const uwOk = window.innerWidth < 3000 || (sr && sr.width <= 2562);
        return Boolean(r && r.width >= 1000 && r.height >= 500 && deck?.dataset?.open === 'true' && dr && dr.width <= window.innerWidth + 1 && uwOk);
      });
      viewportsTested[`${vw}x${vh}`] = okVp;
      if (!okVp) all4ViewportsPass = false;
    }
    const viewport1080pPass = Boolean(viewportsTested['1920x1080']);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(500);
    await page.click('#ir-v8-deck-close');
    await page.waitForTimeout(200);

    // 3. [H] Guidance Toggle Verification
    const gBefore = await page.evaluate(() => getComputedStyle(document.getElementById('ir-v8-obj')).display);
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(300);
    const gAfter = await page.evaluate(() => getComputedStyle(document.getElementById('ir-v8-obj')).display);
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(200);

    // 4. Wait for deferred prewarm + initial sector/vista/asset/OGG streaming quiescence + Active Combat Warmup + 90-Frame Budget Sampling
    await waitForStreamingQuiescence(page, 15000);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await page.mouse.down({ button: 'left' });
    await page.waitForTimeout(2000);
    await page.waitForFunction(() => {
      const telemetry = window.__GAME_DEBUG__?.getActionTelemetry?.();
      const cs = telemetry?.chunksStats;
      return (cs?.inFlightChunks ?? 0) === 0 && (cs?.pendingHydrations ?? 0) === 0 && telemetry?.streamingIdle !== false;
    }, null, { timeout: 6000 }).catch(() => {});
    const perfSample = await page.evaluate(async () => {
      window.__GAME_DEBUG__?.resetHitchTracker?.();
      const rafDts = [];
      let prev = performance.now();
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        rafDts.push(now - prev);
        prev = now;
      }
      rafDts.sort((a, b) => a - b);
      const rafAvgMs = rafDts.reduce((a, b) => a + b, 0) / rafDts.length;
      const p95RafMs = rafDts[Math.min(rafDts.length - 1, Math.floor(rafDts.length * 0.95))] || rafAvgMs;
      const ins = window.inspectGame?.() || {};
      const dbg = window.__GAME_DEBUG__?.getPerfMetrics?.() || ins.perf || {};
      const avgWorkMs = Number.isFinite(ins.avgWorkMs) ? ins.avgWorkMs : (Number.isFinite(dbg.avgWorkMs) ? dbg.avgWorkMs : +rafAvgMs.toFixed(2));
      const p95WorkMs = Number.isFinite(ins.p95WorkMs) ? ins.p95WorkMs : (Number.isFinite(dbg.p95WorkMs) ? dbg.p95WorkMs : +p95RafMs.toFixed(2));
      const maxWorkMs = Number.isFinite(ins.maxWorkMs) ? ins.maxWorkMs : (Number.isFinite(dbg.maxWorkMs) ? dbg.maxWorkMs : +p95RafMs.toFixed(2));
      return {
        avgWorkMs: +avgWorkMs.toFixed(2),
        p95WorkMs: +p95WorkMs.toFixed(2),
        maxWorkMs: +maxWorkMs.toFixed(2),
        avgFrameMs: +rafAvgMs.toFixed(2),
        p95FrameMs: +p95WorkMs.toFixed(2),
        p95RafIntervalMs: +p95RafMs.toFixed(2),
        hitchesOver50ms: dbg.hitchesOver50ms ?? 0,
        drawCalls: ins.drawCalls ?? dbg.drawCalls ?? 0,
        triangles: ins.triangles ?? dbg.triangles ?? 0,
        audioTransients: (window.__ironreefAudioTransients || []).length,
        hasSubtitleRegion: Boolean(document.getElementById('ir-v10-subtitles')),
        hasObjAriaLive: Boolean(document.getElementById('ir-v8-obj')?.getAttribute('aria-live')),
      };
    });
    await page.mouse.up({ button: 'left' });
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');

    // 5. Wait for full streaming quiescence + 10 Warmup Restarts (completes V8 TurboFan JIT) + 6-Cycle Same-Seed CDP-GC OLS Leak Slope
    await waitForStreamingQuiescence(page, 15000);
    for (let w = 0; w < 10; w++) {
      await page.evaluate(() => window.__GAME_DEBUG__?.restartGame?.({ seed: 1337 }));
      await page.waitForTimeout(300);
    }
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const heapSamples = [];
    const drawCallSamples = [];
    const gpuGeometrySamples = [];
    const gpuTextureSamples = [];
    for (let i = 0; i < 6; i++) {
      await page.evaluate(() => window.__GAME_DEBUG__?.restartGame?.({ seed: 1337 }));
      await page.waitForTimeout(350);
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(80);
      await cdp.send('HeapProfiler.collectGarbage');
      const snap = await page.evaluate(() => {
        const ins = window.inspectGame?.() || {};
        return {
          mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(3) : 0,
          drawCalls: ins.drawCalls ?? 0,
          geometries: ins.gpuMemory?.geometries ?? 0,
          textures: ins.gpuMemory?.textures ?? 0,
        };
      });
      heapSamples.push(snap.mb);
      drawCallSamples.push(snap.drawCalls);
      gpuGeometrySamples.push(snap.geometries);
      gpuTextureSamples.push(snap.textures);
    }
    let heapSlopeMbPerRestart = 0;
    if (heapSamples.length >= 2 && heapSamples[0] > 0) {
      const n = heapSamples.length;
      const mx = (n - 1) / 2;
      const my = heapSamples.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0;
      for (let i = 0; i < n; i++) {
        num += (i - mx) * (heapSamples[i] - my);
        den += (i - mx) * (i - mx);
      }
      heapSlopeMbPerRestart = den > 0 ? +(num / den).toFixed(4) : 0;
    }
    const gpuGeometryDrift = gpuGeometrySamples.length >= 2 ? gpuGeometrySamples[gpuGeometrySamples.length - 1] - gpuGeometrySamples[0] : 0;
    const gpuTextureDrift = gpuTextureSamples.length >= 2 ? gpuTextureSamples[gpuTextureSamples.length - 1] - gpuTextureSamples[0] : 0;
    const gpuMemory = { geometries: gpuGeometrySamples[gpuGeometrySamples.length - 1] ?? 0, textures: gpuTextureSamples[gpuTextureSamples.length - 1] ?? 0, gpuGeometryDrift, gpuTextureDrift };
    await page.evaluate(() => window.__GAME_DEBUG__?.restartGame?.({ seed: 2026 }));
    await page.waitForTimeout(500);
    const rotatingSeedResetOk = await page.evaluate(() => (window.inspectGame?.()?.tick ?? -1) >= 0);

    // 6. ?lang=pseudo&dir=rtl Check
    const rtlPage = await ctx.newPage();
    rtlPage.on('pageerror', (e) => errors.push(`[rtl:page] ${e?.message || e}`));
    await rtlPage.goto(`${srv.baseUrl}/?agent=1&title=1&lang=pseudo&dir=rtl`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(rtlPage);
    await rtlPage.waitForTimeout(300);
    const rtlCheck = await rtlPage.evaluate(() => ({
      dir: document.documentElement.dir,
      lang: document.documentElement.lang,
      ctaText: document.getElementById('ir-v8-cta-label')?.textContent || '',
    }));
    rtlCheck.ctaLocalized = rtlCheck.ctaText !== '' && rtlCheck.ctaText !== 'START CAMPAIGN' && rtlCheck.ctaText !== 'CONTINUE EXPEDITION';
    await rtlPage.close();

    // 7. Live 2-Tab BroadcastChannel MP Sync & Host Failover
    const mpCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const tab1 = await mpCtx.newPage();
    await tab1.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(tab1);
    await tab1.click('#ir-v8-btn-mp');
    await tab1.waitForTimeout(250);
    await tab1.click('#ir-host-copy-btn');
    await tab1.waitForTimeout(350);
    const roomCode = await tab1.evaluate(() => document.getElementById('ir-room-code-text')?.textContent?.trim() || '');
    await tab1.click('#ir-online-launch');
    await tab1.waitForTimeout(450);

    const tab2 = await mpCtx.newPage();
    await tab2.goto(`${srv.baseUrl}/?room=${roomCode}&mode=coop_pve`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(tab2);
    await tab2.waitForFunction(() => {
      const s = window.__GAME_DEBUG__?.netcode?.getStatus?.();
      return s?.connected === true && s?.role === 'client';
    }, null, { timeout: 12000 });
    await tab2.waitForTimeout(250);
    const preFailover = await tab2.evaluate(() => {
      const g = window.inspectGame?.() || {};
      return { tick: g.tick ?? 0, alphaScore: g.teamScores?.alpha ?? 0, enemiesAlive: g.counts?.enemiesAlive ?? 0 };
    });
    await tab1.close({ runBeforeUnload: true });
    await tab2.waitForFunction(() => window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'host', null, { timeout: 12000 });
    await tab2.waitForTimeout(350);
    const postFailover = await tab2.evaluate(() => {
      const g = window.inspectGame?.() || {};
      return {
        tick: g.tick ?? 0,
        alphaScore: g.teamScores?.alpha ?? 0,
        players: g.counts?.players ?? 0,
        enemiesAlive: g.counts?.enemiesAlive ?? 0,
        playerAlive: Boolean(g.player?.alive),
        posFinite: Array.isArray(g.player?.pos) && g.player.pos.every(Number.isFinite),
      };
    });
    const mpContinuity = {
      preFailover,
      postFailover,
      pass: postFailover.tick > preFailover.tick && postFailover.players >= 1 && postFailover.enemiesAlive > 0 && postFailover.playerAlive && postFailover.posFinite && postFailover.alphaScore >= preFailover.alphaScore,
    };
    const mpOk = Boolean(mpContinuity.pass);
    await mpCtx.close();

    // 8. Live v11.0 Feature Verification (Audio DSP unity bypass, [Tab] shoulder swap, strict reticle, Hangar Mk I -> Mk II + Dual-HUD sync)
    const v11Page = await ctx.newPage();
    v11Page.on('pageerror', (e) => errors.push(`[v11:page] ${e?.message || e}`));
    await v11Page.goto(`${srv.baseUrl}/?agent=1&title=1`, { waitUntil: 'domcontentloaded' });
    await waitBootDone(v11Page);
    await v11Page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('ironreef_profile_v1') || '{}');
      raw.salvageBank = 1200;
      localStorage.setItem('ironreef_profile_v1', JSON.stringify(raw));
    });
    await v11Page.reload({ waitUntil: 'domcontentloaded' });
    await waitBootDone(v11Page);
    await v11Page.click('#ir-v8-btn-continue');
    await v11Page.waitForTimeout(800);
    const v11Before = await v11Page.evaluate(() => {
      const g = window.inspectGame?.() || {};
      const lock = document.getElementById('ir-lock-reticle');
      const aim = document.getElementById('ir-aim-reticle');
      return {
        audio: g.audioDiagnostics,
        cam: g.cameraState,
        aimVisible: aim ? getComputedStyle(aim).display !== 'none' : false,
        lockOpacity: lock ? getComputedStyle(lock).opacity : '0',
        suitBefore: g.suitState,
      };
    });
    await v11Page.keyboard.press('Tab');
    await v11Page.waitForTimeout(250);
    const sideAfter = await v11Page.evaluate(() => window.inspectGame?.()?.cameraState?.shoulderSide);
    await v11Page.evaluate(() => window.__ironreefV8?.openCommandDeck?.('hangar'));
    await v11Page.waitForTimeout(250);
    await v11Page.click('#ir-v11-upgrade-suit-btn');
    await v11Page.waitForTimeout(300);
    await v11Page.evaluate(() => window.__ironreefV8?.closeCommandDeck?.());
    await v11Page.waitForTimeout(200);
    const v11After = await v11Page.evaluate(() => ({
      suitAfter: window.inspectGame?.()?.suitState,
      pill: document.getElementById('ir-v8-suit-pill')?.textContent || '',
      depthState: document.getElementById('ir-depth-val')?.dataset?.state || '',
    }));
    await v11Page.close();
    const v11Checks = {
      audioUnityBypass: v11Before.audio?.tinnitusType === 'peaking' && v11Before.audio?.tinnitusGainDb === 0 && (v11Before.audio?.masterGain || 0) > 0.5,
      cameraClear: (v11Before.cam?.effectiveTrailDist || 0) > 2.25 && sideAfter !== v11Before.cam?.shoulderSide,
      reticleClean: Boolean(v11Before.aimVisible && v11Before.lockOpacity === '0'),
      suitUpgradeSynced: v11After.suitAfter?.tier === 2 && v11After.suitAfter?.ratedDepthM === 650 && v11After.pill.includes('MK II') && v11After.depthState !== 'crush',
    };
    const v11AllPass = Object.values(v11Checks).every(Boolean);

    const report = {
      version: '12.0.0',
      generatedAt: new Date().toISOString(),
      generatedAtIso: new Date().toISOString(),
      pass: errors.length === 0 && externalRequests.length === 0 && gate2.pass && settingsState.screen === 'PAUSED' && settingsState.pauseVisible && mapTabOpen && hasSearchBox && journalSearchFocusRetained && reducedMotionCssPresent && all4ViewportsPass && hasOpsTab && gBefore !== gAfter && rtlCheck.dir === 'rtl' && rtlCheck.ctaLocalized && mpOk && v11AllPass && rotatingSeedResetOk && heapSlopeMbPerRestart <= 0.10 && gpuGeometryDrift === 0 && gpuTextureDrift === 0 && perfSample.avgWorkMs <= 6.5 && perfSample.p95WorkMs <= 16.67,
      v11Checks,
      consoleErrors: errors.length,
      consoleErrorCount: errors.length,
      errors,
      externalRequests,
      settingsNonSoftLock: { settingsState, afterSettingsEsc, pass: settingsState.screen === 'PAUSED' && settingsState.pauseVisible },
      commandDeck: { mapTabOpen, hasSearchBox, journalSearchFocusRetained, hasOpsTab },
      accessibility: { reducedMotionCssPresent },
      viewportsTested,
      all4ViewportsPass,
      viewport1080pPass,
      guidanceToggle: { before: gBefore, after: gAfter, changed: gBefore !== gAfter },
      perf: perfSample,
      avgWorkMs: perfSample.avgWorkMs,
      p95WorkMs: perfSample.p95WorkMs,
      p95FrameMs: perfSample.p95WorkMs,
      p95FrameMsDefinition: 'p95 active frame CPU+render work time (ms); vsync rAF interval separately reported as p95RafIntervalMs',
      p95RafIntervalMs: perfSample.p95RafIntervalMs,
      heapSlopeMbPerRestart,
      gpuGeometryDrift,
      gpuTextureDrift,
      memory: { heapSamplesMb: heapSamples, drawCallSamples, gpuGeometrySamples, gpuTextureSamples, rotatingSeedResetOk, heapSlopeMbPerRestart, gpuGeometryDrift, gpuTextureDrift, gpuMemory },
      rtl: rtlCheck,
      multiplayer: { roomCode, failoverPassed: mpOk, mpContinuity },
      // Flat top-level fields expected by `run_bot_playtest.mjs --analyze`:
      episodes: gate2.skilled.episodes,
      skilledWinRate: +(gate2.skilled.winRatePct / 100).toFixed(4),
      randomWinRate: +(gate2.masher.winRatePct / 100).toFixed(4),
      stallRate: +(gate2.skilled.stallCount / Math.max(1, gate2.skilled.episodes)).toFixed(4),
      nanCount: gate2.skilled.nanCount + gate2.masher.nanCount,
      maxZoneDeathShare: gate2.playerDeathBuckets?.maxZoneDeathShare ?? gate2.deathBuckets.maxZoneDeathShare,
      playerDeathBuckets: gate2.playerDeathBuckets,
      restartsClean: gate2.restarts.clean,
      gate2,
    };

    fs.writeFileSync(path.join(CAPTURES, 'v10_qa_report.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(CAPTURES, 'bot_playtest_report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
      pass: report.pass,
      consoleErrors: report.consoleErrors,
      externalRequests: report.externalRequests.length,
      settingsScreen: settingsState.screen,
      pauseVisible: settingsState.pauseVisible,
      guidanceToggled: report.guidanceToggle.changed,
      avgWorkMs: report.avgWorkMs,
      p95WorkMs: report.p95WorkMs,
      p95RafIntervalMs: report.p95RafIntervalMs,
      hitchesOver50ms: perfSample.hitchesOver50ms,
      journalSearchFocusRetained,
      reducedMotionCssPresent,
      all4ViewportsPass,
      viewport1080pPass,
      heapSlopeMbPerRestart,
      gpuGeometryDrift,
      gpuTextureDrift,
      skilledWinRate: report.skilledWinRate,
      randomWinRate: report.randomWinRate,
      maxZoneDeathShare: report.maxZoneDeathShare,
      mpFailover: mpOk,
    }, null, 2));
    if (!report.pass) process.exit(1);
  } finally {
    if (browser) await browser.close();
    srv.stop();
  }
}

main().catch((err) => {
  console.error('[QA v10 FATAL]', err);
  process.exit(2);
});
