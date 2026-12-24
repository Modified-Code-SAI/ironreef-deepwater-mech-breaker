// Ironreef v16.0: Visual Interactive 3-Branch SVG Node-Graph Skill Tree (<= 350 LOC).
// Zero paragraph walls, zero blur compositing, incremental updateNodeStates() without DOM teardown.

import { V13_SKILL_TREE_NODES, computeV13CareerLevel, getAvailableSkillPoints } from '../sim/v13_skill_tree_and_loot.mjs';
import { svgIcon } from './v16_svg_icons.mjs';

export const V16_SKILL_GRAPH_STYLE_ID = 'ironreef-v16-skill-graph-styles';

const BRANCHES = Object.freeze([
  { id: 'vanguard', title: 'VANGUARD', sub: 'OFFENSE · CRIT', color: '#F59E0B', icon: 'vanguard' },
  { id: 'bastion', title: 'BASTION', sub: 'ARMOR · DEPTH', color: '#22D3EE', icon: 'bastion' },
  { id: 'phantom', title: 'PHANTOM', sub: 'MOBILITY · LOOT', color: '#A78BFA', icon: 'phantom' },
]);

// Non-crossing DAG layout inside each 300x360 branch graph (x: 52|150|248, y: 40..318)
const NODE_META = Object.freeze({
  van_1_bore:   { x: 150, y: 40,  short: 'BORE+',     icon: 'cannon',    pills: ['+5% DMG/RK'] },
  van_2_cool:   { x: 52,  y: 40,  short: 'CRYO',      icon: 'cooling',   pills: ['+8% COOL/RK'] },
  van_3_crit:   { x: 248, y: 112, short: 'ARC SHOT',  icon: 'lightning', pills: ['+7% CRIT', 'ARC CHAIN'] },
  van_4_heat:   { x: 52,  y: 132, short: 'SIPHON',    icon: 'cooling',   pills: ['-7% HEAT/RK'] },
  van_5_stag:   { x: 150, y: 132, short: 'STAGGER',   icon: 'vanguard',  pills: ['+7% STAGGER/RK'] },
  van_6_ord:    { x: 248, y: 204, short: 'TRI-FAN',   icon: 'torpedo',   pills: ['+10% ORD', '+2 SALVO'] },
  van_7_vent:   { x: 52,  y: 226, short: 'VENT+',     icon: 'repair',    pills: ['+16 CAP ON VENT'] },
  van_8_exec:   { x: 150, y: 226, short: 'EXECUTE',   icon: 'cannon',    pills: ['+14% RIP DMG'] },
  van_9_od:     { x: 248, y: 294, short: 'SURGE+',    icon: 'lightning', pills: ['+1.5S OVERDRIVE'] },
  van_10_apex:  { x: 150, y: 318, short: 'TITAN',     icon: 'crown',     pills: ['+18% DMG', '+20% STG'] },

  bas_1_plate:  { x: 150, y: 40,  short: 'TI-RIBS',   icon: 'shield',    pills: ['+75 HP/RK'] },
  bas_2_armor:  { x: 52,  y: 40,  short: 'REACTIVE',  icon: 'bastion',   pills: ['+18 ARMOR/RK'] },
  bas_3_depth:  { x: 248, y: 112, short: 'SEALS+',    icon: 'depth',     pills: ['+65M DEPTH/RK'] },
  bas_4_parry:  { x: 52,  y: 132, short: 'PARRY+',    icon: 'parry',     pills: ['16M SHOCK', '+55 HP'] },
  bas_5_anchor: { x: 150, y: 132, short: 'ANCHOR',    icon: 'shield',    pills: ['+8% LOCK DMG'] },
  bas_6_haz:    { x: 248, y: 204, short: 'BRINE',     icon: 'depth',     pills: ['-18% HAZ DPS'] },
  bas_7_siph:   { x: 52,  y: 226, short: 'LEECH',     icon: 'repair',    pills: ['+65 HP ON RIP'] },
  bas_8_shld:   { x: 150, y: 226, short: 'BULWARK',   icon: 'bastion',   pills: ['+110 OD SHIELD'] },
  bas_9_regen:  { x: 248, y: 294, short: 'NANOWELD',  icon: 'repair',    pills: ['+6 HP/S REGEN'] },
  bas_10_apex:  { x: 150, y: 318, short: 'IRONCLAD',  icon: 'crown',     pills: ['+260 HP', '+120M DEPTH'] },

  pha_1_jets:   { x: 150, y: 40,  short: 'SLIPJET',   icon: 'thruster',  pills: ['+5% SPEED/RK'] },
  pha_2_cap:    { x: 52,  y: 40,  short: 'CAP CORE',  icon: 'lightning', pills: ['+12 CAP', '+2.5 REGEN'] },
  pha_3_sonar:  { x: 248, y: 112, short: 'SONAR+',    icon: 'sonar',     pills: ['+15% SONAR', '+15M LOCK'] },
  pha_4_mag:    { x: 52,  y: 132, short: 'MAGNET',    icon: 'magnet',    pills: ['+10M PULL', '+10% CR'] },
  pha_5_graze:  { x: 150, y: 132, short: 'PHASE',     icon: 'phantom',   pills: ['+20% CRIT', '+8% XP'] },
  pha_6_luck:   { x: 248, y: 204, short: 'PROSPECT',  icon: 'crystal',   pills: ['+14% RARITY/RK'] },
  pha_7_hook:   { x: 52,  y: 226, short: 'SLING',     icon: 'magnet',    pills: ['+12% RIP CR'] },
  pha_8_crit:   { x: 150, y: 226, short: 'PREDATOR',  icon: 'crosshair', pills: ['+11% CRIT DMG'] },
  pha_9_alloy:  { x: 248, y: 294, short: 'ALLOY+',    icon: 'alloy',     pills: ['+25% ALLOY/RK'] },
  pha_10_apex:  { x: 150, y: 318, short: 'PHANTOM',   icon: 'crown',     pills: ['+16% SPD', '+25% LOOT'] },
});

const SKILL_GRAPH_CSS = `
.ir-v16-sg-wrap { display:flex; flex-direction:column; gap:10px; width:100%; height:100%; min-height:0; font-variant-numeric:tabular-nums; }
.ir-v16-sg-hdr { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 14px; background:rgba(10,16,21,0.94); border:1px solid rgba(34,211,238,0.34); border-left:3px solid #F59E0B; flex-wrap:wrap; }
.ir-v16-sg-grid { flex:1; min-height:0; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; overflow-y:auto; padding-right:4px; }
.ir-v16-sg-col { position:relative; display:flex; flex-direction:column; background:linear-gradient(180deg,rgba(17,27,36,0.92),rgba(10,16,21,0.96)); border:1px solid rgba(143,167,181,0.28); border-top:3px solid var(--br-col); padding:8px 10px 10px; min-height:412px; }
.ir-v16-sg-colhead { display:flex; align-items:center; justify-content:space-between; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:800; letter-spacing:0.08em; color:var(--br-col); padding-bottom:6px; border-bottom:1px solid rgba(143,167,181,0.22); }
.ir-v16-sg-stage { position:relative; width:100%; max-width:300px; height:366px; margin:4px auto 0; flex-shrink:0; }
.ir-v16-sg-svg { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; }
.ir-v16-sg-line { fill:none; stroke:rgba(143,167,181,0.62); stroke-width:2.4; stroke-dasharray:5 4; transition:stroke 180ms ease,stroke-dashoffset 180ms ease; }
.ir-v16-sg-line[data-ready="true"] { stroke:var(--br-col); stroke-opacity:0.72; stroke-dasharray:6 3; }
.ir-v16-sg-line[data-lit="true"] { stroke:var(--br-col); stroke-width:3; stroke-dasharray:none; filter:drop-shadow(0 0 6px var(--br-col)); }
.ir-v16-sg-node { position:absolute; transform:translate(-50%,-50%); display:flex; flex-direction:column; align-items:center; gap:3px; background:transparent; border:none; padding:0; cursor:pointer; color:#E6F0F5; }
.ir-v16-sg-box { position:relative; width:52px; height:52px; display:flex; align-items:center; justify-content:center; background:#0A1015; border:2px solid #8FA7B5; color:#8FA7B5; clip-path:polygon(10px 0%,100% 0%,100% calc(100% - 10px),calc(100% - 10px) 100%,0% 100%,0% 10px); transition:transform 140ms ease,border-color 140ms ease,box-shadow 140ms ease; }
.ir-v16-sg-node[data-keystone="true"] .ir-v16-sg-box { width:56px; height:56px; clip-path:polygon(30% 0%,70% 0%,100% 30%,100% 70%,70% 100%,30% 100%,0% 70%,0% 30%); }
.ir-v16-sg-node[data-state="locked_unreachable"] .ir-v16-sg-box { border-style:dashed; opacity:0.62; }
.ir-v16-sg-node[data-state="locked_reachable"] .ir-v16-sg-box { border-color:#8FA7B5; color:#E6F0F5; opacity:0.88; }
.ir-v16-sg-node[data-state="unlockable"] .ir-v16-sg-box { border-color:var(--br-col); color:#F2EFE9; background:#111B24; animation:irV16NodePulse 1.6s ease-in-out infinite; }
.ir-v16-sg-node[data-state="active"] .ir-v16-sg-box { border-color:var(--br-col); color:var(--br-col); background:rgba(17,27,36,0.96); box-shadow:inset 0 0 12px rgba(34,211,238,0.18),0 0 12px rgba(245,158,11,0.22); }
.ir-v16-sg-node[data-state="maxed"] .ir-v16-sg-box { border-color:var(--br-col); color:#F2EFE9; background:rgba(24,38,52,0.98); box-shadow:inset 0 0 0 3px #0A1015,inset 0 0 0 4.5px var(--br-col),0 0 14px var(--br-col); }
.ir-v16-sg-node[data-selected="true"] .ir-v16-sg-box,.ir-v16-sg-node:hover .ir-v16-sg-box,.ir-v16-sg-node:focus-visible .ir-v16-sg-box { transform:scale(1.08); outline:2px solid #FDE68A; outline-offset:2px; }
@keyframes irV16NodePulse { 0%,100% { box-shadow:0 0 6px rgba(245,158,11,0.28); } 50% { box-shadow:0 0 16px var(--br-col); } }
.ir-v16-sg-lock { position:absolute; top:2px; right:3px; color:#FDE68A; display:none; }
.ir-v16-sg-node[data-state="locked_unreachable"] .ir-v16-sg-lock { display:flex; }
.ir-v16-sg-pips { display:flex; gap:3px; }
.ir-v16-sg-pip { width:7px; height:4px; background:rgba(143,167,181,0.34); border:1px solid rgba(143,167,181,0.52); }
.ir-v16-sg-pip[data-on="true"] { background:var(--br-col); border-color:#F2EFE9; }
.ir-v16-sg-lbl { font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; letter-spacing:0.01em; color:#E6F0F5; white-space:nowrap; max-width:98px; overflow:hidden; text-overflow:ellipsis; text-align:center; }
.ir-v16-sg-insp { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 14px; background:rgba(10,16,21,0.96); border:1px solid rgba(34,211,238,0.42); border-left:3px solid #22D3EE; min-height:56px; flex-wrap:wrap; }
.ir-v16-sg-pills { display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
.ir-v16-sg-pill { padding:2px 8px; background:#111B24; border:1px solid rgba(103,232,249,0.45); color:#67E8F9; font-family:'Orbitron',sans-serif; font-size:12px; font-weight:700; }
.ir-v16-sg-req { font-size:12px; color:#FDE68A; font-weight:700; }
`;

function injectStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  let s = document.getElementById(V16_SKILL_GRAPH_STYLE_ID);
  if (!s) { s = document.createElement('style'); s.id = V16_SKILL_GRAPH_STYLE_ID; document.head.appendChild(s); }
  s.textContent = SKILL_GRAPH_CSS;
}

function resolveNodeState(node, ranks, availablePts) {
  const rk = Math.floor(Number(ranks[node.id]) || 0);
  const reqOk = !node.req || Math.floor(Number(ranks[node.req]) || 0) >= 1;
  if (rk >= node.maxRank) return 'maxed';
  if (rk > 0) return 'active';
  if (!reqOk) return 'locked_unreachable';
  return availablePts > 0 ? 'unlockable' : 'locked_reachable';
}

function buildSplinePath(x1, y1, x2, y2) {
  const my = (y1 + y2) * 0.5;
  return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
}

export function buildV16SkillGraphHtml(snap = {}, selectedNodeId = 'van_1_bore') {
  injectStyle();
  const sk = snap.v13Skills || {};
  const rew = snap.v12Rewards || {};
  const ranks = sk.skillRanks || {};
  const career = computeV13CareerLevel(rew.pilotXp || 0);
  const pts = getAvailableSkillPoints(sk, rew.pilotXp || 0);
  const nodeById = Object.fromEntries(V13_SKILL_TREE_NODES.map((n) => [n.id, n]));

  const colsHtml = BRANCHES.map((br) => {
    const nodes = V13_SKILL_TREE_NODES.filter((n) => n.branch === br.id);
    const linesSvg = nodes.filter((n) => n.req && NODE_META[n.req] && NODE_META[n.id]).map((n) => {
      const p0 = NODE_META[n.req], p1 = NODE_META[n.id];
      const reqRank = Math.floor(Number(ranks[n.req]) || 0);
      const curRank = Math.floor(Number(ranks[n.id]) || 0);
      return `<path class="ir-v16-sg-line" data-conduit="${n.id}" data-req="${n.req}" data-ready="${reqRank > 0}" data-lit="${reqRank > 0 && curRank > 0}" d="${buildSplinePath(p0.x, p0.y, p1.x, p1.y)}"/>`;
    }).join('');

    const nodesHtml = nodes.map((n) => {
      const m = NODE_META[n.id] || { x: 150, y: 40, short: n.label, icon: br.icon, pills: [] };
      const rk = Math.floor(Number(ranks[n.id]) || 0);
      const st = resolveNodeState(n, ranks, pts.available);
      const isKey = n.tier === 4;
      const pips = Array.from({ length: n.maxRank }, (_, i) => `<span class="ir-v16-sg-pip" data-on="${i < rk}"></span>`).join('');
      return `<button class="ir-v16-sg-node" type="button" data-skill-node="${n.id}" data-branch="${br.id}" data-state="${st}" data-rank="${rk}" data-max="${n.maxRank}" data-keystone="${isKey}" data-selected="${selectedNodeId === n.id}" style="left:${(m.x / 300) * 100}%;top:${(m.y / 366) * 100}%;" aria-label="${n.label} Rank ${rk} of ${n.maxRank}">
        <span class="ir-v16-sg-box">${svgIcon(m.icon, 22)}<span class="ir-v16-sg-lock">${svgIcon('lock', 12)}</span></span>
        <span class="ir-v16-sg-pips">${pips}</span>
        <span class="ir-v16-sg-lbl">${m.short}</span>
      </button>`;
    }).join('');

    return `<div class="ir-v16-sg-col" style="--br-col:${br.color};">
      <div class="ir-v16-sg-colhead"><span style="display:inline-flex;align-items:center;gap:6px;">${svgIcon(br.icon, 16)} ${br.title}</span><span style="color:#E6F0F5;">${br.sub}</span></div>
      <div class="ir-v16-sg-stage"><svg class="ir-v16-sg-svg" viewBox="0 0 300 366" preserveAspectRatio="none">${linesSvg}</svg>${nodesHtml}</div>
    </div>`;
  }).join('');

  const selNode = nodeById[selectedNodeId] || V13_SKILL_TREE_NODES[0];
  const inspHtml = formatInspectorHtml(selNode, ranks, pts.available, nodeById);

  return `<div class="ir-v16-sg-wrap" data-selected-node="${selNode.id}">
    <div class="ir-v16-sg-hdr">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <span style="font-family:'Orbitron',sans-serif;font-size:13px;font-weight:800;color:#FDE68A;">CAREER LV ${career.level}${career.paragon > 0 ? ` +P${career.paragon}` : ''}</span>
        <span id="ir-v16-pts-readout" style="font-family:'Orbitron',sans-serif;font-size:13px;font-weight:800;color:#67E8F9;">AVAILABLE POINTS: ${pts.available} (${pts.spent}/${pts.earned} SPENT)</span>
      </div>
      <button class="ir-v8-bell-btn" id="ir-v16-respec-btn" data-respec-skills="true" ${pts.spent > 0 ? '' : 'disabled'} type="button">FREE RESPEC</button>
    </div>
    <div class="ir-v16-sg-grid">${colsHtml}</div>
    <div class="ir-v16-sg-insp" id="ir-v16-skill-inspector">${inspHtml}</div>
  </div>`;
}

function formatInspectorHtml(node, ranks, availablePts, nodeById) {
  const m = NODE_META[node.id] || { pills: [node.desc] };
  const rk = Math.floor(Number(ranks[node.id]) || 0);
  const st = resolveNodeState(node, ranks, availablePts);
  const reqNode = node.req ? nodeById[node.req] : null;
  const reqMet = !reqNode || Math.floor(Number(ranks[reqNode.id]) || 0) >= 1;
  const reqLine = reqNode ? `NEEDS: ${(NODE_META[reqNode.id]?.short || reqNode.label).toUpperCase()} (${reqMet ? 'READY' : 'LOCKED'})` : 'ROOT NODE';
  const pills = (m.pills || []).map((p) => `<span class="ir-v16-sg-pill">${p}</span>`).join('');
  const btnText = st === 'maxed' ? 'MAXED' : st === 'unlockable' ? `UNLOCK (${rk}/${node.maxRank})` : st === 'active' ? (availablePts > 0 ? `UPGRADE (${rk}/${node.maxRank})` : `NEED 1 PT (${rk}/${node.maxRank})`) : reqMet ? 'NEED 1 PT' : 'PREREQ LOCKED';
  const canUnlock = (st === 'unlockable' || (st === 'active' && availablePts > 0)) && rk < node.maxRank;
  return `<div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
      <strong style="font-family:'Orbitron',sans-serif;font-size:13px;color:#F2EFE9;">T${node.tier} · ${node.label.toUpperCase()}</strong>
      <span class="ir-v16-sg-req">${reqLine}</span>
    </div>
    <div class="ir-v16-sg-pills">${pills}<span style="font-size:12px;color:#E6F0F5;">${node.desc}</span></div>
  </div>
  <button class="ir-v8-bell-btn" type="button" data-inspector-unlock="${node.id}" ${canUnlock ? '' : 'disabled'} style="flex-shrink:0;padding:7px 14px;">${btnText}</button>`;
}

export function updateNodeStates(containerEl, snap = {}, selectedNodeId = null) {
  if (!containerEl) return;
  const wrap = containerEl.querySelector('.ir-v16-sg-wrap');
  if (!wrap) return;
  const sk = snap.v13Skills || {};
  const rew = snap.v12Rewards || {};
  const ranks = sk.skillRanks || {};
  const pts = getAvailableSkillPoints(sk, rew.pilotXp || 0);
  const nodeById = Object.fromEntries(V13_SKILL_TREE_NODES.map((n) => [n.id, n]));
  const selId = selectedNodeId || wrap.dataset.selectedNode || 'van_1_bore';
  wrap.dataset.selectedNode = selId;

  const ptsEl = wrap.querySelector('#ir-v16-pts-readout');
  if (ptsEl) ptsEl.textContent = `AVAILABLE POINTS: ${pts.available} (${pts.spent}/${pts.earned} SPENT)`;
  const respecBtn = wrap.querySelector('#ir-v16-respec-btn');
  if (respecBtn) respecBtn.disabled = pts.spent <= 0;

  for (const btn of wrap.querySelectorAll('[data-skill-node]')) {
    const n = nodeById[btn.dataset.skillNode];
    if (!n) continue;
    const rk = Math.floor(Number(ranks[n.id]) || 0);
    const st = resolveNodeState(n, ranks, pts.available);
    btn.dataset.state = st;
    btn.dataset.rank = String(rk);
    btn.dataset.selected = String(n.id === selId);
    btn.setAttribute('aria-label', `${n.label} Rank ${rk} of ${n.maxRank}`);
    const pips = btn.querySelectorAll('.ir-v16-sg-pip');
    for (let i = 0; i < pips.length; i++) pips[i].dataset.on = String(i < rk);
  }
  for (const line of wrap.querySelectorAll('[data-conduit]')) {
    const reqRank = Math.floor(Number(ranks[line.dataset.req]) || 0);
    const curRank = Math.floor(Number(ranks[line.dataset.conduit]) || 0);
    line.dataset.ready = String(reqRank > 0);
    line.dataset.lit = String(reqRank > 0 && curRank > 0);
  }
  const insp = wrap.querySelector('#ir-v16-skill-inspector');
  const selNode = nodeById[selId];
  if (insp && selNode) insp.innerHTML = formatInspectorHtml(selNode, ranks, pts.available, nodeById);
}

export function bindV16SkillGraphEvents(containerEl, handlers = {}, getSnap = () => ({})) {
  if (!containerEl) return;
  const wrap = containerEl.querySelector('.ir-v16-sg-wrap');
  if (!wrap) return;
  const nodeById = Object.fromEntries(V13_SKILL_TREE_NODES.map((n) => [n.id, n]));

  const selectNode = (nid) => {
    if (!nodeById[nid]) return;
    updateNodeStates(containerEl, getSnap(), nid);
  };

  for (const btn of wrap.querySelectorAll('[data-skill-node]')) {
    const nid = btn.dataset.skillNode;
    btn.addEventListener('pointerenter', () => selectNode(nid));
    btn.addEventListener('focus', () => selectNode(nid));
    btn.addEventListener('click', () => {
      const state = btn.dataset.state;
      if (state === 'unlockable' || state === 'active') handlers.onAllocateSkill?.(nid);
      updateNodeStates(containerEl, getSnap(), nid);
    });
  }
  wrap.addEventListener('click', (ev) => {
    const unl = ev.target?.closest?.('[data-inspector-unlock]');
    if (unl && !unl.disabled) {
      const nid = unl.dataset.inspectorUnlock;
      handlers.onAllocateSkill?.(nid);
      updateNodeStates(containerEl, getSnap(), nid);
    }
  });
  wrap.querySelector('[data-respec-skills]')?.addEventListener('click', () => {
    handlers.onRespecSkills?.();
    updateNodeStates(containerEl, getSnap(), wrap.dataset.selectedNode);
  });
}
