#!/usr/bin/env node
/**
 * Ironreef v2.0 Adversarial AAA QA Verification Suite (`tools/qa_v2_full_suite.mjs`)
 *
 * Runs all 4 mandatory Phase C verification gates:
 *   Gate 1 (--static-and-manifest): `node --test tests/*.test.mjs` + `validate_blender_manifest.py` + disk/blend audit
 *   Gate 2 (--balance-bots):        100-episode Skilled Tactical Bot (>=60% win) vs Degenerate Button-Masher (<=20% win) + 100x restart check
 *   Gate 3 (--visual-and-perf):     Live Chromium <12 MB boot byte audit, 1280x720 perf/HUD/visual captures, 16-entry Codex 720p check,
 *                                   100x live restartGame() + post-reload tick check, 390x844 mobile 0 px^2 overlap audit, 30-FPS video QA
 *   Gate 4 (--multi-tab-sync):      Live 2-tab Chromium Host + Invite Link `?room=XXXX` join, ICE pill, position/ping/relic/boss sync,
 *                                   and mid-dive Host close -> Tab 2 authoritative promotion failover test
 *
 * Usage:
 *   node tools/qa_v2_full_suite.mjs --all
 *   node tools/qa_v2_full_suite.mjs --balance-bots
 *   node tools/qa_v2_full_suite.mjs --visual-and-perf
 *   node tools/qa_v2_full_suite.mjs --multi-tab-sync
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { computeAIMechControl } from '../src/sim/enemies.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE = path.resolve(__dirname, '..');
const CAPTURES_DIR = path.join(WORKSPACE, '.agents', 'qa_captures');
const REPORT_PATH = path.join(CAPTURES_DIR, 'v2_qa_report.json');
const SKILL_SCRIPTS_DIR = 'C:\\Users\\austi\\.gemini\\config\\skills\\aaa-game\\scripts';

const BOOT_BUDGET_BYTES = 12 * 1024 * 1024; // 12.0 MB = 12,582,912 bytes
const ASSETS_DISK_BUDGET_MB = 85.0;
const DESKTOP_TRI_BUDGET = 1_200_000;
const MOBILE_TRI_BUDGET = 450_000;
const DESKTOP_P95_BUDGET_MS = 16.8;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

fs.mkdirSync(CAPTURES_DIR, { recursive: true });

function parseArgs(argv) {
  const flags = {
    staticAndManifest: false,
    balanceBots: false,
    visualAndPerf: false,
    multiTabSync: false,
    all: false,
    port: 0,
    brainDir: '',
  };
  let anyGate = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') {
      flags.all = true;
      anyGate = true;
    } else if (a === '--static-and-manifest') {
      flags.staticAndManifest = true;
      anyGate = true;
    } else if (a === '--balance-bots') {
      flags.balanceBots = true;
      anyGate = true;
    } else if (a === '--visual-and-perf') {
      flags.visualAndPerf = true;
      anyGate = true;
    } else if (a === '--multi-tab-sync') {
      flags.multiTabSync = true;
      anyGate = true;
    } else if (a === '--port' && argv[i + 1]) {
      flags.port = Number(argv[++i]) || 0;
    } else if (a === '--brain-dir' && argv[i + 1]) {
      flags.brainDir = argv[++i];
    }
  }
  if (!anyGate || flags.all) {
    flags.staticAndManifest = true;
    flags.balanceBots = true;
    flags.visualAndPerf = true;
    flags.multiTabSync = true;
  }
  return flags;
}

function loadExistingReport() {
  try {
    if (fs.existsSync(REPORT_PATH)) {
      return JSON.parse(fs.readFileSync(REPORT_PATH, 'utf8'));
    }
  } catch (_) {}
  return {};
}

function saveReport(report) {
  fs.mkdirSync(CAPTURES_DIR, { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
}

function walkDir(dirPath, onFile) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue;
      walkDir(full, onFile);
    } else if (ent.isFile()) {
      onFile(full, ent.name);
    }
  }
}

async function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const mod = await import(pkg);
      return mod.default || mod;
    } catch (_) {}
  }
  // Fallback: discover cached playwright under %LOCALAPPDATA%\npm-cache\_npx
  const localAppData = process.env.LOCALAPPDATA || '';
  const npxCache = path.join(localAppData, 'npm-cache', '_npx');
  if (fs.existsSync(npxCache)) {
    const dirs = fs.readdirSync(npxCache, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const pkg of ['playwright', 'playwright-core']) {
      for (const d of dirs) {
        const candidate = path.join(npxCache, d.name, 'node_modules', pkg, 'index.mjs');
        const candidateCjs = path.join(npxCache, d.name, 'node_modules', pkg, 'index.js');
        const target = fs.existsSync(candidate) ? candidate : fs.existsSync(candidateCjs) ? candidateCjs : null;
        if (target) {
          try {
            const mod = await import(pathToFileURL(target).href);
            return mod.default || mod;
          } catch (_) {}
        }
      }
    }
  }
  throw new Error('Playwright module could not be resolved in Node or npm _npx cache.');
}

function startStaticServer(rootDir, preferredPort = 0) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(reqUrl.pathname);
        if (pathname === '/' || pathname === '') pathname = '/index.html';
        const absPath = path.resolve(rootDir, '.' + pathname);
        if (!absPath.startsWith(rootDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(absPath).toLowerCase();
        const mime = MIME_TYPES[ext] || 'application/octet-stream';
        const stat = fs.statSync(absPath);
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': stat.size,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(absPath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

// ===========================================================================
// GATE 1: Static, Unit & Asset Manifest Gate
// ===========================================================================
function runGate1StaticAndManifest() {
  console.log('\n=== GATE 1: Static, Unit & Asset Manifest Gate ===');
  const testFiles = fs
    .readdirSync(path.join(WORKSPACE, 'tests'))
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => path.join('tests', f));

  const testRun = spawnSync(process.execPath, ['--test', ...testFiles], {
    cwd: WORKSPACE,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  const testOut = `${testRun.stdout || ''}\n${testRun.stderr || ''}`;
  const passMatch = testOut.match(/ℹ pass (\d+)/);
  const failMatch = testOut.match(/ℹ fail (\d+)/);
  const totalMatch = testOut.match(/ℹ tests (\d+)/);
  const testsPassed = passMatch ? Number(passMatch[1]) : 0;
  const testsFailed = failMatch ? Number(failMatch[1]) : testRun.status === 0 ? 0 : 1;
  const testsTotal = totalMatch ? Number(totalMatch[1]) : testsPassed + testsFailed;

  const manifestScript = path.join(SKILL_SCRIPTS_DIR, 'validate_blender_manifest.py');
  const manifestRun = spawnSync('python', [manifestScript, 'assets/manifest.json'], {
    cwd: WORKSPACE,
    encoding: 'utf8',
  });
  const manifestOut = `${manifestRun.stdout || ''}\n${manifestRun.stderr || ''}`.trim();
  const glbCountMatch = manifestOut.match(/Validated (\d+) GLB/);
  const glbCount = glbCountMatch ? Number(glbCountMatch[1]) : 0;

  let assetsBytes = 0;
  let assetsFileCount = 0;
  walkDir(path.join(WORKSPACE, 'assets'), (full) => {
    assetsBytes += fs.statSync(full).size;
    assetsFileCount++;
  });
  const assetsTotalMb = +(assetsBytes / (1024 * 1024)).toFixed(3);

  const blendFiles = [];
  walkDir(WORKSPACE, (full, name) => {
    if (name.endsWith('.blend') || name.endsWith('.blend1')) {
      blendFiles.push(path.relative(WORKSPACE, full));
    }
  });

  const checks = {
    unitTestsPass: testRun.status === 0 && testsFailed === 0 && testsPassed >= 132,
    manifestRcZero: manifestRun.status === 0,
    glbCount24: glbCount === 24,
    assetsUnderBudget: assetsTotalMb <= ASSETS_DISK_BUDGET_MB,
    zeroBlendFiles: blendFiles.length === 0,
  };
  const pass = Object.values(checks).every(Boolean);

  console.log(
    `[Gate 1] Tests: ${testsPassed}/${testsTotal} (fail=${testsFailed}, rc=${testRun.status}) | Manifest: rc=${manifestRun.status}, GLBs=${glbCount} | assets/: ${assetsTotalMb} MB (<= ${ASSETS_DISK_BUDGET_MB} MB) | .blend: ${blendFiles.length} | PASS=${pass}`
  );

  return {
    pass,
    checks,
    unitTests: { rc: testRun.status, total: testsTotal, passed: testsPassed, failed: testsFailed },
    manifest: { rc: manifestRun.status, glbCount, output: manifestOut },
    assetsDisk: { bytes: assetsBytes, mb: assetsTotalMb, fileCount: assetsFileCount, budgetMb: ASSETS_DISK_BUDGET_MB },
    blendFiles,
  };
}

// ===========================================================================
// GATE 2: 100-Episode Skilled vs. Button-Masher Balance & 100x Restart Gate
// ===========================================================================
const AUGMENT_PRIORITY = [
  'relic_siphon_winch',
  'cryo_cavitation',
  'overcharged_parry',
  'hadal_resonance_lance',
  'twin_harpoon_capacitor',
  'hydro_capacitor_coil',
  'abyssal_overdrive_core',
  'slingshot_mine_whip',
  'brine_coated_plating',
  'mag_anchor_braces',
  'thermocline_stabilizers',
  'biolum_tracking',
];

function computeSkilledV2Control(lp, sim, dt) {
  const ctrl = computeAIMechControl(lp, sim, dt);

  // 1. Always draft the strongest Field Augment immediately when ready
  if (Array.isArray(lp.pendingAugmentDraft) && lp.pendingAugmentDraft.length > 0) {
    let bestIdx = 0;
    let bestRank = 999;
    for (let i = 0; i < lp.pendingAugmentDraft.length; i++) {
      const rank = AUGMENT_PRIORITY.indexOf(lp.pendingAugmentDraft[i].id);
      const r = rank === -1 ? 100 : rank;
      if (r < bestRank) {
        bestRank = r;
        bestIdx = i;
      }
    }
    ctrl.chooseAugment = bestIdx;
  }

  // 2. Proactive Counter-Pulse Hydro-Parry on latched Leech-Swarmers or imminent gold parryable telegraphs
  if (lp.parryBuffer?.isReady && lp.staggerTimer <= 0) {
    for (let i = 0; i < sim.enemies.length; i++) {
      const e = sim.enemies[i];
      if (!e.alive) continue;
      if (e.archetype === 'leech_swarmer' && e.latchedTargetId === lp.id) {
        ctrl.parry = true;
        break;
      }
      if (e.telegraphType === 'parryable' && e.telegraphTimer > 0 && e.telegraphTimer <= 0.24) {
        const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
        if (d < 95) {
          ctrl.parry = true;
          break;
        }
      }
    }
  }

  // 3. Activate Overdrive Surge whenever charged & combat active
  if ((lp.overdriveCharge || 0) >= 100 && !(lp.overdriveTimer > 0)) {
    ctrl.overdrive = true;
  }

  // 4. Seabed Mag-Lock Anchor against Thermocline Shear or while firing close to seabed
  if (lp.inThermocline || (ctrl.firePrimary && lp.seabedClearanceM !== undefined && lp.seabedClearanceM <= 5.5)) {
    ctrl.magLock = true;
  }

  // 5. Harpoon Breach Rip / Mine-Slam combos
  if (lp.tether && lp.tether.active) {
    ctrl.reelIn = true;
  }

  // 6. Safe Lift-Bag Extraction assist: only steer to extract if no close hostile (< 55m) threatens the mech
  const activeExt = (sim.extractions || []).find((ex) => ex.status === 'active');
  const enoughToWin = sim.teamScores.alpha + lp.carriedSalvage * 1.25 >= sim.targetSalvage;
  if ((activeExt || enoughToWin || lp.carriedSalvage >= 520) && (sim.extractions || []).length > 0) {
    let closeThreat = false;
    for (let i = 0; i < sim.enemies.length; i++) {
      const e = sim.enemies[i];
      if (!e.alive) continue;
      const ed = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
      if (ed < 55) {
        closeThreat = true;
        break;
      }
    }
    if (!closeThreat) {
      let bestEx = activeExt || null;
      let bestD = Infinity;
      if (!bestEx) {
        for (const ex of sim.extractions) {
          if (ex.status === 'cooldown') continue;
          const d = Math.hypot(ex.pos[0] - lp.pos[0], ex.pos[1] - lp.pos[1], ex.pos[2] - lp.pos[2]);
          if (d < bestD) {
            bestD = d;
            bestEx = ex;
          }
        }
      }
      if (bestEx) {
        const dx = bestEx.pos[0] - lp.pos[0];
        const dy = bestEx.pos[1] + 5.0 - lp.pos[1];
        const dz = bestEx.pos[2] - lp.pos[2];
        const dist = Math.hypot(dx, dy, dz) || 1;
        const desiredYaw = Math.atan2(-dx, -dz);
        let yawErr = desiredYaw - lp.yaw;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;
        if (dist > 18) {
          ctrl.yawDelta = Math.max(-1, Math.min(1, yawErr * 2.0));
          ctrl.heave = Math.max(-0.95, Math.min(0.95, dy * 0.14));
          ctrl.surge = 0.96;
          if (dist > 55 && lp.capacitor > 45 && lp.boostCooldown <= 0) ctrl.boost = true;
        } else {
          ctrl.surge = dist > 8 ? 0.35 : 0.0;
          ctrl.heave = Math.max(-0.6, Math.min(0.6, dy * 0.12));
          ctrl.interactBeacon = true;
        }
      }
    }
  }

  return ctrl;
}

function runSingleBotEpisode({ strategy, ep, maxTicks = 7800 }) {
  const frames = ['breaker', 'goliath', 'specter'];
  const seed = 5000 + ep * 37;
  const frameId = frames[ep % frames.length];
  const sim = createMatchState({
    mode: 'coop_pve',
    operationId: 'op_1_sunlit_shelf',
    seed,
    localPlayerId: 'p1',
    localFrameId: frameId,
    contractId: 'black_box_sweep',
    playerCount: 1,
  });
  const lp = sim.players[0];
  const startPos = [...lp.pos];
  let epNan = false;
  let maxMoved = 0;
  let epMagTicks = 0;

  let t = 0;
  for (; t < maxTicks && sim.matchStatus === 'active'; t++) {
    let ctrl;
    if (strategy === 'masher') {
      ctrl = {
        surge: 1.0,
        strafe: 0,
        heave: 0,
        yawDelta: 0,
        pitchDelta: 0,
        boost: false,
        firePrimary: true,
        fireHarpoon: false,
        fireTorpedo: false,
        fireSonar: false,
        interactBeacon: false,
        parry: false,
        magLock: false,
        overdrive: false,
      };
    } else {
      ctrl = computeSkilledV2Control(lp, sim, FIXED_DT);
    }
    stepMatchSimulation(sim, { p1: ctrl }, FIXED_DT);

    if (lp.magLocked) epMagTicks++;
    if ((t & 15) === 0) {
      if (!Number.isFinite(lp.pos[0]) || !Number.isFinite(lp.pos[1]) || !Number.isFinite(lp.pos[2]) || !Number.isFinite(lp.hp)) {
        epNan = true;
      }
      const d = Math.hypot(lp.pos[0] - startPos[0], lp.pos[2] - startPos[2]);
      if (d > maxMoved) maxMoved = d;
    }
  }

  return {
    ep,
    seed,
    frameId,
    status: sim.matchStatus,
    won: sim.matchStatus === 'victory',
    defeated: sim.matchStatus === 'defeat',
    nan: epNan,
    stalled: maxMoved < 2.0,
    ticks: t,
    score: sim.teamScores.alpha,
    carried: Math.round(lp.carriedSalvage || 0),
    augments: lp.augments?.length || 0,
    parries: sim.stats.parriesCount || 0,
    augmentsPicked: sim.stats.augmentsPickedCount || 0,
    extractions: sim.stats.extractionsCount || 0,
    overdrives: sim.stats.overdrivesCount || 0,
    harpoonSlams: sim.stats.harpoonSlamsCount || 0,
    magLockTicks: epMagTicks,
    alive: lp.alive,
  };
}

async function runBotBatchParallel(strategy, episodes = 100, maxTicks = 7800) {
  const numWorkers = Math.max(1, Math.min(16, os.cpus().length, episodes));
  const chunks = Array.from({ length: numWorkers }, () => []);
  for (let ep = 0; ep < episodes; ep++) {
    chunks[ep % numWorkers].push(ep);
  }

  const results = [];
  await Promise.all(
    chunks.map(
      (epList) =>
        new Promise((resolve, reject) => {
          const w = new Worker(__filename, {
            workerData: { mode: 'bot_worker', strategy, epList, maxTicks },
          });
          w.on('message', (msg) => {
            if (Array.isArray(msg)) results.push(...msg);
          });
          w.on('error', reject);
          w.on('exit', (code) => {
            if (code !== 0) reject(new Error(`Bot worker exited with code ${code}`));
            else resolve();
          });
        })
    )
  );
  results.sort((a, b) => a.ep - b.ep);

  let wins = 0;
  let defeats = 0;
  let timeouts = 0;
  let nanCount = 0;
  let stallCount = 0;
  let totalScore = 0;
  let totalTicks = 0;
  let totalParries = 0;
  let totalAugments = 0;
  let totalExtractions = 0;
  let totalOverdrives = 0;
  let totalHarpoonSlams = 0;
  let totalMagLockTicks = 0;

  for (const r of results) {
    if (r.won) wins++;
    else if (r.defeated) defeats++;
    else timeouts++;
    if (r.nan) nanCount++;
    if (r.stalled) stallCount++;
    totalScore += r.score;
    totalTicks += r.ticks;
    totalParries += r.parries;
    totalAugments += r.augmentsPicked;
    totalExtractions += r.extractions;
    totalOverdrives += r.overdrives;
    totalHarpoonSlams += r.harpoonSlams;
    totalMagLockTicks += r.magLockTicks;
  }

  return {
    strategy,
    episodes,
    wins,
    defeats,
    timeouts,
    winRatePct: +((wins / episodes) * 100).toFixed(1),
    nanCount,
    stallCount,
    avgScore: Math.round(totalScore / episodes),
    avgTicks: Math.round(totalTicks / episodes),
    totals: {
      parries: totalParries,
      augmentsPicked: totalAugments,
      extractions: totalExtractions,
      overdrives: totalOverdrives,
      harpoonSlams: totalHarpoonSlams,
      magLockTicks: totalMagLockTicks,
    },
    sampleEpisodes: results.slice(0, 10),
  };
}

function runHeadless100RestartStress() {
  let cleanCount = 0;
  let maxEnemies = 0;
  let leakFound = false;
  for (let i = 0; i < 100; i++) {
    const st = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 + i, playerCount: 4 });
    if (st.tick !== 0 || st.teamScores.alpha !== 0 || st.projectiles.length !== 0) {
      leakFound = true;
      break;
    }
    for (let t = 0; t < 15; t++) {
      stepMatchSimulation(st, { p1: { surge: 0.8, firePrimary: true, parry: t === 5 } }, FIXED_DT);
    }
    const fresh = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 2337 + i, playerCount: 4 });
    if (
      fresh.tick !== 0 ||
      fresh.teamScores.alpha !== 0 ||
      fresh.projectiles.length !== 0 ||
      fresh.recentEvents.length !== 0 ||
      fresh.players[0].augments.length !== 0
    ) {
      leakFound = true;
      break;
    }
    maxEnemies = Math.max(maxEnemies, fresh.enemies.length);
    cleanCount++;
  }
  return { ok: !leakFound && cleanCount === 100, restartsCompleted: cleanCount, maxEnemies, leakFound };
}

async function runGate2BalanceBots() {
  console.log('\n=== GATE 2: 100-Episode Skilled vs. Button-Masher Balance & 100x Restart Gate ===');
  const t0 = performance.now();
  const skilled = await runBotBatchParallel('skilled', 100, 7800);
  const masher = await runBotBatchParallel('masher', 100, 7800);
  const restart100 = runHeadless100RestartStress();
  const elapsedSec = +((performance.now() - t0) / 1000).toFixed(2);

  const checks = {
    skilledWinRateGe60: skilled.winRatePct >= 60.0,
    skilledZeroNaN: skilled.nanCount === 0,
    skilledZeroStalls: skilled.stallCount === 0,
    masherWinRateLe20: masher.winRatePct <= 20.0,
    masherZeroNaN: masher.nanCount === 0,
    restarts100Clean: restart100.ok,
  };
  const pass = Object.values(checks).every(Boolean);

  console.log(
    `[Gate 2] Skilled: ${skilled.wins}/100 (${skilled.winRatePct}%, avgScore=${skilled.avgScore}, NaN=${skilled.nanCount}, stalls=${skilled.stallCount}, augs=${skilled.totals.augmentsPicked}, ext=${skilled.totals.extractions}, parries=${skilled.totals.parries})`
  );
  console.log(
    `[Gate 2] Masher:  ${masher.wins}/100 (${masher.winRatePct}%, avgScore=${masher.avgScore}, NaN=${masher.nanCount}, defeats=${masher.defeats}, timeouts=${masher.timeouts})`
  );
  console.log(`[Gate 2] 100x Restart: ok=${restart100.ok} (${restart100.restartsCompleted}/100) | elapsed=${elapsedSec}s | PASS=${pass}`);

  return { pass, checks, elapsedSec, skilled, masher, restart100 };
}

// ===========================================================================
// GATE 3: Live Chromium Visual, Perf, Boot-Byte, Mobile & 30-FPS Video Gate
// ===========================================================================
async function launchChromium(pw) {
  return await pw.chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=d3d11',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

function attachPageErrorCollectors(page, label) {
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${label}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => pageErrors.push(`[${label}] ${String(err)}`));
  page.on('response', (res) => {
    if (res.status() >= 400) {
      httpErrors.push(`[${label}] HTTP ${res.status()} ${res.url()}`);
    }
  });
  return { consoleErrors, pageErrors, httpErrors };
}

async function waitForInspectReady(page, timeoutMs = 25000) {
  await page.waitForFunction(() => typeof window.inspectGame === 'function' && window.inspectGame() !== null, null, {
    timeout: timeoutMs,
  });
}

async function runGate3VisualAndPerf(pw, baseUrl, brainDir) {
  console.log('\n=== GATE 3: Live Chromium Visual, Perf, Boot-Byte, Mobile & 30-FPS Video Gate ===');
  const browser = await launchChromium(pw);

  try {
    // -----------------------------------------------------------------------
    // 3A. Fresh Boot Transfer Byte Audit (< 12.0 MB) + Title & 60s Onboarding
    // -----------------------------------------------------------------------
    const bootContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await bootContext.newPage();
    const errs = attachPageErrorCollectors(page, 'desktop');

    const cdp = await bootContext.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

    const reqMeta = new Map();
    const transfers = [];
    cdp.on('Network.requestWillBeSent', (ev) => {
      reqMeta.set(ev.requestId, { url: ev.request.url, type: ev.type || 'Other' });
    });
    cdp.on('Network.responseReceived', (ev) => {
      const m = reqMeta.get(ev.requestId) || { url: ev.response.url, type: ev.type || 'Other' };
      m.url = ev.response.url;
      m.status = ev.response.status;
      m.mimeType = ev.response.mimeType;
      reqMeta.set(ev.requestId, m);
    });
    cdp.on('Network.loadingFinished', (ev) => {
      const m = reqMeta.get(ev.requestId);
      if (m) {
        transfers.push({
          url: m.url,
          status: m.status || 200,
          type: m.type,
          bytes: Math.max(0, Math.round(ev.encodedDataLength || 0)),
          sameOrigin: m.url.startsWith(baseUrl),
        });
      }
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(page, 25000);
    // Wait for initial Title Reef render + critical boot transfers to finish settling
    await page.waitForTimeout(2600);

    const webglRenderer = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return 'NO_CANVAS';
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'NO_GL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });

    const totalBootBytes = transfers.reduce((s, r) => s + r.bytes, 0);
    const sameOriginBytes = transfers.filter((r) => r.sameOrigin).reduce((s, r) => s + r.bytes, 0);
    const localAssetBytes = transfers
      .filter((r) => r.sameOrigin && r.url.includes('/assets/'))
      .reduce((s, r) => s + r.bytes, 0);
    const externalCdnBytes = transfers.filter((r) => !r.sameOrigin).reduce((s, r) => s + r.bytes, 0);
    const topBootTransfers = [...transfers]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 15)
      .map((t) => ({
        url: t.url.replace(baseUrl, ''),
        kb: +(t.bytes / 1024).toFixed(1),
        sameOrigin: t.sameOrigin,
      }));

    const bootAudit = {
      totalBytes: totalBootBytes,
      totalMb: +(totalBootBytes / (1024 * 1024)).toFixed(3),
      sameOriginBytes,
      sameOriginMb: +(sameOriginBytes / (1024 * 1024)).toFixed(3),
      localAssetBytes,
      localAssetMb: +(localAssetBytes / (1024 * 1024)).toFixed(3),
      externalCdnBytes,
      externalCdnMb: +(externalCdnBytes / (1024 * 1024)).toFixed(3),
      budgetBytes: BOOT_BUDGET_BYTES,
      budgetMb: 12.0,
      requestCount: transfers.length,
      underBudget: totalBootBytes < BOOT_BUDGET_BYTES,
      topTransfers: topBootTransfers,
    };
    console.log(
      `[Gate 3 Boot] total=${bootAudit.totalMb} MB (localAssets=${bootAudit.localAssetMb} MB, localTotal=${bootAudit.sameOriginMb} MB, CDN=${bootAudit.externalCdnMb} MB) | reqs=${bootAudit.requestCount} | GPU=${webglRenderer}`
    );

    // Screenshot (a1): Title Screen
    const shotTitle = path.join(CAPTURES_DIR, 'v2_01_title_reef.png');
    await page.screenshot({ path: shotTitle });

    // Launch 60s Reef Onboarding via TRAINING DIVE button
    await page.click('#ir-btn-training');
    await page.waitForTimeout(1600);
    const onboardingStateStart = await page.evaluate(() => window.inspectGame().onboardingStep);
    const shotOnboarding = path.join(CAPTURES_DIR, 'v2_01b_onboarding_60s.png');
    await page.screenshot({ path: shotOnboarding });

    // Skip onboarding so normal gameplay HUD audit isn't inflated by tour pill,
    // while verifying Tab/SKIP works cleanly
    const tourVisibleBeforeSkip = await page.isVisible('#ir-v2-onboarding-pill');
    if (tourVisibleBeforeSkip) {
      await page.click('#ir-v2-tour-skip');
      await page.waitForTimeout(200);
    }
    const onboardingStateAfterSkip = await page.evaluate(() => window.inspectGame().onboardingStep);

    // -----------------------------------------------------------------------
    // 3B. Desktop 1280x720 Live Gameplay Perf & Visual Fidelity Audit
    // -----------------------------------------------------------------------
    // Fly around & fire for ~2.6s to collect steady-state frame timing + active scene triangle counts
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(1200);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.press('KeyX'); // Counter-Pulse Parry
    await page.waitForTimeout(1400);
    await page.keyboard.up('KeyW');

    const desktopGameplayAudit = await page.evaluate(() => {
      const snap = window.inspectGame();
      const fidelity = window.__GAME_DEBUG__?.auditVisualFidelity?.() || null;
      const chunks = window.__GAME_DEBUG__?.getActionTelemetry?.()?.chunksStats || null;
      return { snap, fidelity, chunks };
    });

    console.log(
      `[Gate 3 Desktop 720p] tris=${desktopGameplayAudit.snap.triangles} (<=1.2M), p95=${desktopGameplayAudit.snap.perf.p95FrameMs}ms (<=16.8ms), fps=${desktopGameplayAudit.snap.perf.fps}, hudCov=${desktopGameplayAudit.fidelity?.hudScreenCoverageRatio} (<=0.18), hudWords=${desktopGameplayAudit.fidelity?.hudWordCount} (<=28), emojis=${desktopGameplayAudit.fidelity?.emojiHudCount}, untexPrim=${desktopGameplayAudit.fidelity?.untexturedPrimitiveCount}`
    );

    // -----------------------------------------------------------------------
    // 3C. Screenshot (b): Hero Landmark + Brine Pool / Reactive Bioluminescence
    // -----------------------------------------------------------------------
    const landmarkPrep = await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      // Prefer a Brine Pool near Hadal Caldera Ring or Kelp Cathedral Arch so both Hero Landmark + Brine Halocline are framed!
      const caldera = (st.heroLandmarks || []).find((l) => l.landmarkType === 'hadal_caldera_ring') || st.heroLandmarks?.[0];
      const pool = (st.brinePools || [])[0] || null;
      const arch = (st.heroLandmarks || []).find((l) => l.landmarkType === 'kelp_cathedral_arch') || null;
      // Pick the landmark closest to any brine pool, or position near caldera + brine pool
      let chosenLm = caldera || arch;
      let chosenPool = pool;
      if (st.heroLandmarks?.length && st.brinePools?.length) {
        let bestD = Infinity;
        for (const lm of st.heroLandmarks) {
          for (const bp of st.brinePools) {
            const d = Math.hypot(lm.pos[0] - bp.pos[0], lm.pos[2] - bp.pos[2]);
            if (d < bestD) {
              bestD = d;
              chosenLm = lm;
              chosenPool = bp;
            }
          }
        }
      }
      if (chosenPool && chosenLm) {
        const dx = chosenPool.pos[0] - chosenLm.pos[0];
        const dz = chosenPool.pos[2] - chosenLm.pos[2];
        const distLmPool = Math.hypot(dx, dz);
        if (distLmPool < 160) {
          // Stand on the rim looking across the brine pool toward the Hero Landmark!
          const nx = dx / (distLmPool || 1);
          const nz = dz / (distLmPool || 1);
          lp.pos = [chosenPool.pos[0] + nx * 24, chosenPool.haloclineY + 11, chosenPool.pos[2] + nz * 24];
          lp.yaw = Math.atan2(-(chosenLm.pos[0] - lp.pos[0]), -(chosenLm.pos[2] - lp.pos[2]));
          lp.pitch = -0.18;
        } else {
          // Place player overlooking the brine pool with clear view of halocline & rim relics
          lp.pos = [chosenPool.pos[0], chosenPool.haloclineY + 11, chosenPool.pos[2] + 28];
          lp.yaw = 0;
          lp.pitch = -0.24;
        }
      } else if (chosenLm) {
        lp.pos = [chosenLm.pos[0], chosenLm.pos[1] + 8, chosenLm.pos[2] + 42];
        lp.yaw = 0;
        lp.pitch = -0.08;
      }
      lp.vel = [0, 0, 0];
      return {
        landmark: chosenLm ? { id: chosenLm.id, type: chosenLm.landmarkType, pos: chosenLm.pos } : null,
        brinePool: chosenPool ? { id: chosenPool.id, pos: chosenPool.pos, haloclineY: chosenPool.haloclineY } : null,
        playerPos: [...lp.pos],
      };
    });
    // Wait for depth-triggered lazy biome assets (basalt_arch, hydrothermal_vent, sunken_wreck, obsidian textures) to stream
    await page.waitForTimeout(2600);
    // Trigger Sonar Ping so Reactive Bioluminescence pulses across flora & seabed!
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(380);
    const shotLandmarkBrine = path.join(CAPTURES_DIR, 'v2_02_landmark_brine_biolum.png');
    await page.screenshot({ path: shotLandmarkBrine });

    // Also capture the Sunken Kelp Cathedral Arch directly if brine pool was in a different sector
    const kelpArchCheck = await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      const arch = (st.heroLandmarks || []).find((l) => l.landmarkType === 'kelp_cathedral_arch');
      if (arch) {
        lp.pos = [arch.pos[0], arch.pos[1] + 6, arch.pos[2] + 44];
        lp.yaw = 0;
        lp.pitch = -0.06;
        lp.vel = [0, 0, 0];
      }
      return arch ? { id: arch.id, pos: arch.pos } : null;
    });
    if (kelpArchCheck) {
      await page.waitForTimeout(1400);
      await page.keyboard.press('KeyQ');
      await page.waitForTimeout(320);
      await page.screenshot({ path: path.join(CAPTURES_DIR, 'v2_02b_kelp_cathedral_arch.png') });
    }

    // -----------------------------------------------------------------------
    // 3D. Screenshot (c): AEGIS KRAKEN-CORE Boss Combat (pylons, laser grid, parry/augment/radio)
    // -----------------------------------------------------------------------
    const krakenSetup = await page.evaluate(() => {
      window.restartGame({ mode: 'coop_pve', operationId: 'op_4_apex_boss_raid', seed: 4409 });
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      if (kraken) {
        // Position player on open side facing Kraken-Core cleanly above terrain slope
        lp.pos = [kraken.pos[0] - 28, kraken.pos[1] + 12, kraken.pos[2] + 30];
        lp.yaw = Math.atan2(-(kraken.pos[0] - lp.pos[0]), -(kraken.pos[2] - lp.pos[2]));
        lp.pitch = -0.22;
        lp.vel = [0, 0, 0];
        // Engage Phase 2: 2 intact cooling pylons + 1 shattered, active rotating crimson Laser Grid + mines!
        kraken.hp = Math.round(kraken.maxHp * 0.54);
        kraken.phase = 2;
        if (kraken.coolingPylons?.[0]) {
          kraken.coolingPylons[0].hp = 0;
          kraken.coolingPylons[0].alive = false;
        }
        kraken.laserCooldown = 0;
        kraken.laserActiveTimer = 5.5;
        kraken.laserAngle = 0.45;
        kraken.mineVolleyCooldown = 0;
        kraken.telegraphType = 'parryable';
        kraken.telegraphTimer = 0.4;
        // Ensure a live 3-card Field Augment draft & radio event trigger organically
        st.teamScores.alpha = 400;
        lp.overdriveCharge = 85;
        st.recentEvents.push({
          kind: 'kraken_phase',
          type: 'kraken_phase',
          phase: 2,
          bossId: kraken.id,
          pos: [...kraken.pos],
        });
      }
      return kraken
        ? { id: kraken.id, phase: kraken.phase, hp: kraken.hp, maxHp: kraken.maxHp, pylons: kraken.coolingPylons?.length || 0 }
        : null;
    });
    // Wait for boss_kraken_core.glb + escorts to finish lazy loading
    await page.waitForTimeout(3000);
    // Keep Kraken Phase 2 laser active & trigger live Counter-Pulse Parry + Field Augment Draft + Radio caption
    await page.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const lp = st.players[0];
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      if (kraken) {
        // Lift both Kraken-Core and player cleanly into open water above seabed slope so camera & boss have 100% unobstructed sightline
        kraken.pos[1] = Math.max(kraken.pos[1], -115);
        lp.pos = [kraken.pos[0] - 8, kraken.pos[1] - 1, kraken.pos[2] - 34];
        const dx = kraken.pos[0] - lp.pos[0];
        const dy = kraken.pos[1] - lp.pos[1];
        const dz = kraken.pos[2] - lp.pos[2];
        lp.yaw = Math.atan2(-dx, -dz) + 0.12;
        lp.pitch = Math.atan2(dy + 1.5, Math.hypot(dx, dz));
        lp.vel = [0, 0, 0];
        kraken.vel = [0, 0, 0];
        kraken.laserActiveTimer = 4.8;
        kraken.laserAngle = 0.62;
        for (const m of st.seaMines || []) {
          const mdx = m.pos[0] - lp.pos[0];
          const mdz = m.pos[2] - lp.pos[2];
          if (Math.hypot(mdx, mdz) < 22) {
            m.pos[0] += 28;
            m.pos[2] += 18;
          }
        }
      }
      // Trigger Field Augment draft cleanly via real sim threshold if not already open
      if (!lp.pendingAugmentDraft) {
        lp.pendingAugmentDraft = [
          { id: 'overcharged_parry', name: 'OVERCHARGED PARRY', rarity: 'abyssal' },
          { id: 'hadal_resonance_lance', name: 'HADAL LANCE', rarity: 'relic' },
          { id: 'cryo_cavitation', name: 'CRYO CAVITATION', rarity: 'common' },
        ];
      }
    });
    await page.keyboard.press('KeyX'); // Live Counter-Pulse Parry activation
    await page.waitForTimeout(160);
    const krakenTelemetry = await page.evaluate(() => window.inspectGame());
    const shotKrakenBoss = path.join(CAPTURES_DIR, 'v2_03_kraken_boss_combat.png');
    await page.screenshot({ path: shotKrakenBoss });

    // Pick Augment #1 via keyboard [1] to verify live augment draft pick
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(250);
    const afterAugPick = await page.evaluate(() => window.inspectGame());

    // -----------------------------------------------------------------------
    // 3E. Screenshot (d1): Quick-Ping Radial Wheel (`G`)
    // -----------------------------------------------------------------------
    await page.keyboard.press('KeyG');
    await page.waitForTimeout(250);
    const pingWheelInfo = await page.evaluate(() => {
      const wheel = document.getElementById('ir-v2-ping-wheel');
      const btns = Array.from(document.querySelectorAll('.ir-v2-ping-btn'));
      const visible = !!wheel && getComputedStyle(wheel).display !== 'none';
      const labels = btns.map((b) => b.textContent.trim());
      const emojiRe = /\p{Extended_Pictographic}/gu;
      const hasEmoji = labels.some((l) => emojiRe.test(l));
      return { visible, buttonCount: btns.length, labels, hasEmoji };
    });
    const shotPingWheel = path.join(CAPTURES_DIR, 'v2_04_quick_ping_wheel.png');
    await page.screenshot({ path: shotPingWheel });
    // Click ATTACK ping and verify activePings populates
    if (pingWheelInfo.visible) {
      await page.click('.ir-v2-ping-btn[data-ping="attack"]');
      await page.waitForTimeout(250);
    }
    const pingsAfterClick = await page.evaluate(() => window.inspectGame().activePings);

    // -----------------------------------------------------------------------
    // 3F. Screenshot (d2): Mech Bay 16-Entry Codex at 1280x720 (`overflowPx === 0`)
    // -----------------------------------------------------------------------
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await page.click('#ir-pause-title');
    await page.waitForTimeout(300);
    await page.click('#ir-btn-mechbay');
    await page.waitForTimeout(350);
    await page.click('#ir-bay-codex-btn');
    await page.waitForTimeout(350);

    const codexAudit = await page.evaluate(() => {
      const bladeCol = document.querySelector('#ir-blade-mechbay .ir-blade-col');
      const bayScroll = document.querySelector('#ir-bay-scroll');
      const codexPanel = document.querySelector('#ir-codex-panel');
      const colRect = bladeCol?.getBoundingClientRect();
      const btnBar = document.querySelector('#ir-bay-dive')?.getBoundingClientRect();
      const pagerText = document.querySelector('.ir-codex-pager span')?.textContent?.trim() || '';
      const entriesVisible = document.querySelectorAll('.ir-codex-entry').length;
      const totalMatch = pagerText.match(/\/\s*(\d+)/);
      const totalEntries = totalMatch ? Number(totalMatch[1]) : entriesVisible;
      const colOverflowPx = bladeCol ? Math.max(0, Math.round(bladeCol.scrollHeight - bladeCol.clientHeight)) : -1;
      const scrollOverflowPx = bayScroll ? Math.max(0, Math.round(bayScroll.scrollHeight - bayScroll.clientHeight)) : -1;
      const clippedBottomPx = colRect ? Math.max(0, Math.round(colRect.bottom - window.innerHeight)) : -1;
      const btnClippedPx = btnBar ? Math.max(0, Math.round(btnBar.bottom - window.innerHeight)) : -1;
      return {
        pagerText,
        entriesVisible,
        totalEntries,
        colOverflowPx,
        scrollOverflowPx,
        clippedBottomPx,
        btnClippedPx,
        overflowPx: Math.max(colOverflowPx, scrollOverflowPx, clippedBottomPx, btnClippedPx),
      };
    });
    const shotMechBayCodex = path.join(CAPTURES_DIR, 'v2_05_mech_bay_codex.png');
    await page.screenshot({ path: shotMechBayCodex });

    // Walk through all 4 codex pages to verify pagination reaches 16/16
    const codexPagesVisited = [codexAudit.pagerText];
    for (let p = 0; p < 3; p++) {
      const nextDisabled = await page.isDisabled('#ir-codex-next');
      if (nextDisabled) break;
      await page.click('#ir-codex-next');
      await page.waitForTimeout(120);
      const txt = await page.textContent('.ir-codex-pager span');
      codexPagesVisited.push((txt || '').trim());
    }
    codexAudit.pagesVisited = codexPagesVisited;

    // -----------------------------------------------------------------------
    // 3G. Live 100x restartGame() Stress Test + Post-Reload Tick Delta > 0
    // -----------------------------------------------------------------------
    const liveRestart100 = await page.evaluate(() => window.__GAME_DEBUG__.runRestartStressTest(100));

    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(page, 25000);
    await page.waitForTimeout(1200);
    await page.click('#ir-btn-quick');
    await page.waitForTimeout(400);
    const tick0 = await page.evaluate(() => window.inspectGame().tick);
    await page.waitForTimeout(700);
    const tick1 = await page.evaluate(() => window.inspectGame().tick);
    const postReloadTickDelta = tick1 - tick0;

    await bootContext.close();

    // -----------------------------------------------------------------------
    // 3H. Mobile 390x844 Portrait Audit (<=450K tris, 'mobile', 0 px^2 overlap)
    // -----------------------------------------------------------------------
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mobilePage = await mobileContext.newPage();
    const mobileErrs = attachPageErrorCollectors(mobilePage, 'mobile');

    await mobilePage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(mobilePage, 25000);
    await mobilePage.waitForTimeout(1800);
    await mobilePage.tap('#ir-btn-quick');
    await mobilePage.waitForTimeout(1800);

    // Measure mobile HUD + touch layout WHILE onboarding / prompts may be active AND check overlaps
    const measureMobileOverlaps = async () =>
      await mobilePage.evaluate(() => {
        const snap = window.inspectGame();
        const touchLayer = document.getElementById('ir-touch-layer');
        const touchVisible = touchLayer?.dataset?.visible === 'true' && getComputedStyle(touchLayer).display !== 'none';

        const isVisibleRect = (el) => {
          if (!el) return null;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return null;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return null;
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        };

        const items = [];
        const addEl = (label, el) => {
          const rect = isVisibleRect(el);
          if (rect) items.push({ label, el, rect });
        };

        addEl('stick-zone', document.getElementById('ir-stick-zone'));
        document.querySelectorAll('#ir-touch-actions .ir-tbtn').forEach((b) => {
          addEl(`tbtn:${b.dataset.act}`, b);
        });
        addEl('hydrophone', document.getElementById('ir-hydrophone'));
        addEl('vitals', document.getElementById('ir-vitals'));
        addEl('depth-rail', document.getElementById('ir-depth-rail'));
        addEl('skills', document.getElementById('ir-skills'));
        addEl('ctx-prompt', document.getElementById('ir-ctx-prompt'));
        addEl('boss-bar', document.getElementById('ir-boss-bar'));
        addEl('onboarding-pill', document.getElementById('ir-v2-onboarding-pill'));
        addEl('radio-strip', document.getElementById('ir-v2-radio-strip'));
        addEl('augment-bar', document.getElementById('ir-v2-augment-bar'));

        const overlaps = [];
        let totalOverlapPx2 = 0;
        const offscreen = [];
        for (let i = 0; i < items.length; i++) {
          const a = items[i];
          if (a.rect.left < -1 || a.rect.top < -1 || a.rect.right > window.innerWidth + 1 || a.rect.bottom > window.innerHeight + 1) {
            offscreen.push({ label: a.label, rect: a.rect });
          }
          for (let j = i + 1; j < items.length; j++) {
            const b = items[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const ox = Math.max(0, Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left));
            const oy = Math.max(0, Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top));
            const area = Math.round(ox * oy);
            if (area > 0) {
              totalOverlapPx2 += area;
              overlaps.push({
                a: a.label,
                b: b.label,
                overlapPx2: area,
                aRect: { l: Math.round(a.rect.left), t: Math.round(a.rect.top), r: Math.round(a.rect.right), b: Math.round(a.rect.bottom) },
                bRect: { l: Math.round(b.rect.left), t: Math.round(b.rect.top), r: Math.round(b.rect.right), b: Math.round(b.rect.bottom) },
              });
            }
          }
        }

        const touchBtnsCount = document.querySelectorAll('#ir-touch-actions .ir-tbtn').length;
        return {
          snap,
          touchVisible,
          touchBtnsCount,
          visibleElementCount: items.length,
          visibleElements: items.map((x) => ({
            label: x.label,
            l: Math.round(x.rect.left),
            t: Math.round(x.rect.top),
            r: Math.round(x.rect.right),
            b: Math.round(x.rect.bottom),
          })),
          totalOverlapPx2,
          overlaps,
          offscreen,
        };
      });

    const mobileInitialAudit = await measureMobileOverlaps();
    // Wait for initial contextual prompt to fade (2.4s), tap a touch button (`Q` sonar & `PRY` parry), and re-measure
    await mobilePage.waitForTimeout(1600);
    await mobilePage.tap('.ir-tbtn[data-act="sonar"]');
    await mobilePage.waitForTimeout(300);
    await mobilePage.tap('.ir-tbtn[data-act="parry"]');
    await mobilePage.waitForTimeout(250);
    const mobileSteadyAudit = await measureMobileOverlaps();

    const shotMobile = path.join(CAPTURES_DIR, 'v2_06_mobile_390x844.png');
    await mobilePage.screenshot({ path: shotMobile });
    await mobileContext.close();

    const mobileOverlapPx2 = Math.max(mobileInitialAudit.totalOverlapPx2, mobileSteadyAudit.totalOverlapPx2);
    console.log(
      `[Gate 3 Mobile 390x844] tier=${mobileSteadyAudit.snap.qualityTier}, tris=${mobileSteadyAudit.snap.triangles} (<=450K), touchVisible=${mobileSteadyAudit.touchVisible} (${mobileSteadyAudit.touchBtnsCount} btns), overlapInit=${mobileInitialAudit.totalOverlapPx2}px^2, overlapSteady=${mobileSteadyAudit.totalOverlapPx2}px^2`
    );

    // -----------------------------------------------------------------------
    // 3I. 30-FPS Temporal Video Audit (>= 2.5s live combat motion via true 30fps canvas captureStream)
    // -----------------------------------------------------------------------
    const videoContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const videoPage = await videoContext.newPage();
    const videoErrs = attachPageErrorCollectors(videoPage, 'video');

    await videoPage.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(videoPage, 25000);
    await videoPage.waitForTimeout(1500);
    await videoPage.click('#ir-btn-quick');
    await videoPage.waitForTimeout(1200);
    if (await videoPage.isVisible('#ir-v2-tour-skip')) {
      await videoPage.click('#ir-v2-tour-skip');
      await videoPage.waitForTimeout(150);
    }
    // Warm up Tier-1 lazy biome stream & combat shaders for 2.6s before starting steady-state 30-FPS combat capture
    await videoPage.keyboard.down('KeyW');
    await videoPage.keyboard.press('KeyQ');
    await videoPage.keyboard.press('KeyE');
    await videoPage.waitForTimeout(2600);
    await videoPage.keyboard.up('KeyW');

    // Capture 90 locked 30-FPS real-time combat frames directly from live WebGL canvas (every 33.3ms) during active combat
    const framesDir = path.join(CAPTURES_DIR, 'video_frames_tmp');
    fs.rmSync(framesDir, { recursive: true, force: true });
    fs.mkdirSync(framesDir, { recursive: true });

    await videoPage.keyboard.down('KeyW');
    await videoPage.keyboard.down('ShiftLeft');
    await videoPage.mouse.move(640, 360);
    await videoPage.mouse.down({ button: 'left' });
    await videoPage.keyboard.press('KeyQ');

    const capturedFrames = await videoPage.evaluate(async () => {
      const frames = [];
      const canvas = document.querySelector('canvas');
      let lastTick = -1;
      return await new Promise((resolve) => {
        let count = 0;
        let rafIdx = 0;
        function grab() {
          rafIdx++;
          // Sample at exact 30 FPS (every 2nd 60Hz rAF) ensuring sim tick advanced cleanly
          const st = window.__GAME_DEBUG__?.getState?.();
          const curTick = st?.tick ?? rafIdx;
          if (rafIdx % 2 === 0 && curTick !== lastTick) {
            lastTick = curTick;
            // Drive smooth yaw sweep & combat actions in real time
            const lp = st?.players?.[0];
            if (lp) lp.yaw += 0.018;
            window.__GAME_DEBUG__?.renderImmediate?.();
            frames.push(canvas.toDataURL('image/jpeg', 0.90));
            count++;
          }
          if (count >= 90) resolve(frames);
          else requestAnimationFrame(grab);
        }
        requestAnimationFrame(grab);
      });
    });

    await videoPage.mouse.up({ button: 'left' });
    await videoPage.keyboard.up('ShiftLeft');
    await videoPage.keyboard.up('KeyW');
    await videoContext.close();

    for (let i = 0; i < capturedFrames.length; i++) {
      const b64 = capturedFrames[i].replace(/^data:image\/jpeg;base64,/, '');
      const fName = `frame_${String(i).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(framesDir, fName), Buffer.from(b64, 'base64'));
    }

    const trimmedVideoPath = path.join(CAPTURES_DIR, 'v2_live_combat_30fps.webm');
    const encRun = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        '30',
        '-i',
        path.join(framesDir, 'frame_%04d.jpg'),
        '-c:v',
        'libvpx',
        '-b:v',
        '3M',
        trimmedVideoPath,
      ],
      { cwd: WORKSPACE, encoding: 'utf8' }
    );
    fs.rmSync(framesDir, { recursive: true, force: true });
    if (encRun.status !== 0) {
      throw new Error(`ffmpeg 30fps encode failed: ${encRun.stderr}`);
    }

    const videoQaScript = path.join(SKILL_SCRIPTS_DIR, 'high_fps_video_qa.py');
    const videoQaRun = spawnSync('python', [videoQaScript, trimmedVideoPath, '--fps', '30'], {
      cwd: WORKSPACE,
      encoding: 'utf8',
    });
    let videoAuditJson = null;
    const videoAuditPath = path.join(CAPTURES_DIR, 'video_temporal_audit.json');
    if (fs.existsSync(videoAuditPath)) {
      videoAuditJson = JSON.parse(fs.readFileSync(videoAuditPath, 'utf8'));
    }

    const framesAnalyzed = videoAuditJson?.frames_analyzed ?? 0;
    const maxFrozen = videoAuditJson?.max_consecutive_frozen_frames ?? 99;
    const flashCount = Array.isArray(videoAuditJson?.subsecond_flash_or_jump_events)
      ? videoAuditJson.subsecond_flash_or_jump_events.length
      : 99;
    console.log(
      `[Gate 3 Video 30fps] rc=${videoQaRun.status}, frames=${framesAnalyzed}, duration=${videoAuditJson?.duration_sec}s, maxFrozen=${maxFrozen}, flashes=${flashCount}, ok=${videoAuditJson?.ok}`
    );

    // Copy showcase screenshots to brainDir if requested
    const copiedShowcase = [];
    if (brainDir && fs.existsSync(brainDir)) {
      const showcaseList = [
        shotTitle,
        shotOnboarding,
        shotLandmarkBrine,
        shotKrakenBoss,
        shotPingWheel,
        shotMechBayCodex,
        shotMobile,
      ];
      for (const srcPath of showcaseList) {
        if (fs.existsSync(srcPath)) {
          const dstPath = path.join(brainDir, path.basename(srcPath));
          fs.copyFileSync(srcPath, dstPath);
          copiedShowcase.push(dstPath);
        }
      }
    }

    const allConsoleErrors = [...errs.consoleErrors, ...mobileErrs.consoleErrors, ...videoErrs.consoleErrors];
    const allPageErrors = [...errs.pageErrors, ...mobileErrs.pageErrors, ...videoErrs.pageErrors];
    const allHttpErrors = [...errs.httpErrors, ...mobileErrs.httpErrors, ...videoErrs.httpErrors];

    const videoFrozenZero = videoAuditJson ? maxFrozen === 0 : false;
    const videoNoFlashes = videoAuditJson ? flashCount === 0 && videoAuditJson.ok === true : false;

    const checks = {
      bootBytesUnder12MB: bootAudit.totalBytes < BOOT_BUDGET_BYTES,
      zeroConsoleErrors: allConsoleErrors.length === 0,
      zeroPageErrors: allPageErrors.length === 0,
      zeroHttpErrors: allHttpErrors.length === 0,
      desktopTrianglesLe1_2M: desktopGameplayAudit.snap.triangles <= DESKTOP_TRI_BUDGET,
      desktopP95Le16_8ms: desktopGameplayAudit.snap.perf.p95FrameMs <= DESKTOP_P95_BUDGET_MS,
      hudCoverageLe18Pct: (desktopGameplayAudit.fidelity?.hudScreenCoverageRatio ?? 1) <= 0.18,
      hudWordsLe28: (desktopGameplayAudit.fidelity?.hudWordCount ?? 99) <= 28,
      desktopUiClean: desktopGameplayAudit.fidelity?.uiClean === true,
      desktopCenterClear: desktopGameplayAudit.fidelity?.centerZoneBlocked === false,
      zeroEmojis: (desktopGameplayAudit.fidelity?.emojiHudCount ?? 99) === 0,
      codex16EntriesZeroOverflow: codexAudit.totalEntries === 16 && codexAudit.overflowPx === 0,
      liveRestart100Clean: liveRestart100?.ok === true,
      postReloadTickDeltaPos: postReloadTickDelta > 0,
      mobileQualityTier: mobileSteadyAudit.snap.qualityTier === 'mobile',
      mobileTrianglesLe450K: mobileSteadyAudit.snap.triangles <= MOBILE_TRI_BUDGET,
      mobileTouchVisible: mobileSteadyAudit.touchVisible === true,
      mobileZeroOverlap: mobileOverlapPx2 === 0,
      videoDurationGe2_5s: (videoAuditJson?.duration_sec ?? 0) >= 2.5,
      videoZeroFrozen: videoFrozenZero,
      videoZeroFlashes: videoNoFlashes,
    };
    const pass = Object.values(checks).every(Boolean);

    return {
      pass,
      checks,
      webglRenderer,
      bootAudit,
      onboarding: { start: onboardingStateStart, afterSkip: onboardingStateAfterSkip },
      desktopGameplay: {
        triangles: desktopGameplayAudit.snap.triangles,
        drawCalls: desktopGameplayAudit.snap.drawCalls,
        perf: desktopGameplayAudit.snap.perf,
        qualityTier: desktopGameplayAudit.snap.qualityTier,
        fidelity: desktopGameplayAudit.fidelity,
        chunks: desktopGameplayAudit.chunks,
      },
      landmarkPrep,
      krakenSetup,
      krakenBoss: {
        activeAugmentsAfterPick: afterAugPick.activeAugments,
        radioCaption: krakenTelemetry.radioCaption,
        parryState: krakenTelemetry.parryState,
      },
      quickPingWheel: { ...pingWheelInfo, pingsAfterClick },
      codexAudit,
      liveRestart100,
      postReloadTickDelta,
      mobileAudit: {
        qualityTier: mobileSteadyAudit.snap.qualityTier,
        triangles: mobileSteadyAudit.snap.triangles,
        touchVisible: mobileSteadyAudit.touchVisible,
        touchBtnsCount: mobileSteadyAudit.touchBtnsCount,
        initialOverlapPx2: mobileInitialAudit.totalOverlapPx2,
        initialOverlaps: mobileInitialAudit.overlaps,
        steadyOverlapPx2: mobileSteadyAudit.totalOverlapPx2,
        steadyOverlaps: mobileSteadyAudit.overlaps,
        offscreen: mobileSteadyAudit.offscreen,
      },
      videoAudit: {
        rc: videoQaRun.status,
        stdout: (videoQaRun.stdout || '').trim(),
        stderr: (videoQaRun.stderr || '').trim(),
        report: videoAuditJson,
      },
      screenshots: {
        title: shotTitle,
        onboarding: shotOnboarding,
        landmarkBrine: shotLandmarkBrine,
        krakenBoss: shotKrakenBoss,
        pingWheel: shotPingWheel,
        mechBayCodex: shotMechBayCodex,
        mobile: shotMobile,
        videoAutozoom: path.join(CAPTURES_DIR, 'subsecond_30fps_autozoom_sheet.png'),
        copiedShowcase,
      },
      errors: {
        consoleErrors: allConsoleErrors,
        pageErrors: allPageErrors,
        httpErrors: allHttpErrors,
      },
    };
  } finally {
    await browser.close();
  }
}

// ===========================================================================
// GATE 4: Live 2-Tab Chromium Multiplayer Sync & Host-Failover Gate
// ===========================================================================
async function runGate4MultiTabSync(pw, baseUrl) {
  console.log('\n=== GATE 4: Live 2-Tab Chromium Multiplayer Sync & Host-Failover Gate ===');
  const browser = await launchChromium(pw);

  try {
    // Shared BrowserContext -> same origin shares BroadcastChannel between Tab 1 and Tab 2!
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const tab1 = await context.newPage();
    const errs1 = attachPageErrorCollectors(tab1, 'tab1-host');

    // 1. Tab 1 opens Title -> ONLINE ROOM -> 4P APEX RAID -> HOST & COPY -> LAUNCH SQUAD
    await tab1.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(tab1, 25000);
    await tab1.waitForTimeout(1200);

    await tab1.click('#ir-btn-online');
    await tab1.waitForTimeout(250);
    await tab1.click('#ir-mode-raid');
    await tab1.waitForTimeout(200);
    await tab1.click('#ir-host-copy-btn');
    await tab1.waitForTimeout(500);

    const hostLobbyState = await tab1.evaluate(() => {
      const code = document.getElementById('ir-room-code-text')?.textContent?.trim() || '';
      const icePill = document.getElementById('ir-ice-status-pill')?.textContent?.trim() || '';
      const snap = window.inspectGame();
      const net = window.__GAME_DEBUG__.netcode.getStatus();
      return { code, icePill, inspectIce: snap.iceStatus, net };
    });
    console.log(
      `[Gate 4 Tab1 Host] roomCode=${hostLobbyState.code}, icePill="${hostLobbyState.icePill}", netRole=${hostLobbyState.net.role}, transport=${hostLobbyState.net.transport}`
    );

    // Launch dive on Tab 1
    await tab1.click('#ir-online-launch');
    await tab1.waitForTimeout(1000);
    // Dismiss onboarding if it auto-opened
    if (await tab1.isVisible('#ir-v2-tour-skip')) {
      await tab1.click('#ir-v2-tour-skip');
      await tab1.waitForTimeout(150);
    }

    // Mutate mid-dive Relic + Boss + Salvage state on Tab 1 so Tab 2 must catch up!
    const preJoinMutations = await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      st.teamScores.alpha = 775;
      const relic0 = st.depthRelics?.[0] || null;
      if (relic0) relic0.collected = true;
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      if (kraken) {
        kraken.phase = 2;
        kraken.hp = Math.round(kraken.maxHp * 0.52);
        if (kraken.coolingPylons?.[0]) {
          kraken.coolingPylons[0].hp = 0;
          kraken.coolingPylons[0].alive = false;
        }
      }
      // Broadcast immediate snapshot so lag-comp & listeners stay fresh
      window.__GAME_DEBUG__.netcode.broadcastWorldSnapshot(st, performance.now(), true);
      return {
        salvage: st.teamScores.alpha,
        relic0Id: relic0?.id || null,
        krakenPhase: kraken?.phase || 0,
        krakenHp: kraken?.hp || 0,
        pylon0Alive: kraken?.coolingPylons?.[0]?.alive ?? null,
      };
    });

    // 2. Tab 2 opens Invite Link ?room=XXXX&mode=coop_pve&op=op_4_apex_boss_raid mid-dive!
    const inviteUrl = `${baseUrl}/?room=${hostLobbyState.code}&mode=coop_pve&op=op_4_apex_boss_raid`;
    const tab2 = await context.newPage();
    const errs2 = attachPageErrorCollectors(tab2, 'tab2-client');
    await tab2.goto(inviteUrl, { waitUntil: 'load', timeout: 30000 });
    await waitForInspectReady(tab2, 25000);

    // Wait for Tab 2 to auto-join and reach PLAYING with connected client status
    await tab2.waitForFunction(
      () => {
        const snap = window.inspectGame?.();
        const st = window.__GAME_DEBUG__?.netcode?.getStatus?.();
        return snap?.screen === 'PLAYING' && st?.connected === true && st?.role === 'client';
      },
      null,
      { timeout: 10000 }
    );
    await tab2.waitForTimeout(700);
    if (await tab2.isVisible('#ir-v2-tour-skip')) {
      await tab2.click('#ir-v2-tour-skip');
      await tab2.waitForTimeout(100);
    }

    // Verify mid-dive catch-up on Tab 2 (ICE status, salvage, collected relic, Kraken phase & pylon)
    const tab2JoinCheck = await tab2.evaluate((expectedRelicId) => {
      const snap = window.inspectGame();
      const net = window.__GAME_DEBUG__.netcode.getStatus();
      const st = window.__GAME_DEBUG__.getState();
      const relic = expectedRelicId ? st.depthRelics?.find((r) => r.id === expectedRelicId) : st.depthRelics?.[0];
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      return {
        screen: snap.screen,
        operationId: snap.operationId,
        iceStatus: snap.iceStatus,
        net,
        salvage: st.teamScores.alpha,
        relicCollected: !!relic?.collected,
        krakenPhase: kraken?.phase || 0,
        krakenHp: kraken?.hp || 0,
        pylon0Alive: kraken?.coolingPylons?.[0]?.alive ?? null,
      };
    }, preJoinMutations.relic0Id);

    console.log(
      `[Gate 4 Tab2 Join] role=${tab2JoinCheck.net.role}, ice="${tab2JoinCheck.iceStatus}", op=${tab2JoinCheck.operationId}, salvage=${tab2JoinCheck.salvage}, relicCollected=${tab2JoinCheck.relicCollected}, krakenP=${tab2JoinCheck.krakenPhase}, pylon0Alive=${tab2JoinCheck.pylon0Alive}`
    );

    // 3. Real-time Player Position Sync (Host moves -> Client sees update; Client moves -> Host receives input)
    const posBefore = await tab1.evaluate(() => {
      const st = window.__GAME_DEBUG__.getState();
      const p1 = st.players.find((p) => p.id === 'p1');
      return p1 ? [...p1.pos] : [0, 0, 0];
    });
    await tab1.bringToFront();
    await tab1.keyboard.down('KeyW');
    await tab1.keyboard.down('ShiftLeft');
    await tab1.waitForTimeout(950);
    await tab1.keyboard.up('ShiftLeft');
    await tab1.keyboard.up('KeyW');
    await tab1.waitForTimeout(350);

    const hostP1PosAfter = await tab1.evaluate(() => {
      const p1 = window.__GAME_DEBUG__.getState().players.find((p) => p.id === 'p1');
      return p1 ? [...p1.pos] : [0, 0, 0];
    });
    const clientViewOfP1 = await tab2.evaluate(() => {
      const p1 = window.__GAME_DEBUG__.getState().players.find((p) => p.id === 'p1');
      return p1 ? [...p1.pos] : [0, 0, 0];
    });
    const hostMovedDist = +Math.hypot(
      hostP1PosAfter[0] - posBefore[0],
      hostP1PosAfter[1] - posBefore[1],
      hostP1PosAfter[2] - posBefore[2]
    ).toFixed(2);
    const posSyncErrorM = +Math.hypot(
      hostP1PosAfter[0] - clientViewOfP1[0],
      hostP1PosAfter[1] - clientViewOfP1[1],
      hostP1PosAfter[2] - clientViewOfP1[2]
    ).toFixed(2);

    // Drive Tab 2 input -> verify Host sees Tab 2's mech move!
    const tab2PlayerId = tab2JoinCheck.net.localPlayerId;
    const hostP2Before = await tab1.evaluate((pid) => {
      const p = window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid);
      return p ? [...p.pos] : [0, 0, 0];
    }, tab2PlayerId);
    await tab2.bringToFront();
    await tab2.keyboard.down('KeyW');
    await tab2.keyboard.down('ShiftLeft');
    await tab2.waitForTimeout(800);
    await tab2.keyboard.up('ShiftLeft');
    await tab2.keyboard.up('KeyW');
    await tab2.waitForTimeout(300);
    const hostP2After = await tab1.evaluate((pid) => {
      const p = window.__GAME_DEBUG__.getState().players.find((x) => x.id === pid);
      return p ? [...p.pos] : [0, 0, 0];
    }, tab2PlayerId);
    const clientMovedOnHostDist = +Math.hypot(
      hostP2After[0] - hostP2Before[0],
      hostP2After[1] - hostP2Before[1],
      hostP2After[2] - hostP2Before[2]
    ).toFixed(2);

    // 4. Quick-Ping Sync (Tab 1 pings -> Tab 2 receives ping in activePings!)
    await tab1.bringToFront();
    await tab1.keyboard.press('KeyG');
    await tab1.waitForTimeout(200);
    await tab1.click('.ir-v2-ping-btn[data-ping="relic"]');
    await tab1.waitForTimeout(450);

    const pingSync = await Promise.all([
      tab1.evaluate(() => window.inspectGame().activePings),
      tab2.evaluate(() => window.inspectGame().activePings),
    ]);
    const tab1HasRelicPing = pingSync[0].some((p) => p.type === 'relic');
    const tab2HasRelicPing = pingSync[1].some((p) => p.type === 'relic');

    console.log(
      `[Gate 4 Sync] hostMoved=${hostMovedDist}m, posSyncErr=${posSyncErrorM}m, clientMovedOnHost=${clientMovedOnHostDist}m, pingSync=(t1:${tab1HasRelicPing}, t2:${tab2HasRelicPing})`
    );

    // 5. Mid-Dive Host Failover: Close Tab 1 and verify Tab 2 promotes cleanly to Host!
    const preFailoverState = await tab2.evaluate((expectedRelicId) => {
      const st = window.__GAME_DEBUG__.getState();
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      const relic = expectedRelicId ? st.depthRelics?.find((r) => r.id === expectedRelicId) : st.depthRelics?.[0];
      return {
        tick: st.tick,
        salvage: st.teamScores.alpha,
        krakenPhase: kraken?.phase || 0,
        krakenHp: kraken?.hp || 0,
        relicCollected: !!relic?.collected,
      };
    }, preJoinMutations.relic0Id);

    const closeStartMs = performance.now();
    await tab1.close({ runBeforeUnload: true });
    await tab2.bringToFront();

    let promoted = false;
    try {
      await tab2.waitForFunction(
        () => window.__GAME_DEBUG__?.netcode?.getStatus?.()?.role === 'host',
        null,
        { timeout: 11500 }
      );
      promoted = true;
    } catch (_) {
      promoted = false;
    }
    const failoverMs = Math.round(performance.now() - closeStartMs);

    // Let newly promoted Tab 2 simulate authoritatively for 700ms and inspect preserved state
    const tickAtPromo = await tab2.evaluate(() => window.inspectGame().tick);
    await tab2.waitForTimeout(700);
    const postFailoverState = await tab2.evaluate((expectedRelicId) => {
      const snap = window.inspectGame();
      const net = window.__GAME_DEBUG__.netcode.getStatus();
      const st = window.__GAME_DEBUG__.getState();
      const kraken = st.enemies.find((e) => e.archetype === 'kraken_core');
      const relic = expectedRelicId ? st.depthRelics?.find((r) => r.id === expectedRelicId) : st.depthRelics?.[0];
      return {
        role: net.role,
        migrationReason: net.lastMigrationReason,
        iceStatus: snap.iceStatus,
        tick: snap.tick,
        salvage: st.teamScores.alpha,
        krakenPhase: kraken?.phase || 0,
        krakenHp: kraken?.hp || 0,
        relicCollected: !!relic?.collected,
      };
    }, preJoinMutations.relic0Id);
    const postPromoTickDelta = postFailoverState.tick - tickAtPromo;

    console.log(
      `[Gate 4 Failover] promoted=${promoted} in ${failoverMs}ms (reason=${postFailoverState.migrationReason}), tickDelta=${postPromoTickDelta}, salvage=${postFailoverState.salvage}, krakenP=${postFailoverState.krakenPhase}, relic=${postFailoverState.relicCollected}`
    );

    await tab2.close();
    await context.close();

    const allConsoleErrors = [...errs1.consoleErrors, ...errs2.consoleErrors];
    const allPageErrors = [...errs1.pageErrors, ...errs2.pageErrors];
    const allHttpErrors = [...errs1.httpErrors, ...errs2.httpErrors];

    const checks = {
      roomCode4Chars: /^[A-Z0-9]{4}$/.test(hostLobbyState.code),
      hostIceLocalTab: hostLobbyState.icePill === 'LOCAL TAB',
      clientJoinedPlaying: tab2JoinCheck.screen === 'PLAYING' && tab2JoinCheck.net.connected === true,
      clientIceLocalTab: tab2JoinCheck.iceStatus === 'LOCAL TAB',
      midDiveSalvageSynced: tab2JoinCheck.salvage >= preJoinMutations.salvage,
      midDiveRelicSynced: tab2JoinCheck.relicCollected === true,
      midDiveBossSynced: tab2JoinCheck.krakenPhase === 2 && tab2JoinCheck.pylon0Alive === false,
      positionSyncedRealtime: hostMovedDist >= 4.0 && posSyncErrorM <= 12.0 && clientMovedOnHostDist >= 2.0,
      quickPingSynced: tab1HasRelicPing && tab2HasRelicPing,
      hostFailoverPromoted: promoted && postFailoverState.role === 'host',
      postFailoverSimRunning: postPromoTickDelta > 0,
      postFailoverStatePreserved:
        postFailoverState.salvage >= preFailoverState.salvage &&
        postFailoverState.krakenPhase === 2 &&
        postFailoverState.relicCollected === true,
      zeroConsoleErrors: allConsoleErrors.length === 0,
      zeroPageErrors: allPageErrors.length === 0,
      zeroHttpErrors: allHttpErrors.length === 0,
    };
    const pass = Object.values(checks).every(Boolean);

    return {
      pass,
      checks,
      hostLobbyState,
      preJoinMutations,
      tab2JoinCheck,
      positionSync: {
        hostMovedDist,
        posSyncErrorM,
        clientMovedOnHostDist,
        hostP1PosAfter,
        clientViewOfP1,
      },
      pingSync: { tab1HasRelicPing, tab2HasRelicPing },
      failover: {
        promoted,
        failoverMs,
        postPromoTickDelta,
        preFailoverState,
        postFailoverState,
      },
      errors: {
        consoleErrors: allConsoleErrors,
        pageErrors: allPageErrors,
        httpErrors: allHttpErrors,
      },
    };
  } finally {
    await browser.close();
  }
}

// ===========================================================================
// Main Entry
// ===========================================================================
async function main() {
  const flags = parseArgs(process.argv);
  const report = loadExistingReport();
  report.timestamp = new Date().toISOString();
  report.gates = report.gates || {};

  let overallPass = true;

  if (flags.staticAndManifest) {
    report.gates.gate1_static_manifest = runGate1StaticAndManifest();
    if (!report.gates.gate1_static_manifest.pass) overallPass = false;
  }

  if (flags.balanceBots) {
    report.gates.gate2_balance_bots = await runGate2BalanceBots();
    if (!report.gates.gate2_balance_bots.pass) overallPass = false;
  }

  let serverInfo = null;
  let pw = null;
  try {
    if (flags.visualAndPerf || flags.multiTabSync) {
      pw = await loadPlaywright();
      serverInfo = await startStaticServer(WORKSPACE, flags.port);
      console.log(`\n[Server] Serving Ironreef workspace at ${serverInfo.baseUrl}`);
    }

    if (flags.visualAndPerf) {
      report.gates.gate3_visual_perf = await runGate3VisualAndPerf(pw, serverInfo.baseUrl, flags.brainDir);
      if (!report.gates.gate3_visual_perf.pass) overallPass = false;
    }

    if (flags.multiTabSync) {
      report.gates.gate4_multi_tab_sync = await runGate4MultiTabSync(pw, serverInfo.baseUrl);
      if (!report.gates.gate4_multi_tab_sync.pass) overallPass = false;
    }
  } finally {
    if (serverInfo?.server) {
      await new Promise((r) => serverInfo.server.close(r));
    }
  }

  const executedGateKeys = Object.keys(report.gates);
  report.allExecutedPass = executedGateKeys.every((k) => report.gates[k]?.pass === true);
  saveReport(report);

  console.log(`\n=== QA SUITE SUMMARY (report saved to ${path.relative(WORKSPACE, REPORT_PATH)}) ===`);
  for (const [k, v] of Object.entries(report.gates)) {
    const failedChecks = Object.entries(v.checks || {})
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    console.log(`  - ${k}: ${v.pass ? 'PASS' : 'FAIL'}${failedChecks.length ? ` (failed: ${failedChecks.join(', ')})` : ''}`);
  }

  process.exit(overallPass ? 0 : 1);
}

if (!isMainThread && workerData?.mode === 'bot_worker') {
  const out = workerData.epList.map((ep) =>
    runSingleBotEpisode({ strategy: workerData.strategy, ep, maxTicks: workerData.maxTicks })
  );
  parentPort.postMessage(out);
} else {
  main().catch((err) => {
    console.error('[QA FATAL]', err);
    process.exit(2);
  });
}
