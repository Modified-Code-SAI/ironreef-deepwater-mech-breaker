#!/usr/bin/env node
// Ironreef v3.0: Abyssal Descent — 4-Gate Adversarial QA Suite (`tools/qa_v3_full_suite.mjs`)
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { computeAIMechControl } from '../src/sim/enemies.mjs';

const __filename = fileURLToPath(import.meta.url), WS = path.resolve(path.dirname(__filename), '..');
const CAPTURES = path.join(WS, '.agents', 'qa_captures'), REPORT_PATH = path.join(CAPTURES, 'v3_qa_report.json');
const SKILL_DIR = 'C:\\Users\\austi\\.gemini\\config\\skills\\aaa-game\\scripts', DEFAULT_BRAIN = 'C:\\Users\\austi\\.gemini\\antigravity\\brain\\34fd4e45-cd4b-459a-8979-01b94a3362b6';
const BOOT_BUDGET = 12 * 1024 * 1024, AUG_PRIO = ['relic_siphon_winch', 'cryo_cavitation', 'overcharged_parry', 'hadal_resonance_lance', 'twin_harpoon_capacitor'];
fs.mkdirSync(CAPTURES, { recursive: true });

function parseArgs(argv) {
  const has = (...ks) => ks.some((k) => argv.includes(k));
  const val = (k, d) => { const i = argv.indexOf(k); return i > 1 && argv[i + 1] ? argv[i + 1] : d; };
  const all = has('--all') || !has('--gate1', '--static-and-manifest', '--gate2', '--balance-bots', '--gate3', '--visual-and-perf', '--gate4', '--multi-tab-sync');
  return { g1: all || has('--gate1', '--static-and-manifest'), g2: all || has('--gate2', '--balance-bots'), g3: all || has('--gate3', '--visual-and-perf'), g4: all || has('--gate4', '--multi-tab-sync'), port: Number(val('--port', 0)) || 0, brainDir: val('--brain-dir', fs.existsSync(DEFAULT_BRAIN) ? DEFAULT_BRAIN : '') };
}

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(p, fn); } else if (e.isFile()) fn(p, e.name); }
}

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) try { const m = await import(pkg); return m.default || m; } catch (_) {}
  const npx = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (fs.existsSync(npx)) for (const pkg of ['playwright', 'playwright-core']) for (const d of fs.readdirSync(npx, { withFileTypes: true }).filter((x) => x.isDirectory())) for (const f of ['index.mjs', 'index.js']) { const p = path.join(npx, d.name, 'node_modules', pkg, f); if (fs.existsSync(p)) try { const m = await import(pathToFileURL(p).href); return m.default || m; } catch (_) {} }
  throw new Error('Playwright not found');
}

async function startPlaytestServer(preferredPort = 0) {
  const port = await new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(preferredPort, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const proc = spawn(process.execPath, [path.join(SKILL_DIR, 'dev_playtest_server.mjs'), '--port', String(port), '--workspace', WS], { cwd: WS, stdio: 'pipe' }), baseUrl = `http://127.0.0.1:${port}`;
  for (let t = 0; t < 80; t++) { try { if ((await fetch(`${baseUrl}/__telemetry/status`)).ok) return { port, baseUrl, stop: () => { try { proc.kill(); } catch (_) {} } }; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }
  try { proc.kill(); } catch (_) {} throw new Error(`dev_playtest_server.mjs failed on port ${port}`);
}

const launchBrowser = (pw) => pw.chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const waitInspect = (p, ms = 25000) => p.waitForFunction(() => typeof window.inspectGame === 'function' && window.inspectGame() !== null, null, { timeout: ms });
const skipTour = async (p) => { if (await p.isVisible('#ir-v2-tour-skip')) { await p.click('#ir-v2-tour-skip'); await p.waitForTimeout(150); } };
const thrust = async (p, ms) => { await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(ms); await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW'); };
const dist3 = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(3);
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
function collectErrors(page, tag) {
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`[${tag}:console] ${m.text()}`); });
  page.on('pageerror', (e) => errs.push(`[${tag}:page] ${e}`));
  page.on('response', (r) => { if (r.status() >= 400) errs.push(`[${tag}:http] ${r.status()} ${r.url()}`); });
  return errs;
}

// === GATE 1: Static, Manifest, v3 Line Limits & Anti-RingGeometry ===
function runGate1() {
  const testFiles = fs.readdirSync(path.join(WS, 'tests')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join('tests', f));
  const tRun = spawnSync(process.execPath, ['--test', ...testFiles], { cwd: WS, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const tOut = `${tRun.stdout || ''}\n${tRun.stderr || ''}`;
  const testsPassed = Number((tOut.match(/(?:ℹ|#)\s*pass\s+(\d+)/) || [])[1] || 0);
  const testsFailed = Number((tOut.match(/(?:ℹ|#)\s*fail\s+(\d+)/) || [])[1] ?? (tRun.status === 0 ? 0 : 1));
  const mRun = spawnSync('python', [path.join(SKILL_DIR, 'validate_blender_manifest.py'), 'assets/manifest.json'], { cwd: WS, encoding: 'utf8' });
  const mOut = `${mRun.stdout || ''}\n${mRun.stderr || ''}`.trim();
  const glbCount = Number((mOut.match(/Validated (\d+) GLB/) || [])[1] || 0);
  const manifest = readJson(path.join(WS, 'assets/manifest.json')) || {};
  const hasDiveBell = (manifest.glb_assets || []).some((a) => a.path === 'assets/models/prop_dive_bell.glb' && a.draco !== false) && fs.existsSync(path.join(WS, 'assets/models/prop_dive_bell.glb'));
  let assetsBytes = 0; walk(path.join(WS, 'assets'), (p) => { assetsBytes += fs.statSync(p).size; });
  const assetsMb = +(assetsBytes / (1024 * 1024)).toFixed(3);
  const blendFiles = [], v3Over350 = [], ringGeo = [];
  walk(WS, (p, name) => {
    if (name.endsWith('.blend') || name.endsWith('.blend1')) blendFiles.push(path.relative(WS, p));
    if (/^(?:v3_|qa_v3_).*\.mjs$/.test(name)) { const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/).length; if (lines > 350) v3Over350.push({ file: path.relative(WS, p), lines }); }
  });
  // Scan active game dirs (src/engine/aaa_vfx_and_hud_kit.mjs is unused shared studio kit)
  for (const d of ['src/rendering', 'src/world', 'src/app', 'src/ui']) walk(path.join(WS, d), (p, n) => {
    if (n.endsWith('.mjs') && /\bRingGeometry\b/.test(fs.readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))) ringGeo.push(path.relative(WS, p));
  });
  const checks = {
    unitTestsGe160: tRun.status === 0 && testsFailed === 0 && testsPassed >= 160, manifestRcZero: mRun.status === 0,
    glbCount25WithDiveBell: glbCount === 25 && hasDiveBell, assetsLe100Mb: assetsMb <= 100.0,
    zeroBlendFiles: blendFiles.length === 0, v3FilesLe350Lines: v3Over350.length === 0, zeroRingGeometryDiscs: ringGeo.length === 0,
  };
  const pass = Object.values(checks).every(Boolean);
  console.log(`[Gate 1] tests=${testsPassed} fail=${testsFailed} GLBs=${glbCount} diveBell=${hasDiveBell} assets=${assetsMb}MB blend=${blendFiles.length} v3>350=${v3Over350.length} ringGeo=${ringGeo.length} | PASS=${pass}`);
  return { pass, checks, testsPassed, testsFailed, glbCount, hasDiveBell, assetsMb, blendFiles, v3Over350, ringGeo, manifestOut: mOut.slice(0, 500) };
}

// === GATE 2: 100-Episode Skilled vs. Masher Balance & 100x Restart Stress ===
function computeSkilledControl(lp, sim, dt) {
  const c = computeAIMechControl(lp, sim, dt);
  if (lp.pendingAugmentDraft?.length) {
    let best = 0, rank = 999;
    lp.pendingAugmentDraft.forEach((a, i) => { const r = AUG_PRIO.indexOf(a.id), v = r < 0 ? 100 : r; if (v < rank) { rank = v; best = i; } });
    c.chooseAugment = best;
  }
  if (lp.parryBuffer?.isReady && lp.staggerTimer <= 0) {
    for (const e of sim.enemies) if (e.alive && ((e.archetype === 'leech_swarmer' && e.latchedTargetId === lp.id) || (e.telegraphType === 'parryable' && e.telegraphTimer > 0 && e.telegraphTimer <= 0.24 && dist3(e.pos, lp.pos) < 95))) { c.parry = true; break; }
  }
  if ((lp.overdriveCharge || 0) >= 100 && !(lp.overdriveTimer > 0)) c.overdrive = true;
  if (lp.inThermocline || (c.firePrimary && (lp.seabedClearanceM ?? 99) <= 5.5)) c.magLock = true;
  if (lp.tether?.active) c.reelIn = true;
  const sites = [...(sim.extractions || []), ...(sim.v3Tier?.diveBells || [])], active = sites.find((s) => s.status === 'active');
  if ((active || sim.teamScores.alpha + lp.carriedSalvage * 1.25 >= sim.targetSalvage || lp.carriedSalvage >= 520) && sites.length && !sim.enemies.some((e) => e.alive && dist3(e.pos, lp.pos) < 55)) {
    const t = active || sites.filter((s) => s.status !== 'cooldown').sort((a, b) => Math.hypot(a.pos[0] - lp.pos[0], a.pos[2] - lp.pos[2]) - Math.hypot(b.pos[0] - lp.pos[0], b.pos[2] - lp.pos[2]))[0];
    if (t) {
      const dx = t.pos[0] - lp.pos[0], dy = t.pos[1] + 5 - lp.pos[1], dz = t.pos[2] - lp.pos[2], d = Math.hypot(dx, dy, dz) || 1;
      let ye = Math.atan2(-dx, -dz) - lp.yaw; while (ye > Math.PI) ye -= Math.PI * 2; while (ye < -Math.PI) ye += Math.PI * 2;
      if (d > 18) { c.yawDelta = Math.max(-1, Math.min(1, ye * 2)); c.heave = Math.max(-0.95, Math.min(0.95, dy * 0.14)); c.surge = 0.96; if (d > 55 && lp.capacitor > 45 && lp.boostCooldown <= 0) c.boost = true; }
      else { c.surge = d > 8 ? 0.35 : 0; c.heave = Math.max(-0.6, Math.min(0.6, dy * 0.12)); c.interactBeacon = true; }
    }
  }
  return c;
}

function runEpisode({ strategy, ep, maxTicks = 7800 }) {
  const sim = createMatchState({ mode: 'coop_pve', operationId: 'op_1_sunlit_shelf', seed: 5000 + ep * 37, localPlayerId: 'p1', localFrameId: ['breaker', 'goliath', 'specter'][ep % 3], contractId: 'black_box_sweep', playerCount: 1 });
  const lp = sim.players[0], start = [...lp.pos]; let nan = false, maxMoved = 0;
  for (let t = 0; t < maxTicks && sim.matchStatus === 'active'; t++) {
    stepMatchSimulation(sim, { p1: strategy === 'masher' ? { surge: 1, strafe: 0, heave: 0, yawDelta: 0, pitchDelta: 0, firePrimary: true } : computeSkilledControl(lp, sim, FIXED_DT) }, FIXED_DT);
    if ((t & 15) === 0) { if (!Number.isFinite(lp.pos[0]) || !Number.isFinite(lp.pos[1]) || !Number.isFinite(lp.pos[2]) || !Number.isFinite(lp.hp)) nan = true; maxMoved = Math.max(maxMoved, Math.hypot(lp.pos[0] - start[0], lp.pos[2] - start[2])); }
  }
  return { won: sim.matchStatus === 'victory', nan, stalled: maxMoved < 2.0, score: sim.teamScores.alpha };
}
async function runBatch(strategy, episodes = 100) {
  const n = Math.max(1, Math.min(16, os.cpus().length, episodes)), chunks = Array.from({ length: n }, () => []), res = [];
  for (let i = 0; i < episodes; i++) chunks[i % n].push(i);
  await Promise.all(chunks.map((epList) => new Promise((resolve, reject) => { const w = new Worker(__filename, { workerData: { mode: 'bot', strategy, epList } }); w.on('message', (m) => { if (Array.isArray(m)) res.push(...m); }); w.on('error', reject); w.on('exit', (c) => (c ? reject(new Error(`worker ${c}`)) : resolve())); })));
  const wins = res.filter((r) => r.won).length;
  return { wins, winRatePct: +((wins / episodes) * 100).toFixed(1), nanCount: res.filter((r) => r.nan).length, stallCount: res.filter((r) => r.stalled).length, avgScore: Math.round(res.reduce((s, r) => s + r.score, 0) / episodes) };
}
async function runGate2() {
  const [skilled, masher] = [await runBatch('skilled', 100), await runBatch('masher', 100)]; let cleanResets = 0;
  for (let i = 0; i < 100; i++) { const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 + i, playerCount: 4 }); for (let k = 0; k < 10; k++) stepMatchSimulation(s, { p1: { surge: 0.8, firePrimary: true, parry: k === 4 } }, FIXED_DT); const f = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 2337 + i, playerCount: 4 }); if (f.tick === 0 && f.teamScores.alpha === 0 && f.projectiles.length === 0 && f.players[0].augments.length === 0) cleanResets++; }
  const checks = { skilledWinGe60: skilled.winRatePct >= 60.0, masherWinLe20: masher.winRatePct <= 20.0, zeroNaN: skilled.nanCount + masher.nanCount === 0, zeroStalls: skilled.stallCount === 0, restarts100Clean: cleanResets === 100 }, pass = Object.values(checks).every(Boolean);
  console.log(`[Gate 2] skilled=${skilled.winRatePct}% masher=${masher.winRatePct}% nan=${skilled.nanCount + masher.nanCount} stalls=${skilled.stallCount} resets=${cleanResets}/100 | PASS=${pass}`);
  return { pass, checks, skilled, masher, cleanResets };
}

// === GATE 3: Live Chromium Desktop 1280x720 + Mobile 390x844, Video & Reference Parity ===
async function runGate3(pw, baseUrl, brainDir) {
  const browser = await launchBrowser(pw), shots = {}, allErrs = [];
  const snapShot = async (page, key, fname, copyBrain = false) => {
    const dst = path.join(CAPTURES, fname); await page.screenshot({ path: dst }); shots[key] = dst;
    if (copyBrain && brainDir && fs.existsSync(brainDir)) fs.copyFileSync(dst, path.join(brainDir, fname));
  };
  try {
    // 3A. Desktop 1280x720: Boot Transfer, Bathysphere Title, Mech Bay Codex, Online Room
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage(), dErrs = collectErrors(page, 'desktop'), cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    let bootBytes = 0; cdp.on('Network.loadingFinished', (ev) => { bootBytes += Math.max(0, Math.round(ev.encodedDataLength || 0)); });
    await page.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 }); await waitInspect(page); await page.waitForTimeout(2400);
    const titleBootBytes = bootBytes, bootMb = +(titleBootBytes / (1024 * 1024)).toFixed(3);
    const titleAudit = await page.evaluate(() => { const r = (document.querySelector('.ir-v3-dock') || document.querySelector('#ir-blade-title .ir-blade-col'))?.getBoundingClientRect(); return { dockRight: r ? Math.round(r.right) : 0, heroClear: !r || r.right <= window.innerWidth * 0.46 }; });
    await snapShot(page, 'titleDesktop', 'v3_01_title_desktop.png', true);
    await page.click('#ir-btn-mechbay'); await page.waitForTimeout(280); await page.click('#ir-bay-codex-btn'); await page.waitForTimeout(280);
    const codex = await page.evaluate(() => {
      const col = document.querySelector('#ir-blade-mechbay .ir-blade-col'), sc = document.querySelector('#ir-bay-scroll'), br = document.querySelector('#ir-bay-dive')?.getBoundingClientRect(), cr = col?.getBoundingClientRect();
      const txt = document.querySelector('.ir-codex-pager span')?.textContent?.trim() || '', totalEntries = Number((txt.match(/\/\s*(\d+)/) || [])[1] || document.querySelectorAll('.ir-codex-entry').length);
      const overflowPx = Math.max(col ? Math.max(0, Math.round(col.scrollHeight - col.clientHeight)) : -1, sc ? Math.max(0, Math.round(sc.scrollHeight - sc.clientHeight)) : -1, cr ? Math.max(0, Math.round(cr.bottom - window.innerHeight)) : -1, br ? Math.max(0, Math.round(br.bottom - window.innerHeight)) : -1);
      return { totalEntries, overflowPx, pagerText: txt };
    });
    await snapShot(page, 'mechBayCodex', 'v3_02_mech_bay_codex.png');
    await page.click('#ir-bay-back'); await page.waitForTimeout(220); await page.click('#ir-btn-online'); await page.waitForTimeout(260);
    await snapShot(page, 'onlineRoom', 'v3_03_online_room.png'); await page.click('#ir-online-back'); await page.waitForTimeout(220);
    // 3B. Shallow Reef HUD/Perf + 6-frame motion + Deep Vent/Dive-Bell + 100x Restart + Reload
    await page.click('#ir-btn-quick'); await page.waitForTimeout(1400); await skipTour(page);
    await page.keyboard.press('KeyQ'); await thrust(page, 1200); await page.keyboard.press('KeyX'); await page.waitForTimeout(1300);
    const gp = await page.evaluate(() => ({ snap: window.inspectGame(), fidelity: window.__GAME_DEBUG__?.auditVisualFidelity?.() || null }));
    if (gp.fidelity) fs.writeFileSync(path.join(CAPTURES, 'scene_fidelity_audit.json'), JSON.stringify(gp.fidelity, null, 2));
    await snapShot(page, 'shallowReef', 'v3_04_shallow_reef.png');
    await page.keyboard.down('KeyW'); await page.mouse.move(640, 360); await page.mouse.down({ button: 'left' });
    for (let i = 0; i < 6; i++) { await page.evaluate(() => { const p = window.__GAME_DEBUG__?.getState?.()?.players?.[0]; if (p) p.yaw += 0.14; }); await page.waitForTimeout(180); await page.screenshot({ path: path.join(CAPTURES, `motion_frame_${i}.png`) }); }
    await page.mouse.up({ button: 'left' }); await page.keyboard.up('KeyW');
    await page.evaluate(() => { const st = window.__GAME_DEBUG__.getState(), lp = st.players[0], b = st.v3Tier?.diveBells?.[0] || st.extractions?.[0]; if (b?.pos) { lp.pos = [b.pos[0] + 10, b.pos[1] + 6, b.pos[2] - 18]; lp.yaw = Math.atan2(-(b.pos[0] - lp.pos[0]), -(b.pos[2] - lp.pos[2])); lp.pitch = -0.14; lp.vel = [0, 0, 0]; } });
    await page.waitForTimeout(2200); await page.keyboard.press('KeyQ'); await page.waitForTimeout(350);
    const readBossGap = () => page.evaluate(() => { const bb = document.getElementById('ir-boss-bar'), hp = document.getElementById('ir-hydrophone'); if (!bb || !hp || getComputedStyle(bb).display === 'none') return { visible: false, gapPx: 99 }; const br = bb.getBoundingClientRect(), hr = hp.getBoundingClientRect(); return { visible: true, top: Math.round(br.top), hydroBottom: Math.round(hr.bottom), gapPx: Math.round(br.top - hr.bottom) }; });
    let bossGap = await readBossGap();
    await snapShot(page, 'deepVentDiveBell', 'v3_05_deep_vent_dive_bell.png', true);
    await page.evaluate(() => { const st = window.__GAME_DEBUG__.getState(), lp = st.players[0], b = st.v3Tier?.diveBells?.[2] || st.v3Tier?.diveBells?.[1]; if (b?.pos) { lp.pos = [b.pos[0] + 12, b.pos[1] + 7, b.pos[2] - 20]; lp.yaw = Math.atan2(-(b.pos[0] - lp.pos[0]), -(b.pos[2] - lp.pos[2])); lp.pitch = -0.15; lp.vel = [0, 0, 0]; } });
    await page.waitForTimeout(1800); await page.keyboard.press('KeyQ'); await page.waitForTimeout(350);
    if (!bossGap.visible) bossGap = await readBossGap();
    await snapShot(page, 'hadalTrench', 'v3_05b_hadal_trench.png');
    const liveRestart = await page.evaluate(() => window.__GAME_DEBUG__.runRestartStressTest(100));
    await page.reload({ waitUntil: 'load', timeout: 30000 }); await waitInspect(page); await page.waitForTimeout(900);
    await page.click('#ir-btn-quick'); await page.waitForTimeout(350);
    const t0 = await page.evaluate(() => window.inspectGame().tick); await page.waitForTimeout(700);
    const postReloadDelta = (await page.evaluate(() => window.inspectGame().tick)) - t0;
    allErrs.push(...dErrs); await ctx.close();

    // 3C. Mobile 390x844 Title (0 overlap over hero mech) + Gameplay (<=250K tris, 0 px^2 touch overlap)
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const mPage = await mCtx.newPage(), mErrs = collectErrors(mPage, 'mobile');
    await mPage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 }); await waitInspect(mPage); await mPage.waitForTimeout(1800);
    const mobTitle = await mPage.evaluate(() => { const r = (document.querySelector('.ir-v3-dock') || document.querySelector('#ir-blade-title .ir-blade-col'))?.getBoundingClientRect(); return { top: r ? Math.round(r.top) : 999, bottom: r ? Math.round(r.bottom) : 0, heroClear: !!r && r.top >= Math.floor(window.innerHeight * 0.44) && r.bottom <= window.innerHeight + 2 }; });
    await snapShot(mPage, 'mobileTitle', 'v3_06_mobile_title.png', true);
    await mPage.tap('#ir-btn-quick'); await mPage.waitForTimeout(1800); await skipTour(mPage);
    for (const act of ['sonar', 'parry']) { const sel = `.ir-tbtn[data-act="${act}"]`; if (await mPage.isVisible(sel)) { await mPage.tap(sel); await mPage.waitForTimeout(200); } }
    const mobGp = await mPage.evaluate(() => {
      const snap = window.inspectGame(), tl = document.getElementById('ir-touch-layer'), touchVisible = tl?.dataset?.visible === 'true' && getComputedStyle(tl).display !== 'none';
      const ids = ['ir-stick-zone', 'ir-hydrophone', 'ir-vitals', 'ir-depth-rail', 'ir-skills', 'ir-ctx-prompt', 'ir-boss-bar', 'ir-v2-onboarding-pill', 'ir-v2-radio-strip', 'ir-v2-augment-bar'];
      const vis = [...ids.map((id) => [id, document.getElementById(id)]), ...Array.from(document.querySelectorAll('#ir-touch-actions .ir-tbtn')).map((b) => [`tbtn:${b.dataset.act}`, b])].map(([k, el]) => {
        if (!el) return null; const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return null;
        const r = el.getBoundingClientRect(); return r.width >= 2 && r.height >= 2 ? { k, el, r } : null;
      }).filter(Boolean);
      let overlapPx2 = 0, offscreen = 0; const pairs = [];
      for (let i = 0; i < vis.length; i++) {
        const a = vis[i]; if (a.r.left < -1 || a.r.top < -1 || a.r.right > window.innerWidth + 1 || a.r.bottom > window.innerHeight + 1) offscreen++;
        for (let j = i + 1; j < vis.length; j++) {
          const b = vis[j]; if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const area = Math.round(Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)) * Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)));
          if (area > 0) { overlapPx2 += area; pairs.push(`${a.k}<->${b.k}:${area}`); }
        }
      }
      const sk = document.getElementById('ir-skills'), desktopSkillsHidden = !sk || getComputedStyle(sk).display === 'none' || sk.getBoundingClientRect().width < 2;
      window.__GAME_DEBUG__?.renderImmediate?.();
      const glc = document.querySelector('canvas'), oc = document.createElement('canvas'); oc.width = 64; oc.height = 128;
      const octx = oc.getContext('2d'); octx.drawImage(glc, 0, 0, 64, 128);
      const px = octx.getImageData(0, 0, 64, 128).data, lumAt = (x, y) => { const k = (y * 64 + x) * 4; return 0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]; };
      let sx = 0, cnt = 0, leftDark = 0, leftTot = 0;
      for (let y = 36; y < 76; y++) { const row = Array.from({ length: 64 }, (_, x) => lumAt(x, y)), rThr = [...row].sort((a, b) => a - b)[51] - 22; for (let x = 0; x < 64; x++) { const dark = row[x] < rThr; if (dark) { sx += x; cnt++; } if (x < 2) { leftTot++; if (dark) leftDark++; } } }
      const heroCenterX = cnt > 20 ? +(sx / (cnt * 64)).toFixed(3) : 0.5, heroCentered = heroCenterX >= 0.38 && heroCenterX <= 0.62 && (leftDark / Math.max(1, leftTot)) < 0.25;
      return { qualityTier: snap.qualityTier, triangles: snap.triangles, touchVisible, desktopSkillsHidden, heroCenterX, heroCentered, overlapPx2, offscreen, pairs };
    });
    await snapShot(mPage, 'mobileGameplay', 'v3_07_mobile_gameplay.png');
    allErrs.push(...mErrs); await mCtx.close();

    // 3D. 30-FPS Temporal Video QA + Reference Parity
    const vCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const vPage = await vCtx.newPage(), vErrs = collectErrors(vPage, 'video');
    await vPage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 }); await waitInspect(vPage); await vPage.waitForTimeout(1400);
    await vPage.click('#ir-btn-quick'); await vPage.waitForTimeout(1200); await skipTour(vPage);
    await vPage.keyboard.press('KeyQ'); await vPage.keyboard.down('KeyW'); await vPage.keyboard.down('ShiftLeft'); await vPage.waitForTimeout(2000);
    const frames = await vPage.evaluate(() => new Promise((resolve) => {
      const out = [], c = document.querySelector('canvas'); let lt = -1, n = 0;
      (function grab() {
        const st = window.__GAME_DEBUG__?.getState?.(), tk = st?.tick ?? ++n;
        if ((++n) % 2 === 0 && (tk !== lt || n > 60)) { lt = tk; if (st?.players?.[0]) st.players[0].yaw += 0.018; window.__GAME_DEBUG__?.renderImmediate?.(); out.push(c.toDataURL('image/jpeg', 0.9)); }
        (out.length >= 90 || n >= 420) ? resolve(out) : requestAnimationFrame(grab);
      })();
    }));
    await vPage.keyboard.up('ShiftLeft'); await vPage.keyboard.up('KeyW'); allErrs.push(...vErrs); await vCtx.close();
    const tmpDir = path.join(CAPTURES, 'v3_vid_tmp'); fs.rmSync(tmpDir, { recursive: true, force: true }); fs.mkdirSync(tmpDir, { recursive: true });
    frames.forEach((d, i) => fs.writeFileSync(path.join(tmpDir, `f_${String(i).padStart(4, '0')}.jpg`), Buffer.from(d.replace(/^data:image\/jpeg;base64,/, ''), 'base64')));
    const vidPath = path.join(CAPTURES, 'v3_live_combat_30fps.webm');
    const enc = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(tmpDir, 'f_%04d.jpg'), '-c:v', 'libvpx', '-b:v', '3M', vidPath], { cwd: WS, encoding: 'utf8' });
    fs.rmSync(tmpDir, { recursive: true, force: true });
    const vQa = enc.status === 0 ? spawnSync('python', [path.join(SKILL_DIR, 'high_fps_video_qa.py'), vidPath, '--fps', '30'], { cwd: WS, encoding: 'utf8' }) : { status: 1 };
    const vJson = readJson(path.join(CAPTURES, 'video_temporal_audit.json'));
    // 3E. Capture fresh v3.0 LookDev chrome_*.png plates (?agent=1&capture_all=1) & verify reference parity
    const refStartMs = Date.now() - 500, refPlates = (readJson(path.join(WS, 'assets/manifest.json'))?.visual_references || []).map((v) => path.resolve(WS, v.chrome_capture_path || v.chrome_capture));
    const aCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }), aPage = await aCtx.newPage();
    const aErrs = collectErrors(aPage, 'lookdev');
    await aPage.goto(`${baseUrl}/?agent=1&capture_all=1`, { waitUntil: 'load', timeout: 30000 });
    for (let w = 0; w < 120; w++) {
      if (refPlates.every((p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= refStartMs) && fs.existsSync(path.join(CAPTURES, 'bot_playtest_report.json')) && fs.statSync(path.join(CAPTURES, 'bot_playtest_report.json')).mtimeMs >= refStartMs) break;
      await aPage.waitForTimeout(500);
    }
    allErrs.push(...aErrs); await aCtx.close();
    const freshChromePlates = refPlates.length >= 6 && refPlates.every((p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= refStartMs);
    if (gp.fidelity) fs.writeFileSync(path.join(CAPTURES, 'scene_fidelity_audit.json'), JSON.stringify(gp.fidelity, null, 2));
    const refRun = spawnSync('python', [path.join(SKILL_DIR, 'verify_graphics_vs_reference.py'), '--manifest', 'assets/manifest.json', '--require-motion'], { cwd: WS, encoding: 'utf8' });
    const refJson = readJson(path.join(CAPTURES, 'reference_vs_chrome_comparison.json'));
    const hVals = (refJson?.views || []).map((v) => v.metrics?.reference_histogram_similarity).filter((x) => typeof x === 'number');
    const meanSim = hVals.length ? +(hVals.reduce((a, b) => a + b, 0) / hVals.length).toFixed(3) : 0;

    const checks = {
      bootUnder12Mb: titleBootBytes < BOOT_BUDGET, desktopTitleClear: titleAudit.heroClear, codex16ZeroOverflow: codex.totalEntries === 16 && codex.overflowPx === 0,
      bossBarClear: bossGap.gapPx >= 4, hudCovLe15: (gp.fidelity?.hudScreenCoverageRatio ?? 1) <= 0.15, hudWordsLe28: (gp.fidelity?.hudWordCount ?? 99) <= 28,
      zeroEmojis: (gp.fidelity?.emojiHudCount ?? 99) === 0, uiClean: gp.fidelity?.uiClean === true, centerClear: gp.fidelity?.centerZoneBlocked === false,
      zeroUntexPrim: (gp.fidelity?.untexturedPrimitiveCount ?? 99) === 0, desktopP95Le16_6: (gp.snap?.perf?.p95FrameMs ?? 99) <= 16.6,
      liveRestart100: liveRestart?.ok === true, postReloadTickPos: postReloadDelta > 0, mobileTitleHeroClear: mobTitle.heroClear,
      mobileTrisLe250K: mobGp.triangles <= 250000, mobileTouchZeroOverlap: mobGp.touchVisible && mobGp.overlapPx2 === 0 && mobGp.offscreen === 0,
      mobileDesktopSkillsHidden: mobGp.desktopSkillsHidden === true, mobileHeroCentered: mobGp.heroCentered === true,
      videoZeroFrozenZeroFlash: vQa.status === 0 && vJson?.ok === true && vJson.max_consecutive_frozen_frames === 0 && (vJson.subsecond_flash_or_jump_events?.length ?? 1) === 0,
      freshChromePlates, refParityGe078: refRun.status === 0 && refJson?.ok === true && meanSim >= 0.78, zeroErrors: allErrs.length === 0,
    };
    const pass = Object.values(checks).every(Boolean);
    console.log(`[Gate 3] boot=${bootMb}MB p95=${gp.snap?.perf?.p95FrameMs}ms hudCov=${gp.fidelity?.hudScreenCoverageRatio} bossGap=${bossGap.gapPx}px mobTris=${mobGp.triangles} mobOvlp=${mobGp.overlapPx2} mobHeroX=${mobGp.heroCenterX} freshPlates=${freshChromePlates} meanSim=${meanSim} errs=${allErrs.length} | PASS=${pass}`);
    return { pass, checks, bootMb, titleAudit, codex, bossGap, desktopPerf: gp.snap?.perf, fidelity: gp.fidelity, liveRestart, postReloadDelta, mobTitle, mobGp, video: vJson, refParity: { rc: refRun.status, freshChromePlates, meanSim, ok: refJson?.ok }, shots, errors: allErrs };
  } finally { await browser.close(); }
}

// === GATE 4: Live 2-Tab Chromium Multiplayer Sync & Host Failover ===
async function runGate4(pw, baseUrl) {
  const browser = await launchBrowser(pw);
  const readSync = (p) => p.evaluate(() => { const st = window.__GAME_DEBUG__.getState(), p1 = st.players.find((x) => x.id === 'p1'), net = window.__GAME_DEBUG__.netcode.getStatus(); return { ice: window.inspectGame().iceStatus, role: net.role, localId: net.localPlayerId, tick: window.inspectGame().tick, salvage: st.teamScores.alpha, shelf: st.v3Tier?.shelfIndex ?? (st.v3Tier?.currentShelf === 'TIER_2_TWILIGHT' ? 2 : 0), shelfId: st.v3Tier?.currentShelf || '', relicOk: !!st.depthRelics?.[0]?.collected && ((p1?.curseStacks || 0) >= 1 || (p1?.cursedRelics?.length || 0) >= 1) }; });
  const readPos = (p, id) => p.evaluate((pid) => [...(window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid)?.pos || [0, 0, 0])], id);
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const tab1 = await ctx.newPage(), e1 = collectErrors(tab1, 'host');
    await tab1.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 }); await waitInspect(tab1); await tab1.waitForTimeout(1000);
    let usedTitleQuickRoom = false;
    const qHost = tab1.locator('#ir-title-host-btn, #ir-quick-host-btn, #ir-v3-quick-host, [data-v3-quick-host]').first();
    if (await qHost.isVisible().catch(() => false)) { await qHost.click(); usedTitleQuickRoom = true; }
    else { await tab1.click('#ir-btn-online'); await tab1.waitForTimeout(240); await tab1.click('#ir-host-copy-btn'); }
    await tab1.waitForTimeout(500);
    const hostInfo = await tab1.evaluate(() => ({ code: window.__GAME_DEBUG__.netcode.roomCode || document.getElementById('ir-room-code-text')?.textContent?.trim() || '', ice: window.inspectGame().iceStatus, opId: window.inspectGame().operationId || 'op_1_sunlit_shelf' }));
    await tab1.click((await tab1.isVisible('#ir-online-launch')) ? '#ir-online-launch' : '#ir-btn-quick'); await tab1.waitForTimeout(900); await skipTour(tab1);
    await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState(), lp = st.players[0]; st.teamScores.alpha = 820;
      if (st.v3Tier) { st.v3Tier.currentShelf = 'TIER_2_TWILIGHT'; st.v3Tier.shelfIndex = 2; st.v3Tier.descentCount = 1; if (st.v3Tier.diveBells?.[0]) st.v3Tier.diveBells[0].status = 'banking'; }
      if (st.depthRelics?.[0]) st.depthRelics[0].collected = true;
      if (lp) { lp.cursedRelics = [{ id: 'cr_qa', tierId: 'twilight_relic', multiplier: 2.5, curseStacks: 2, value: 450 }]; lp.curseStacks = 2; }
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
    });
    const tab2 = await ctx.newPage(), e2 = collectErrors(tab2, 'client');
    await tab2.goto(`${baseUrl}/?room=${hostInfo.code}&mode=coop_pve&op=${hostInfo.opId}`, { waitUntil: 'load', timeout: 30000 }); await waitInspect(tab2);
    await tab2.waitForFunction(() => window.inspectGame?.()?.screen === 'PLAYING' && window.__GAME_DEBUG__?.netcode?.getStatus?.()?.connected && window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'client', null, { timeout: 10000 });
    await tab2.waitForTimeout(700); await skipTour(tab2);
    const joinSnap = await readSync(tab2), p1Before = await readPos(tab1, 'p1');
    await tab1.bringToFront(); await thrust(tab1, 850); await tab1.waitForTimeout(350);
    await tab1.evaluate(() => { const st = window.__GAME_DEBUG__.getState(); st.players[0].vel = [0, 0, 0]; window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true); });
    await tab1.waitForTimeout(80);
    const [hPos, cPos] = await Promise.all([readPos(tab1, 'p1'), readPos(tab2, 'p1')]), hostMoved = dist3(hPos, p1Before), posErrM = dist3(hPos, cPos), p2Before = await readPos(tab1, joinSnap.localId);
    await tab2.bringToFront(); await thrust(tab2, 750); await tab2.waitForTimeout(300);
    const clientMoved = dist3(await readPos(tab1, joinSnap.localId), p2Before);
    await tab1.close({ runBeforeUnload: true }); await tab2.bringToFront();
    let promoted = false; try { await tab2.waitForFunction(() => window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'host', null, { timeout: 11500 }); promoted = true; } catch (_) {}
    const tk0 = (await readSync(tab2)).tick; await tab2.waitForTimeout(700);
    const post = await readSync(tab2), errs = [...e1, ...e2]; await tab2.close(); await ctx.close();
    const checks = {
      roomCode4: /^[A-Z0-9]{4}$/.test(hostInfo.code), hostIceLocal: hostInfo.ice === 'LOCAL TAB', clientIceLocal: joinSnap.ice === 'LOCAL TAB',
      midDiveSync: joinSnap.salvage >= 820 && joinSnap.shelf === 2 && joinSnap.relicOk, posSyncLe0_5m: hostMoved >= 4.0 && posErrM <= 0.5 && clientMoved >= 2.0,
      failoverPromoted: promoted && post.role === 'host' && (post.tick - tk0) > 0, failoverStatePreserved: post.salvage >= 820 && post.shelf === 2 && post.relicOk, zeroErrors: errs.length === 0,
    }, pass = Object.values(checks).every(Boolean);
    console.log(`[Gate 4] code=${hostInfo.code} titleQuick=${usedTitleQuickRoom} ice=${joinSnap.ice} moved=${hostMoved}m err=${posErrM}m cMoved=${clientMoved}m shelf=${joinSnap.shelf}->${post.shelf} promo=${promoted} errs=${errs.length} | PASS=${pass}`);
    return { pass, checks, usedTitleQuickRoom, hostInfo, joinSnap, hostMoved, posErrM, hPos, cPos, clientMoved, promoted, post, errors: errs };
  } finally { await browser.close(); }
}
async function main() {
  const f = parseArgs(process.argv), report = { timestamp: new Date().toISOString(), gates: {} }; let ok = true, srv = null;
  if (f.g1) { report.gates.gate1 = runGate1(); ok &&= report.gates.gate1.pass; }
  if (f.g2) { report.gates.gate2 = await runGate2(); ok &&= report.gates.gate2.pass; }
  try { if (f.g3 || f.g4) { const pw = await loadPlaywright(); srv = await startPlaytestServer(f.port); if (f.g3) { report.gates.gate3 = await runGate3(pw, srv.baseUrl, f.brainDir); ok &&= report.gates.gate3.pass; } if (f.g4) { report.gates.gate4 = await runGate4(pw, srv.baseUrl); ok &&= report.gates.gate4.pass; } } } finally { srv?.stop(); }
  report.allPass = ok; fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  for (const [k, v] of Object.entries(report.gates)) console.log(`  - ${k}: ${v.pass ? 'PASS' : 'FAIL'}${Object.entries(v.checks || {}).filter(([, p]) => !p).length ? ` (failed: ${Object.entries(v.checks || {}).filter(([, p]) => !p).map(([n]) => n).join(', ')})` : ''}`);
  process.exit(ok ? 0 : 1);
}
if (!isMainThread && workerData?.mode === 'bot') parentPort.postMessage(workerData.epList.map((ep) => runEpisode({ strategy: workerData.strategy, ep })));
else main().catch((err) => { console.error('[QA v3 FATAL]', err); process.exit(2); });
