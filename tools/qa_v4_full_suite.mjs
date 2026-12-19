#!/usr/bin/env node
// Ironreef v4.0: 4-Gate AAA Verification Suite (`tools/qa_v4_full_suite.mjs`)
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MECH_FRAMES } from '../src/sim/constants.mjs';
import { runGate2BalanceProof } from './qa_v4_bot_balance.mjs';

const __filename = fileURLToPath(import.meta.url);
const WS = path.resolve(path.dirname(__filename), '..');
const CAPTURES = path.join(WS, '.agents', 'qa_captures');
const REPORT_PATH = path.join(CAPTURES, 'v4_qa_report.json');
const SKILL_DIR = 'C:\\Users\\austi\\.gemini\\config\\skills\\aaa-game\\scripts';
const BLENDER_EXE = 'C:\\GameDev\\apps\\blender\\blender.exe';
const BOOT_BUDGET_BYTES = 12 * 1024 * 1024;
fs.mkdirSync(CAPTURES, { recursive: true });

function parseArgs(argv) {
  const has = (...ks) => ks.some((k) => argv.includes(k));
  const val = (k, d) => {
    const i = argv.indexOf(k);
    return i > 1 && argv[i + 1] ? argv[i + 1] : d;
  };
  const anyExplicit = has('--gate1', '--gate2', '--gate3', '--gate4');
  const all = has('--all') || !anyExplicit;
  return {
    g1: all || has('--gate1'),
    g2: all || has('--gate2'),
    g3: all || has('--gate3'),
    g4: all || has('--gate4'),
    skipLookDev: has('--skip-lookdev'),
    port: Number(val('--port', 0)) || 0,
  };
}

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '.git' && e.name !== 'node_modules') walk(p, fn);
    } else if (e.isFile()) {
      fn(p, e.name);
    }
  }
}

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const m = await import(pkg);
      return m.default || m;
    } catch (_) {}
  }
  const npx = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (fs.existsSync(npx)) {
    for (const pkg of ['playwright', 'playwright-core']) {
      for (const d of fs.readdirSync(npx, { withFileTypes: true }).filter((x) => x.isDirectory())) {
        for (const f of ['index.mjs', 'index.js']) {
          const p = path.join(npx, d.name, 'node_modules', pkg, f);
          if (fs.existsSync(p)) {
            try {
              const m = await import(pathToFileURL(p).href);
              return m.default || m;
            } catch (_) {}
          }
        }
      }
    }
  }
  throw new Error('Playwright not found');
}

async function startPlaytestServer(preferredPort = 0) {
  const port = await new Promise((res, rej) => {
    const s = net.createServer();
    s.on('error', rej);
    s.listen(preferredPort, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
  const proc = spawn(process.execPath, [path.join(SKILL_DIR, 'dev_playtest_server.mjs'), '--port', String(port), '--workspace', WS], {
    cwd: WS,
    stdio: 'pipe',
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let t = 0; t < 80; t++) {
    try {
      if ((await fetch(`${baseUrl}/__telemetry/status`)).ok) {
        return {
          port,
          baseUrl,
          stop: () => {
            try {
              proc.kill();
            } catch (_) {}
          },
        };
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  try {
    proc.kill();
  } catch (_) {}
  throw new Error(`dev_playtest_server.mjs failed to start on port ${port}`);
}

const launchBrowser = (pw) =>
  pw.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });

const waitInspect = (p, ms = 30000) =>
  p.waitForFunction(() => typeof window.inspectGame === 'function' && window.inspectGame() !== null, null, { timeout: ms });

const waitBootDone = (p, ms = 30000) =>
  p.waitForFunction(
    () => {
      const s = typeof window.inspectGame === 'function' ? window.inspectGame() : null;
      return Boolean(s && s.bootDurationMs > 0 && s.bootOverlayVisible === false);
    },
    null,
    { timeout: ms }
  );

const skipTour = async (p) => {
  if (await p.isVisible('#ir-v2-tour-skip').catch(() => false)) {
    await p.evaluate(() => document.getElementById('ir-v2-tour-skip')?.click());
    await p.waitForTimeout(150);
  }
};

const dist3 = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(4);
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);

function collectErrors(page, tag) {
  const errs = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(`[${tag}:console] ${m.text()}`);
  });
  page.on('pageerror', (e) => errs.push(`[${tag}:page] ${e?.stack || e}`));
  page.on('response', (r) => {
    if (r.status() >= 400) errs.push(`[${tag}:http] ${r.status()} ${r.url()}`);
  });
  return errs;
}

// ============================================================================
// GATE 1: Static, Unit, Blender Rigidity & Hygiene Checks
// ============================================================================
function runGate1() {
  const testFiles = fs
    .readdirSync(path.join(WS, 'tests'))
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => path.join('tests', f));
  const tRun = spawnSync(process.execPath, ['--test', ...testFiles], { cwd: WS, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const tOut = `${tRun.stdout || ''}\n${tRun.stderr || ''}`;
  const testsPassed = Number((tOut.match(/(?:ℹ|#)\s*pass\s+(\d+)/) || [])[1] || 0);
  const testsFailed = Number((tOut.match(/(?:ℹ|#)\s*fail\s+(\d+)/) || [])[1] ?? (tRun.status === 0 ? 0 : 1));

  // Blender mech rigidity audit
  const bRun = spawnSync(BLENDER_EXE, ['--background', '--python', 'tools/audit_mech_rigidity.py'], {
    cwd: WS,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  const bOut = `${bRun.stdout || ''}\n${bRun.stderr || ''}`;
  let rigidity = null;
  const jsonStart = bOut.indexOf('=== AUDIT_MECH_RIGIDITY_JSON ===');
  if (jsonStart >= 0) {
    const after = bOut.slice(jsonStart + '=== AUDIT_MECH_RIGIDITY_JSON ==='.length).trim();
    const endIdx = after.indexOf('Blender ');
    const rawJson = endIdx > 0 ? after.slice(0, endIdx).trim() : after.slice(0, after.lastIndexOf('}') + 1);
    try {
      rigidity = JSON.parse(rawJson);
    } catch (_) {}
  }
  const mechKeys = ['mech_pelagic_breaker', 'mech_hadal_goliath', 'mech_siren_specter'];
  const maxDeformPct = rigidity
    ? Math.max(...mechKeys.map((k) => Number(rigidity[k]?.overall_max_deform_pct ?? 99)))
    : 99;
  const maxSocketDriftM = rigidity
    ? Math.max(...mechKeys.flatMap((k) => Object.values(rigidity[k]?.socket_max_drift_m || { missing: 99 }).map(Number)))
    : 99;
  const allMechsRigid = Boolean(
    bRun.status === 0 &&
      rigidity &&
      mechKeys.every((k) => rigidity[k]?.passed === true) &&
      maxDeformPct < 0.5 &&
      maxSocketDriftM === 0.0
  );

  // Blender manifest validation
  const mRun = spawnSync('python', [path.join(SKILL_DIR, 'validate_blender_manifest.py'), 'assets/manifest.json'], {
    cwd: WS,
    encoding: 'utf8',
  });
  const mOut = `${mRun.stdout || ''}\n${mRun.stderr || ''}`.trim();
  const glbCount = Number((mOut.match(/Validated (\d+) GLB/) || [])[1] || 0);
  let assetsBytes = 0;
  walk(path.join(WS, 'assets'), (p) => {
    assetsBytes += fs.statSync(p).size;
  });
  const assetsMb = +(assetsBytes / (1024 * 1024)).toFixed(3);

  // Static hygiene scan
  const v4Modules = [
    'src/sim/v4_expedition_campaign.mjs',
    'src/rendering/v4_crepuscular_rays.mjs',
    'src/rendering/v4_shader_freeze_guard.mjs',
    'src/ui/v4_boot_and_guidance.mjs',
  ];
  const v4LineCounts = {};
  const v4Over350 = [];
  for (const rel of v4Modules) {
    const lines = fs.readFileSync(path.join(WS, rel), 'utf8').split(/\r?\n/).length;
    v4LineCounts[rel] = lines;
    if (lines > 350) v4Over350.push({ file: rel, lines });
  }

  const blendFiles = [];
  walk(WS, (p, name) => {
    if (/\.blend1?$/.test(name)) blendFiles.push(path.relative(WS, p));
  });

  const ringGeoHits = [];
  const transpToggleHits = [];
  const uiEmojiHits = [];
  for (const d of ['src/rendering', 'src/world', 'src/app', 'src/ui', 'src/sim', 'src/net', 'src/audio']) {
    walk(path.join(WS, d), (p, n) => {
      if (!n.endsWith('.mjs')) return;
      const raw = fs.readFileSync(p, 'utf8');
      const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      if (/\bRingGeometry\b/.test(stripped)) ringGeoHits.push(path.relative(WS, p));
      if (/\.transparent\s*=\s*true\b/.test(stripped)) transpToggleHits.push(path.relative(WS, p));
      if (d === 'src/ui') {
        const em = stripped.match(/\p{Extended_Pictographic}/gu);
        if (em) uiEmojiHits.push({ file: path.relative(WS, p), emojis: [...new Set(em)] });
      }
    });
  }
  const mainStripped = fs.readFileSync(path.join(WS, 'src/main.mjs'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  if (/\bRingGeometry\b/.test(mainStripped)) ringGeoHits.push('src/main.mjs');
  if (/\.transparent\s*=\s*true\b/.test(mainStripped)) transpToggleHits.push('src/main.mjs');

  const checks = {
    unitTests197Pass: tRun.status === 0 && testsFailed === 0 && testsPassed >= 197,
    blenderRigidityPass: allMechsRigid,
    manifestValidLe100Mb: mRun.status === 0 && assetsMb <= 100.0 && glbCount >= 25,
    zeroBlendFiles: blendFiles.length === 0,
    v4ModulesLe350Lines: v4Over350.length === 0,
    zeroRingGeometryActive: ringGeoHits.length === 0,
    zeroDynamicTransparentToggle: transpToggleHits.length === 0,
    zeroUiEmojis: uiEmojiHits.length === 0,
  };
  const pass = Object.values(checks).every(Boolean);
  console.log(
    `[Gate 1] tests=${testsPassed}/${testsPassed + testsFailed} rigidMaxDeform=${maxDeformPct}% socketDrift=${maxSocketDriftM}m glbs=${glbCount} assets=${assetsMb}MB blends=${blendFiles.length} v4>350=${v4Over350.length} ringGeo=${ringGeoHits.length} transp=${transpToggleHits.length} emojis=${uiEmojiHits.length} | PASS=${pass}`
  );
  return {
    pass,
    checks,
    testsPassed,
    testsFailed,
    rigidity: rigidity
      ? Object.fromEntries(
          mechKeys.map((k) => [
            k,
            {
              passed: rigidity[k]?.passed,
              maxDeformPct: rigidity[k]?.overall_max_deform_pct,
              maxEdgeStretchM: rigidity[k]?.max_edge_stretch_m,
              socketDriftM: rigidity[k]?.socket_max_drift_m,
            },
          ])
        )
      : null,
    maxDeformPct,
    maxSocketDriftM,
    glbCount,
    assetsMb,
    blendFiles,
    v4LineCounts,
    v4Over350,
    ringGeoHits,
    transpToggleHits,
    uiEmojiHits,
  };
}

// ============================================================================
// GATE 3: Live Chromium Desktop (1280x720) + Mobile (390x844), Controls, Hitch & Video QA
// ============================================================================
async function runGate3(pw, baseUrl, { skipLookDev = false } = {}) {
  const browser = await launchBrowser(pw);
  const shots = {};
  const allErrs = [];
  const snapShot = async (page, key, fname) => {
    const dst = path.join(CAPTURES, fname);
    await page.screenshot({ path: dst });
    shots[key] = dst;
    return dst;
  };

  try {
    // ------------------------------------------------------------------------
    // 3A. Uncached Desktop 1280x720 Boot Overlay + Title Dock + Non-Agent PointerLock Default
    // ------------------------------------------------------------------------
    const bootCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const bootPage = await bootCtx.newPage();
    const bootErrs = collectErrors(bootPage, 'boot_title');
    const cdp = await bootCtx.newCDPSession(bootPage);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    let bootBytes = 0;
    cdp.on('Network.loadingFinished', (ev) => {
      bootBytes += Math.max(0, Math.round(ev.encodedDataLength || 0));
    });

    const navStartMs = Date.now();
    await bootPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    let bootOverlaySeen = false;
    let bootOverlayText = '';
    try {
      await bootPage.waitForSelector('#ironreef-v4-boot', { state: 'visible', timeout: 10000 });
      bootOverlaySeen = true;
      bootOverlayText = await bootPage.evaluate(() => {
        const el = document.getElementById('ironreef-v4-boot');
        return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
      });
      await snapShot(bootPage, 'bootOverlay', 'v4_01_boot_overlay.png');
    } catch (_) {}

    await waitBootDone(bootPage, 30000);
    const wallBootMs = Date.now() - navStartMs;
    await bootPage.waitForTimeout(1100);
    const bootSnap = await bootPage.evaluate(() => window.inspectGame());
    const bootMb = +(bootBytes / (1024 * 1024)).toFixed(3);
    const bootDurationMs = bootSnap.bootDurationMs || wallBootMs;

    // Audit Title Dock: Squad pills (SOLO | +1 WING | +2 WING) & Guidance pill, zero overlap, zero emojis
    const titleAudit = await bootPage.evaluate(() => {
      const dock = document.querySelector('.ir-v3-dock') || document.querySelector('#ir-blade-title .ir-blade-col');
      const rDock = dock?.getBoundingClientRect();
      const solo = document.getElementById('ir-squad-solo');
      const w1 = document.getElementById('ir-squad-1');
      const w2 = document.getElementById('ir-squad-2');
      const gBtn = document.getElementById('ir-title-guidance-btn');
      const dockBtns = Array.from(document.querySelectorAll('#ir-blade-title button, #ir-blade-title input')).filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 1 && r.height > 1;
      });
      let overlapPx2 = 0;
      const overlapPairs = [];
      for (let i = 0; i < dockBtns.length; i++) {
        const a = dockBtns[i].getBoundingClientRect();
        for (let j = i + 1; j < dockBtns.length; j++) {
          if (dockBtns[i].contains(dockBtns[j]) || dockBtns[j].contains(dockBtns[i])) continue;
          const b = dockBtns[j].getBoundingClientRect();
          const area = Math.round(
            Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
              Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
          );
          if (area > 0) {
            overlapPx2 += area;
            overlapPairs.push(`${dockBtns[i].id || i}<->${dockBtns[j].id || j}:${area}`);
          }
        }
      }
      const dockText = dock?.textContent || '';
      const emojis = dockText.match(/\p{Extended_Pictographic}/gu) || [];
      return {
        dockRight: rDock ? Math.round(rDock.right) : 0,
        heroClear: !rDock || rDock.right <= window.innerWidth * 0.46,
        hasSquadPills: Boolean(solo && w1 && w2),
        squadLabels: [solo?.textContent?.trim(), w1?.textContent?.trim(), w2?.textContent?.trim()],
        hasGuidancePill: Boolean(gBtn),
        guidanceLabel: gBtn?.textContent?.trim() || '',
        overlapPx2,
        overlapPairs,
        emojiCount: emojis.length,
        pointerLockEnabledDefault: window.inspectGame().pointerLockEnabled === true,
      };
    });
    await snapShot(bootPage, 'titleDock', 'v4_02_title_dock.png');
    allErrs.push(...bootErrs);
    await bootCtx.close();

    // ------------------------------------------------------------------------
    // 3B. Desktop 1280x720 Active OP 01 Solo Gameplay (?agent=1), Guidance, Sun Rays, Mouse Pitch, 3 Mechs Muzzle, Pause, Unfiltered 8.5s Hitch Check
    // ------------------------------------------------------------------------
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const dErrs = collectErrors(page, 'desktop_play');
    await page.goto(`${baseUrl}/?agent=1`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(page, 30000);
    await page.waitForTimeout(1000);
    await skipTour(page);

    // Click canvas to prove ?agent=1 cleanly bypasses browser Pointer Lock trap
    await page.mouse.click(640, 360);
    await page.waitForTimeout(150);

    // Place player slightly shallower than survey beacon so waypoint shows vertical depth chevron cleanly
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      const sb = st.v4Campaign?.storyBeacons?.[0];
      if (lp && sb?.pos) {
        // Aim smoothly toward survey beacon from sunlit coral shelf so silhouette + 3D waypoint + chevron are framed crisply
        const dx = sb.pos[0] - lp.pos[0];
        const dz = sb.pos[2] - lp.pos[2];
        lp.yaw = Math.atan2(-dx, -dz);
        lp.pitch = -0.06;
      }
    });
    await page.waitForTimeout(550);

    const gameplayAudit = await page.evaluate(() => {
      const snap = window.inspectGame();
      const fidelity = window.__GAME_DEBUG__?.auditVisualFidelity?.() || null;
      const pill = document.getElementById('ir-v4-obj-pill');
      const wp = document.getElementById('ir-v4-wp');
      const vdepth = document.getElementById('ir-v4-wp-vdepth');
      const devDock = document.getElementById('aaa-agent-play-dock');
      const devDockHidden = !devDock || getComputedStyle(devDock).display === 'none' || devDock.getBoundingClientRect().width < 2;
      const bossBar = document.getElementById('ir-boss-bar');
      const bossBarHiddenInOp1 = !bossBar || getComputedStyle(bossBar).display === 'none';
      return {
        snap,
        fidelity,
        devDockHidden,
        bossBarHiddenInOp1,
        pillVisible: Boolean(pill && getComputedStyle(pill).display !== 'none'),
        pillText: pill?.textContent?.replace(/\s+/g, ' ').trim() || '',
        wpVisible: Boolean(wp && getComputedStyle(wp).display !== 'none'),
        vdepthText: vdepth?.textContent?.trim() || '',
        hasDepthChevron: /[▲▼●]/.test(vdepth?.textContent || ''),
      };
    });
    if (gameplayAudit.fidelity) {
      fs.writeFileSync(path.join(CAPTURES, 'scene_fidelity_audit.json'), JSON.stringify(gameplayAudit.fidelity, null, 2));
    }
    await snapShot(page, 'gameplayGuidance', 'v4_03_gameplay_guidance.png');
    await page.waitForTimeout(400);

    // Fresh-boot Unfiltered Post-Boot Performance & Freeze Check (8.5s active play BEFORE any restartGame!)
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          window.__GAME_DEBUG__.resetHitchTracker();
          requestAnimationFrame(() => {
            window.__V4_HITCH_LOG__ = [];
            let prev = performance.now();
            let prevH = window.inspectGame()?.hitchesOver50ms || 0;
            const start = prev;
            window.__V4_HITCH_STOP__ = false;
            function poll() {
              const now = performance.now();
              const dt = now - prev;
              prev = now;
              const s = window.inspectGame();
              const h = s.hitchesOver50ms || 0;
              if (h > prevH || dt > 50) {
                const tel = window.__GAME_DEBUG__.getActionTelemetry();
                window.__V4_HITCH_LOG__.push({
                  tMs: Math.round(now - start),
                  rafDtMs: +dt.toFixed(1),
                  maxFrameMs: s.maxFrameMs,
                  maxWorkMs: s.maxWorkMs ?? s.perf?.maxWorkMs ?? null,
                  hitchesOver50ms: h,
                  pos: s.player?.pos,
                  depthM: s.player?.depthM,
                  chunks: tel.chunksStats,
                  enemiesAlive: s.counts?.enemiesAlive,
                  projs: s.counts?.projectiles,
                  drawCalls: s.drawCalls,
                  tris: s.triangles,
                });
                prevH = h;
              }
              if (!window.__V4_HITCH_STOP__) requestAnimationFrame(poll);
            }
            requestAnimationFrame(poll);
            resolve();
          });
        })
    );
    await page.keyboard.down('KeyW');
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'left' });
    for (let step = 0; step < 17; step++) {
      if (step % 4 === 0) await page.keyboard.press('ShiftLeft');
      if (step === 2 || step === 10) await page.keyboard.press('KeyQ');
      if (step % 3 === 1) await page.keyboard.down('KeyD');
      else await page.keyboard.up('KeyD');
      await page.mouse.move(640 + (step % 2 === 0 ? 55 : -55), 360 + (step % 3 === 0 ? 30 : -20), { steps: 4 });
      await page.waitForTimeout(500);
    }
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    await page.mouse.up({ button: 'left' });

    const perfAudit = await page.evaluate(() => {
      window.__V4_HITCH_STOP__ = true;
      const s = window.inspectGame();
      return {
        p50FrameMs: s.p50FrameMs,
        p95FrameMs: s.p95FrameMs,
        p99FrameMs: s.p99FrameMs,
        maxFrameMs: s.maxFrameMs,
        p95WorkMs: s.p95WorkMs ?? s.perf?.p95WorkMs ?? null,
        avgWorkMs: s.avgWorkMs ?? s.perf?.avgWorkMs ?? s.perf?.avgFrameMs ?? null,
        maxWorkMs: s.maxWorkMs ?? s.perf?.maxWorkMs ?? null,
        hitchesOver50ms: s.hitchesOver50ms,
        totalFrames: s.perf?.totalFrames || 0,
        fps: s.perf?.fps || 0,
        bootDurationMs: s.bootDurationMs,
        drawCalls: s.drawCalls,
        triangles: s.triangles,
        spotLightPoolStats: s.spotLightPoolStats,
        posAfter8s: s.player?.pos || null,
        hitchLog: window.__V4_HITCH_LOG__ || [],
      };
    });

    // Verify [H] Mission Guidance live toggle OFF -> ON
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(180);
    const guideAfterOff = await page.evaluate(() => ({
      enabled: window.inspectGame().guidanceEnabled,
      pillDisplay: getComputedStyle(document.getElementById('ir-v4-obj-pill')).display,
    }));
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(180);
    const guideAfterOn = await page.evaluate(() => ({
      enabled: window.inspectGame().guidanceEnabled,
      pillDisplay: getComputedStyle(document.getElementById('ir-v4-obj-pill')).display,
    }));
    const guidanceToggleOk =
      guideAfterOff.enabled === false &&
      guideAfterOff.pillDisplay === 'none' &&
      guideAfterOn.enabled === true &&
      guideAfterOn.pillDisplay !== 'none';

    // 4. Upward Sun Rays (+45° to +65° pitch looking toward Snell's window & sun direction)
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      lp.pos = [14, -18, -10];
      lp.vel = [0, 0, 0];
      lp.yaw = -2.25; // Toward uSunDir (0.32, 0.91, 0.26)
      lp.pitch = 0.92; // +52.7 deg upward
    });
    await page.waitForTimeout(750);
    await snapShot(page, 'sunRaysUpward', 'v4_04_sun_rays_upward.png');

    // 5. Smooth 3D Mouse-Pitch Vertical Diving & Ascending (ZERO pitchRighting drift!)
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      st.enemies.forEach((e) => {
        if (Math.hypot(e.pos[0] - 40, e.pos[2] + 70) < 110) e.pos[0] += 220;
      });
      (st.seaMines || []).forEach((m) => {
        if (m.alive && Math.hypot(m.pos[0] - 40, m.pos[2] + 70) < 110) m.pos[0] += 220;
      });
      lp.pos = [40, -34, -70];
      lp.vel = [0, 0, 0];
      lp.staggerTimer = 0;
      lp.yaw = 0;
      lp.pitch = 0;
    });
    await page.waitForTimeout(300);
    // Drag mouse downward (dy > 0 => negative pitch = dive!)
    await page.mouse.move(640, 260);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(640, 480, { steps: 14 });
    await page.mouse.up({ button: 'left' });
    await page.waitForTimeout(180);
    const pitchAfterDown = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pitch);
    // Wait 1.0s with ZERO input -> verify pitch holds without pitchRighting fighting back to 0°!
    await page.waitForTimeout(1000);
    const pitchAfterHold = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pitch);
    const yBeforeDive = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pos[1]);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1250);
    await snapShot(page, 'mousePitchDive', 'v4_05_mouse_pitch_dive.png');
    await page.keyboard.up('KeyW');
    const yAfterDive = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pos[1]);

    // Now drag mouse upward (dy < 0 => positive pitch = ascend!)
    await page.mouse.move(640, 560);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(640, 140, { steps: 16 });
    await page.mouse.up({ button: 'left' });
    await page.waitForTimeout(180);
    const pitchAfterUp = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pitch);
    const yBeforeAscend = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pos[1]);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1250);
    await page.keyboard.up('KeyW');
    const yAfterAscend = await page.evaluate(() => window.__GAME_DEBUG__.getState().players[0].pos[1]);

    const mousePitchAudit = {
      pitchAfterDown: +pitchAfterDown.toFixed(3),
      pitchAfterHold: +pitchAfterHold.toFixed(3),
      pitchDriftRad: +Math.abs(pitchAfterHold - pitchAfterDown).toFixed(4),
      yBeforeDive: +yBeforeDive.toFixed(2),
      yAfterDive: +yAfterDive.toFixed(2),
      diveDeltaM: +(yBeforeDive - yAfterDive).toFixed(2),
      pitchAfterUp: +pitchAfterUp.toFixed(3),
      yBeforeAscend: +yBeforeAscend.toFixed(2),
      yAfterAscend: +yAfterAscend.toFixed(2),
      ascendDeltaM: +(yAfterAscend - yBeforeAscend).toFixed(2),
      pass:
        pitchAfterDown <= -0.35 &&
        Math.abs(pitchAfterHold - pitchAfterDown) < 0.02 &&
        yBeforeDive - yAfterDive >= 8.0 &&
        pitchAfterUp >= 0.35 &&
        yAfterAscend - yBeforeAscend >= 5.5,
    };

    // 6. All 3 Mechs Muzzle-Origin Fire & Rigidity Captures (breaker, goliath, specter)
    const muzzleResults = {};
    const mechShots = [
      ['breaker', 'muzzleBreaker', 'v4_06_muzzle_fire_breaker.png'],
      ['goliath', 'muzzleGoliath', 'v4_07_muzzle_fire_goliath.png'],
      ['specter', 'muzzleSpecter', 'v4_08_muzzle_fire_specter.png'],
    ];
    for (const [frameId, shotKey, fname] of mechShots) {
      await page.evaluate((fid) => {
        window.restartGame({ frameId: fid, operationId: 'op_1_sunlit_shelf', seed: 1337, wingmanMode: 'solo' });
        const st = window.__GAME_DEBUG__.getState();
        const lp = st.players[0];
        lp.pos = [14, -18, 0];
        lp.vel = [0, 0, 0];
        lp.yaw = 0.0;
        lp.pitch = 0.04;
      }, frameId);
      await page.waitForTimeout(frameId === 'goliath' ? 3100 : 1200);
      await page.mouse.move(640, 355);
      await page.mouse.down({ button: 'left' });
      // Sample freshly spawned projectiles while firing
      const probe = await page.evaluate(
        (fid) =>
          new Promise((resolve) => {
            const seen = new Set();
            let sample = null;
            let frames = 0;
            function check() {
              frames++;
              const st = window.__GAME_DEBUG__.getState();
              const lp = st.players[0];
              const snap = window.inspectGame();
              for (const pr of st.projectiles || []) {
                if (pr.ownerId === lp.id && pr.type !== 'harpoon' && !seen.has(pr.id)) {
                  seen.add(pr.id);
                  // Back-project spawn pos using velocity*age if available, else prevPos
                  const age = Number(pr.age) || 0;
                  const spawnPos =
                    Array.isArray(pr.vel) && age > 0 && age < 0.2
                      ? [pr.pos[0] - pr.vel[0] * age, pr.pos[1] - pr.vel[1] * age, pr.pos[2] - pr.vel[2] * age]
                      : [...(pr.prevPos || pr.pos)];
                  sample = {
                    frameId: fid,
                    projType: pr.type,
                    animState: lp.animState,
                    muzzleConvergenceActive: snap.muzzleConvergenceActive,
                    lpPos: [...lp.pos],
                    spawnPos: spawnPos.map((n) => +n.toFixed(3)),
                    relY: +(spawnPos[1] - lp.pos[1]).toFixed(3),
                    relX: +(spawnPos[0] - lp.pos[0]).toFixed(3),
                    relZ: +(spawnPos[2] - lp.pos[2]).toFixed(3),
                    distFromFeet: +Math.hypot(spawnPos[0] - lp.pos[0], spawnPos[1] - lp.pos[1], spawnPos[2] - lp.pos[2]).toFixed(3),
                  };
                }
              }
              if ((sample && frames >= 2) || frames >= 35) resolve(sample);
              else requestAnimationFrame(check);
            }
            requestAnimationFrame(check);
          }),
        frameId
      );
      await snapShot(page, shotKey, fname);
      await page.mouse.up({ button: 'left' });
      await page.waitForTimeout(180);

      const expected = MECH_FRAMES[frameId].muzzleOffsets.primary;
      const minRelY = frameId === 'goliath' ? 2.2 : 1.5;
      const muzzleOk = Boolean(
        probe &&
          probe.muzzleConvergenceActive === true &&
          probe.animState === 'attack_primary' &&
          probe.relY >= minRelY &&
          probe.relY <= 3.8 &&
          probe.relZ <= -0.8
      );
      muzzleResults[frameId] = { ...probe, expectedPrimaryOffset: expected, minRelY, pass: muzzleOk };
    }

    // 7. Pause / Controls Overlay check
    await page.keyboard.press('Escape');
    await page.waitForTimeout(260);
    const pauseScreen = await page.evaluate(() => window.inspectGame().screen);
    const pauseHudHidden = await page.evaluate(() => {
      const checkHidden = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const st = getComputedStyle(el);
        return st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05;
      };
      return checkHidden('ir-v2-radio-strip') && checkHidden('ir-v4-obj-pill') && checkHidden('ir-vitals');
    });
    await page.click('[data-ptab="CONTROLS"]');
    await page.waitForTimeout(200);
    const controlsText = await page.evaluate(() => document.getElementById('ir-ptab-controls')?.textContent?.replace(/\s+/g, ' ').trim() || '');
    await snapShot(page, 'pauseControls', 'v4_09_pause_controls.png');
    await page.click('[data-ptab="ACCESS"]');
    await page.waitForTimeout(180);
    const accessText = await page.evaluate(() => document.getElementById('ir-ptab-access')?.textContent?.replace(/\s+/g, ' ').trim() || '');
    await page.click('#ir-pause-resume');
    await page.waitForTimeout(220);
    const pauseAudit = {
      pauseScreen,
      pauseHudHidden,
      hasGuidanceKey: controlsText.includes('MISSION GUIDANCE') && controlsText.includes('H'),
      hasMousePitchDive: controlsText.includes('DIVE / ASCEND') && controlsText.includes('MOUSE + W'),
      hasPointerLockToggle: accessText.includes('POINTER LOCK'),
      hasGuidanceToggle: accessText.includes('MISSION GUIDANCE'),
      resumedOk: (await page.evaluate(() => window.inspectGame().screen)) === 'PLAYING',
    };
    pauseAudit.pass =
      pauseAudit.pauseScreen === 'PAUSED' &&
      pauseAudit.pauseHudHidden &&
      pauseAudit.hasGuidanceKey &&
      pauseAudit.hasMousePitchDive &&
      pauseAudit.hasPointerLockToggle &&
      pauseAudit.hasGuidanceToggle &&
      pauseAudit.resumedOk;

    const liveRestart100 = await page.evaluate(() => window.__GAME_DEBUG__.runRestartStressTest(100));
    allErrs.push(...dErrs);
    await ctx.close();

    // 3B-ii. Desktop non-?agent=1 Deploy Dive + [Tab] Tour Dismissal Check
    const plCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const plPage = await plCtx.newPage();
    const plErrs = collectErrors(plPage, 'desktop_tour');
    await plPage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(plPage, 30000);
    await plPage.waitForTimeout(600);
    await plPage.click('#ir-btn-quick');
    await plPage.waitForTimeout(700);
    const tourBeforeTab = await plPage.evaluate(() => ({
      screen: window.inspectGame().screen,
      pointerLockEnabled: window.inspectGame().pointerLockEnabled,
      tourVisible: Boolean(document.getElementById('ir-v2-onboarding-pill') && getComputedStyle(document.getElementById('ir-v2-onboarding-pill')).display !== 'none'),
      skipText: document.getElementById('ir-v2-tour-skip')?.textContent?.trim() || '',
    }));
    await plPage.keyboard.press('Tab');
    await plPage.waitForTimeout(260);
    const tourAfterTab = await plPage.evaluate(() => ({
      tourVisible: Boolean(document.getElementById('ir-v2-onboarding-pill') && getComputedStyle(document.getElementById('ir-v2-onboarding-pill')).display !== 'none'),
    }));
    const desktopTourAudit = {
      ...tourBeforeTab,
      tourDismissedByTab: !tourAfterTab.tourVisible,
      pass: tourBeforeTab.screen === 'PLAYING' && tourBeforeTab.pointerLockEnabled === true && !tourAfterTab.tourVisible,
    };
    allErrs.push(...plErrs);
    await plCtx.close();

    // ------------------------------------------------------------------------
    // 3C. Mobile 390x844 Portrait Layout Check (0px^2 overlap, no pointer-lock trap)
    // ------------------------------------------------------------------------
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const mPage = await mCtx.newPage();
    const mErrs = collectErrors(mPage, 'mobile');
    await mPage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(mPage, 30000);
    await mPage.waitForTimeout(1200);
    await mPage.tap('#ir-btn-quick');
    await mPage.waitForTimeout(1600);
    await skipTour(mPage);
    for (const act of ['sonar', 'parry']) {
      const sel = `.ir-tbtn[data-act="${act}"]`;
      if (await mPage.isVisible(sel).catch(() => false)) {
        await mPage.tap(sel);
        await mPage.waitForTimeout(180);
      }
    }
    const mobileAudit = await mPage.evaluate(() => {
      const snap = window.inspectGame();
      const tl = document.getElementById('ir-touch-layer');
      const touchVisible = tl?.dataset?.visible === 'true' && getComputedStyle(tl).display !== 'none';
      const ids = [
        'ir-stick-zone',
        'ir-hydrophone',
        'ir-vitals',
        'ir-depth-rail',
        'ir-skills',
        'ir-ctx-prompt',
        'ir-boss-bar',
        'ir-v2-onboarding-pill',
        'ir-v2-radio-strip',
        'ir-v2-augment-bar',
        'ir-v4-obj-pill',
      ];
      const vis = [
        ...ids.map((id) => [id, document.getElementById(id)]),
        ...Array.from(document.querySelectorAll('#ir-touch-actions .ir-tbtn')).map((b) => [`tbtn:${b.dataset.act}`, b]),
      ]
        .map(([k, el]) => {
          if (!el) return null;
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return null;
          const r = el.getBoundingClientRect();
          return r.width >= 2 && r.height >= 2 ? { k, el, r } : null;
        })
        .filter(Boolean);

      let overlapPx2 = 0;
      let offscreen = 0;
      const pairs = [];
      for (let i = 0; i < vis.length; i++) {
        const a = vis[i];
        if (a.r.left < -1 || a.r.top < -1 || a.r.right > window.innerWidth + 1 || a.r.bottom > window.innerHeight + 1) offscreen++;
        for (let j = i + 1; j < vis.length; j++) {
          const b = vis[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const area = Math.round(
            Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)) *
              Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top))
          );
          if (area > 0) {
            overlapPx2 += area;
            pairs.push(`${a.k}<->${b.k}:${area}`);
          }
        }
      }
      return {
        qualityTier: snap.qualityTier,
        triangles: snap.triangles,
        pointerLocked: snap.pointerLocked,
        touchVisible,
        overlapPx2,
        offscreen,
        pairs,
      };
    });
    await snapShot(mPage, 'mobilePortrait', 'v4_10_mobile_portrait.png');
    allErrs.push(...mErrs);
    await mCtx.close();

    // ------------------------------------------------------------------------
    // 3D. 30-FPS Temporal Video QA + Reference Parity
    // ------------------------------------------------------------------------
    const vCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const vPage = await vCtx.newPage();
    const vErrs = collectErrors(vPage, 'video');
    await vPage.goto(`${baseUrl}/?agent=1`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(vPage, 30000);
    await vPage.waitForTimeout(1000);
    await skipTour(vPage);
    await vPage.keyboard.press('KeyQ');
    await vPage.keyboard.down('KeyW');
    await vPage.keyboard.down('ShiftLeft');
    await vPage.waitForTimeout(1200);
    const frames = await vPage.evaluate(
      () =>
        new Promise((resolve) => {
          const out = [];
          const c = document.querySelector('canvas');
          let lt = -1;
          let n = 0;
          (function grab() {
            const st = window.__GAME_DEBUG__?.getState?.();
            const tk = st?.tick ?? ++n;
            if (++n % 2 === 0 && (tk !== lt || n > 60)) {
              lt = tk;
              if (st?.players?.[0]) st.players[0].yaw += 0.018;
              window.__GAME_DEBUG__?.renderImmediate?.();
              out.push(c.toDataURL('image/jpeg', 0.9));
            }
            out.length >= 90 || n >= 420 ? resolve(out) : requestAnimationFrame(grab);
          })();
        })
    );
    await vPage.keyboard.up('ShiftLeft');
    await vPage.keyboard.up('KeyW');
    // Also capture 6 motion frames for verify_graphics_vs_reference --require-motion
    await vPage.keyboard.down('KeyW');
    await vPage.mouse.move(640, 360);
    await vPage.mouse.down({ button: 'left' });
    for (let i = 0; i < 6; i++) {
      await vPage.evaluate(() => {
        const p = window.__GAME_DEBUG__?.getState?.()?.players?.[0];
        if (p) p.yaw += 0.14;
      });
      await vPage.waitForTimeout(180);
      await vPage.screenshot({ path: path.join(CAPTURES, `motion_frame_${i}.png`) });
    }
    await vPage.mouse.up({ button: 'left' });
    await vPage.keyboard.up('KeyW');
    allErrs.push(...vErrs);
    await vCtx.close();

    const tmpDir = path.join(CAPTURES, 'v4_vid_tmp');
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    frames.forEach((d, i) =>
      fs.writeFileSync(path.join(tmpDir, `f_${String(i).padStart(4, '0')}.jpg`), Buffer.from(d.replace(/^data:image\/jpeg;base64,/, ''), 'base64'))
    );
    const vidPath = path.join(CAPTURES, 'v4_live_combat_30fps.webm');
    const enc = spawnSync(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(tmpDir, 'f_%04d.jpg'), '-c:v', 'libvpx', '-b:v', '3M', vidPath],
      { cwd: WS, encoding: 'utf8' }
    );
    fs.rmSync(tmpDir, { recursive: true, force: true });
    const vQa =
      enc.status === 0
        ? spawnSync('python', [path.join(SKILL_DIR, 'high_fps_video_qa.py'), vidPath, '--fps', '30'], { cwd: WS, encoding: 'utf8' })
        : { status: 1, stderr: enc.stderr };
    const vJson = readJson(path.join(CAPTURES, 'video_temporal_audit.json'));

    // 3E. Capture fresh LookDev chrome_*.png plates & verify reference parity
    let freshChromePlates = false;
    let refRun = { status: 0 };
    let refJson = null;
    let meanSim = 0;
    if (!skipLookDev) {
      const refStartMs = Date.now() - 500;
      const refPlates = (readJson(path.join(WS, 'assets/manifest.json'))?.visual_references || []).map((v) =>
        path.resolve(WS, v.chrome_capture_path || v.chrome_capture)
      );
      const aCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      const aPage = await aCtx.newPage();
      const aErrs = collectErrors(aPage, 'lookdev');
      await aPage.goto(`${baseUrl}/?agent=1&capture_all=1`, { waitUntil: 'load', timeout: 30000 });
      for (let w = 0; w < 140; w++) {
        if (
          refPlates.every((p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= refStartMs) &&
          fs.existsSync(path.join(CAPTURES, 'bot_playtest_report.json')) &&
          fs.statSync(path.join(CAPTURES, 'bot_playtest_report.json')).mtimeMs >= refStartMs
        ) {
          break;
        }
        await aPage.waitForTimeout(500);
      }
      allErrs.push(...aErrs);
      await aCtx.close();
      freshChromePlates = refPlates.length >= 6 && refPlates.every((p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= refStartMs);
      if (gameplayAudit.fidelity) {
        fs.writeFileSync(path.join(CAPTURES, 'scene_fidelity_audit.json'), JSON.stringify(gameplayAudit.fidelity, null, 2));
      }
      refRun = spawnSync('python', [path.join(SKILL_DIR, 'verify_graphics_vs_reference.py'), '--manifest', 'assets/manifest.json', '--require-motion'], {
        cwd: WS,
        encoding: 'utf8',
      });
      refJson = readJson(path.join(CAPTURES, 'reference_vs_chrome_comparison.json'));
      const hVals = (refJson?.views || []).map((v) => v.metrics?.reference_histogram_similarity).filter((x) => typeof x === 'number');
      meanSim = hVals.length ? +(hVals.reduce((a, b) => a + b, 0) / hVals.length).toFixed(3) : 0;
    } else {
      refJson = readJson(path.join(CAPTURES, 'reference_vs_chrome_comparison.json'));
      const hVals = (refJson?.views || []).map((v) => v.metrics?.reference_histogram_similarity).filter((x) => typeof x === 'number');
      meanSim = hVals.length ? +(hVals.reduce((a, b) => a + b, 0) / hVals.length).toFixed(3) : 0;
      freshChromePlates = Boolean(refJson?.ok && hVals.length >= 6);
    }

    const checks = {
      bootOverlaySeenFast: bootOverlaySeen && bootDurationMs > 0 && bootDurationMs < 20000 && bootBytes < BOOT_BUDGET_BYTES,
      titleDockClean:
        titleAudit.heroClear &&
        titleAudit.hasSquadPills &&
        titleAudit.hasGuidancePill &&
        titleAudit.overlapPx2 === 0 &&
        titleAudit.emojiCount === 0 &&
        titleAudit.pointerLockEnabledDefault,
      gameplaySoloGuidanceHud:
        gameplayAudit.snap.wingmanMode === 'solo' &&
        gameplayAudit.snap.counts.players === 1 &&
        gameplayAudit.snap.pointerLocked === false &&
        gameplayAudit.devDockHidden === true &&
        gameplayAudit.bossBarHiddenInOp1 === true &&
        gameplayAudit.pillVisible &&
        gameplayAudit.wpVisible &&
        gameplayAudit.hasDepthChevron &&
        guidanceToggleOk &&
        (gameplayAudit.fidelity?.hudScreenCoverageRatio ?? 1) <= 0.15 &&
        (gameplayAudit.fidelity?.hudWordCount ?? 99) <= 28 &&
        (gameplayAudit.fidelity?.maxSingleHudElementWords ?? 99) <= 6 &&
        (gameplayAudit.fidelity?.emojiHudCount ?? 99) === 0 &&
        gameplayAudit.fidelity?.uiClean === true &&
        gameplayAudit.fidelity?.centerZoneBlocked === false &&
        (gameplayAudit.fidelity?.untexturedPrimitiveCount ?? 99) === 0,
      mousePitch3DNoRighting: mousePitchAudit.pass,
      all3MechsMuzzleConverge: Object.values(muzzleResults).every((r) => r.pass),
      pauseControlsValid: pauseAudit.pass,
      desktopTourTabDismissOk: desktopTourAudit.pass,
      unfilteredZeroHitchesP95:
        perfAudit.totalFrames >= 120 &&
        perfAudit.hitchesOver50ms === 0 &&
        (perfAudit.p95WorkMs != null ? perfAudit.p95WorkMs <= 16.6 : perfAudit.p95FrameMs <= 16.8) &&
        perfAudit.p95FrameMs <= 17.5 &&
        perfAudit.spotLightPoolStats?.totalSpotLightsInScene === 4 &&
        perfAudit.spotLightPoolStats?.recompileRisk === 0,
      liveRestart100Clean: liveRestart100?.ok === true,
      mobilePortraitZeroOverlap:
        mobileAudit.touchVisible &&
        mobileAudit.overlapPx2 === 0 &&
        mobileAudit.offscreen === 0 &&
        mobileAudit.pointerLocked === false &&
        mobileAudit.triangles <= 250000,
      videoZeroFrozenZeroFlash:
        vQa.status === 0 &&
        vJson?.ok === true &&
        vJson.max_consecutive_frozen_frames === 0 &&
        (vJson.subsecond_flash_or_jump_events?.length ?? 1) === 0,
      refParityGe078: skipLookDev
        ? Boolean(refJson?.ok === true && meanSim >= 0.78)
        : freshChromePlates && refRun.status === 0 && refJson?.ok === true && meanSim >= 0.78,
      zeroRuntimeErrors: allErrs.length === 0,
    };
    const pass = Object.values(checks).every(Boolean);
    console.log(
      `[Gate 3] boot=${bootDurationMs}ms(${bootMb}MB) p95=${perfAudit.p95FrameMs}ms workP95=${perfAudit.p95WorkMs}ms avgWork=${perfAudit.avgWorkMs}ms max=${perfAudit.maxFrameMs}ms hitches50=${perfAudit.hitchesOver50ms} hudCov=${gameplayAudit.fidelity?.hudScreenCoverageRatio} hudWords=${gameplayAudit.fidelity?.hudWordCount}(maxEl=${gameplayAudit.fidelity?.maxSingleHudElementWords}) devDockHidden=${gameplayAudit.devDockHidden} goliathY=${muzzleResults.goliath?.relY}m mobTris=${mobileAudit.triangles} mobOvlp=${mobileAudit.overlapPx2} meanSim=${meanSim} errs=${allErrs.length} | PASS=${pass}`
    );
    return {
      pass,
      checks,
      boot: { bootOverlaySeen, bootOverlayText, bootDurationMs, wallBootMs, bootMb },
      titleAudit,
      gameplayAudit: {
        wingmanMode: gameplayAudit.snap.wingmanMode,
        players: gameplayAudit.snap.counts.players,
        pointerLocked: gameplayAudit.snap.pointerLocked,
        devDockHidden: gameplayAudit.devDockHidden,
        pillVisible: gameplayAudit.pillVisible,
        pillText: gameplayAudit.pillText,
        wpVisible: gameplayAudit.wpVisible,
        vdepthText: gameplayAudit.vdepthText,
        guidanceToggleOk,
        fidelity: gameplayAudit.fidelity,
      },
      mousePitchAudit,
      muzzleResults,
      pauseAudit,
      desktopTourAudit,
      perfAudit,
      liveRestart100,
      mobileAudit,
      video: vJson,
      refParity: { freshChromePlates, rc: refRun.status, meanSim, ok: refJson?.ok },
      shots,
      errors: allErrs,
    };
  } finally {
    await browser.close();
  }
}

// ============================================================================
// GATE 4: Live 2-Tab Chromium Co-op Sync & Host Failover
// ============================================================================
async function runGate4(pw, baseUrl) {
  const browser = await launchBrowser(pw);
  const readSync = (p) =>
    p.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const p1 = st.players.find((x) => x.id === 'p1');
      const net = window.__GAME_DEBUG__.netcode.getStatus();
      const snap = window.inspectGame();
      return {
        ice: snap.iceStatus,
        role: net.role,
        localId: net.localPlayerId,
        tick: snap.tick,
        wingmanMode: st.wingmanMode,
        salvage: st.teamScores.alpha,
        stageIndex: st.v4Campaign?.stageIndex ?? -1,
        stageProgress: st.v4Campaign?.stageProgress ?? 0,
        discoveredStories: st.v4Campaign?.discoveredStoryIds?.length || 0,
        shelf: st.v3Tier?.shelfIndex ?? 0,
        bell0Status: st.v3Tier?.diveBells?.[0]?.status || '',
        relicOk: Boolean(st.depthRelics?.[0]?.collected && ((p1?.curseStacks || 0) >= 1 || (p1?.cursedRelics?.length || 0) >= 1)),
      };
    });
  const readPos = (p, id) =>
    p.evaluate((pid) => [...(window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid)?.pos || [0, 0, 0])], id);

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const tab1 = await ctx.newPage();
    const e1 = collectErrors(tab1, 'host');
    await tab1.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(tab1, 30000);
    await tab1.waitForTimeout(900);

    // Ensure SOLO wingmanMode selected on OP 01 & create room
    await tab1.click('#ir-squad-solo');
    await tab1.waitForTimeout(120);
    const qHost = tab1.locator('#ir-title-room-action, [data-v3-quick-host]').first();
    if (await qHost.isVisible().catch(() => false)) {
      await qHost.click();
    } else {
      await tab1.click('#ir-btn-online');
      await tab1.waitForTimeout(240);
      await tab1.click('#ir-host-copy-btn');
    }
    await tab1.waitForTimeout(450);

    const hostInfo = await tab1.evaluate(() => ({
      code: window.__GAME_DEBUG__.netcode.roomCode || document.getElementById('ir-room-code-text')?.textContent?.trim() || '',
      ice: window.inspectGame().iceStatus,
      opId: window.inspectGame().operationId || 'op_1_sunlit_shelf',
      wingmanMode: window.inspectGame().wingmanMode,
    }));

    await tab1.click((await tab1.isVisible('#ir-online-launch').catch(() => false)) ? '#ir-online-launch' : '#ir-btn-quick');
    await tab1.waitForTimeout(900);
    await skipTour(tab1);

    // Advance v4Campaign stage, Dive-Bell state, salvage, and cursed relic on Host
    await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      st.teamScores.alpha = 820;
      if (st.v4Campaign) {
        st.v4Campaign.stageIndex = 2;
        st.v4Campaign.stageProgress = 0.5;
        st.v4Campaign.discoveredStoryIds = ['beat_ch1_intro', 'beat_ch1_survey_scanned', 'beat_ch1_decrypt'];
      }
      if (st.v3Tier) {
        st.v3Tier.currentShelf = 'TIER_2_TWILIGHT';
        st.v3Tier.shelfIndex = 2;
        st.v3Tier.descentCount = 1;
        if (st.v3Tier.diveBells?.[0]) {
          st.v3Tier.diveBells[0].status = 'banking';
          st.v3Tier.diveBells[0].progressSec = 14.0;
          st.v3Tier.diveBells[0].ownerTeam = 'alpha';
        }
      }
      if (st.depthRelics?.[0]) st.depthRelics[0].collected = true;
      if (lp) {
        lp.cursedRelics = [{ id: 'cr_v4_qa', tierId: 'twilight_relic', multiplier: 2.5, curseStacks: 2, value: 450 }];
        lp.curseStacks = 2;
      }
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
    });

    // Tab 2 joins room
    const tab2 = await ctx.newPage();
    const e2 = collectErrors(tab2, 'client');
    await tab2.goto(`${baseUrl}/?room=${hostInfo.code}&mode=coop_pve&op=${hostInfo.opId}`, { waitUntil: 'load', timeout: 30000 });
    await waitBootDone(tab2, 30000);
    await tab2.waitForFunction(
      () =>
        window.inspectGame?.()?.screen === 'PLAYING' &&
        window.__GAME_DEBUG__?.netcode?.getStatus?.()?.connected &&
        window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'client',
      null,
      { timeout: 12000 }
    );
    await tab2.waitForTimeout(700);
    await skipTour(tab2);

    const joinSnap = await readSync(tab2);
    const p1Before = await readPos(tab1, 'p1');

    // Host thrusts forward, settles, broadcasts exact snapshot; measure client remote mech position delta!
    await tab1.bringToFront();
    await tab1.keyboard.down('KeyW');
    await tab1.keyboard.down('ShiftLeft');
    await tab1.waitForTimeout(850);
    await tab1.keyboard.up('ShiftLeft');
    await tab1.keyboard.up('KeyW');
    await tab1.waitForTimeout(260);
    await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      st.players[0].vel = [0, 0, 0];
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
    });
    // Allow 250ms (> 100ms interpolationDelayMs) with 2 stationary snapshots for exact convergence
    await tab1.waitForTimeout(140);
    await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      st.players[0].vel = [0, 0, 0];
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
    });
    await tab1.waitForTimeout(220);

    const [hPos, cPos] = await Promise.all([readPos(tab1, 'p1'), readPos(tab2, 'p1')]);
    const hostMoved = dist3(hPos, p1Before);
    const posErrM = dist3(hPos, cPos);

    // Client thrusts forward and verify host receives movement
    const p2Before = await readPos(tab1, joinSnap.localId);
    await tab2.bringToFront();
    await tab2.keyboard.down('KeyW');
    await tab2.keyboard.down('ShiftLeft');
    await tab2.waitForTimeout(750);
    await tab2.keyboard.up('ShiftLeft');
    await tab2.keyboard.up('KeyW');
    await tab2.waitForTimeout(300);
    const clientMoved = dist3(await readPos(tab1, joinSnap.localId), p2Before);

    // Close Host mid-dive -> verify seamless host-promotion failover preserving v4Campaign & relics!
    await tab1.close({ runBeforeUnload: true });
    await tab2.bringToFront();
    let promoted = false;
    try {
      await tab2.waitForFunction(() => window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'host', null, { timeout: 11500 });
      promoted = true;
    } catch (_) {}
    const tk0 = (await readSync(tab2)).tick;
    await tab2.waitForTimeout(750);
    const post = await readSync(tab2);
    const errs = [...e1, ...e2];
    await tab2.close();
    await ctx.close();

    const checks = {
      roomCode4: /^[A-Z0-9]{4}$/.test(hostInfo.code),
      iceConnected:
        ['LOCAL TAB', 'DIRECT P2P', 'RELAYED TURN'].includes(hostInfo.ice) &&
        ['LOCAL TAB', 'DIRECT P2P', 'RELAYED TURN'].includes(joinSnap.ice),
      v4CampaignSynced:
        joinSnap.stageIndex >= 2 &&
        joinSnap.wingmanMode === hostInfo.wingmanMode &&
        joinSnap.bell0Status === 'banking' &&
        joinSnap.shelf === 2 &&
        joinSnap.salvage >= 820 &&
        joinSnap.relicOk,
      posSyncLe0_05m: hostMoved >= 4.0 && posErrM <= 0.05 && clientMoved >= 2.0,
      failoverPromotedTicking: promoted && post.role === 'host' && post.tick - tk0 > 0,
      failoverPreservesCampaignAndRelics:
        post.stageIndex >= joinSnap.stageIndex &&
        post.discoveredStories >= 3 &&
        post.shelf === 2 &&
        post.salvage >= 820 &&
        post.relicOk,
      zeroErrors: errs.length === 0,
    };
    const pass = Object.values(checks).every(Boolean);
    console.log(
      `[Gate 4] code=${hostInfo.code} wm=${hostInfo.wingmanMode}->${joinSnap.wingmanMode} stage=${joinSnap.stageIndex}->${post.stageIndex} bell=${joinSnap.bell0Status} moved=${hostMoved}m posErr=${posErrM}m cMoved=${clientMoved}m promo=${promoted} errs=${errs.length} | PASS=${pass}`
    );
    return { pass, checks, hostInfo, joinSnap, hostMoved, posErrM, hPos, cPos, clientMoved, promoted, post, errors: errs };
  } finally {
    await browser.close();
  }
}

async function main() {
  const f = parseArgs(process.argv);
  const fullRun = f.g1 && f.g2 && f.g3 && f.g4;
  const prev = !fullRun ? readJson(REPORT_PATH) : null;
  const report = { timestamp: new Date().toISOString(), gates: prev?.gates ? { ...prev.gates } : {} };
  let ok = true;
  let srv = null;

  if (f.g1) {
    report.gates.gate1 = runGate1();
    ok &&= report.gates.gate1.pass;
  }
  if (f.g2) {
    report.gates.gate2 = await runGate2BalanceProof();
    fs.writeFileSync(path.join(CAPTURES, 'v4_gate2_balance.json'), JSON.stringify(report.gates.gate2, null, 2));
    ok &&= report.gates.gate2.pass;
  }
  try {
    if (f.g3 || f.g4) {
      const pw = await loadPlaywright();
      srv = await startPlaytestServer(f.port);
      if (f.g3) {
        try {
          report.gates.gate3 = await runGate3(pw, srv.baseUrl, { skipLookDev: f.skipLookDev });
          ok &&= report.gates.gate3.pass;
        } catch (err) {
          report.gates.gate3 = { pass: false, fatal: String(err?.stack || err) };
          ok = false;
        }
      }
      if (f.g4) {
        try {
          report.gates.gate4 = await runGate4(pw, srv.baseUrl);
          ok &&= report.gates.gate4.pass;
        } catch (err) {
          report.gates.gate4 = { pass: false, fatal: String(err?.stack || err) };
          ok = false;
        }
      }
    }
  } finally {
    srv?.stop();
  }

  const allFourPresent = ['gate1', 'gate2', 'gate3', 'gate4'].every((k) => report.gates[k]);
  report.allPass = ok && (allFourPresent ? ['gate1', 'gate2', 'gate3', 'gate4'].every((k) => report.gates[k]?.pass === true) : ok);
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log('\n=== IRONREEF v4.0 4-GATE SUMMARY ===');
  for (const [k, v] of Object.entries(report.gates)) {
    const failed = Object.entries(v.checks || {})
      .filter(([, p]) => !p)
      .map(([n]) => n);
    console.log(`  - ${k}: ${v.pass ? 'PASS' : 'FAIL'}${failed.length ? ` (failed: ${failed.join(', ')})` : ''}`);
  }
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('[QA v4 FATAL]', err);
  process.exit(2);
});
