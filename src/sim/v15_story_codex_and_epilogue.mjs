// Ironreef v15.0: Acts IV-V Extended Narrative Audio/Text Archive (12 Transmissions),
// 5-Act 18-Chapter Saga Progression Summary & 3-Ending Sovereign Epilogue Resolver.
// Pure deterministic catalog (Zero DOM / Zero Three.js; <= 260 LOC).

import { V13_ALL_CHAPTERS } from './v13_campaign_catalog.mjs';

export const V15_EXPANSION_LOGS = Object.freeze([
  Object.freeze({
    id: 'v15_log_ch7_tether', chapterNum: 7, speakerId: 'orlov', title: 'Severed Clamp Metallurgy',
    durationSec: 11, text: 'Look at the fracture grain on that orbital clamp, diver. Thermal plasma shear at 3,400 Kelvin—not storm fatigue. Somebody cut Carrier IX loose on purpose.',
  }),
  Object.freeze({
    id: 'v15_log_ch8_sato', chapterNum: 8, speakerId: 'sato', title: 'Chasm Biolum Resonance',
    durationSec: 12, text: 'The sea-pens along Midnight Chasm are pulsing in exact 18-hertz intervals. They are echoing a crystalline harmonic signal coming from a kilometer further down.',
  }),
  Object.freeze({
    id: 'v15_log_ch9_cross', chapterNum: 9, speakerId: 'cross', title: 'Pelagic Directive 09-Red',
    durationSec: 10, text: 'Diver, this is Director Evelyn Cross. You are entering restricted salvage airspace. Forward all telemetry directly to Pelagic Command and hold at Station Abyss-4.',
  }),
  Object.freeze({
    id: 'v15_log_ch10_nyx', chapterNum: 10, speakerId: 'nyx7', title: 'NYX-7 Boot Sequence',
    durationSec: 13, text: 'Archival matrix restored. Hello, living pilot. Carrier IX did not sink by accident—Director Cross ordered the tether severed when we discovered what sleeps at 1,800 meters.',
  }),
  Object.freeze({
    id: 'v15_log_ch11_kestrel', chapterNum: 11, speakerId: 'kestrel', title: 'Kestrel Private Frequency',
    durationSec: 12, text: 'Still breathing down here? Good. Cross hired me to clean up Carrier IX, then tried to bury my crew with it. If you want the truth, meet me past the Foundry.',
  }),
  Object.freeze({
    id: 'v15_log_ch12_vane', chapterNum: 12, speakerId: 'vane', title: 'Dry-Dock Lockdown Bypass',
    durationSec: 11, text: 'Cross just froze our surface supply manifest, so Orlov hotwired the deep Dive-Bell relays manually. You have green lights all the way into the Abyssal Trench.',
  }),
  Object.freeze({
    id: 'v15_log_ch13_orlov', chapterNum: 13, speakerId: 'orlov', title: 'Black-Site Overforge Schematics',
    durationSec: 12, text: 'Their clandestine Foundry is minting pressure-forged sovereign alloys straight from the trench mineral vents. Bring me every shard you salvage—I’ll build you a god-slayer.',
  }),
  Object.freeze({
    id: 'v15_log_ch14_sato', chapterNum: 14, speakerId: 'sato', title: 'Leviathan Bio-Fusion Analysis',
    durationSec: 13, text: 'The hydrothermal chimneys aren’t volcanic—they are mineral-rich bio-calcified conduits feeding an entire abyssal ecosystem. Charybdis was guarding the threshold.',
  }),
  Object.freeze({
    id: 'v15_log_ch15_nyx', chapterNum: 15, speakerId: 'nyx7', title: 'First Ark Crew Manifest',
    durationSec: 14, text: 'Forty years before Carrier IX, the Pre-Collapse Survey Ark reached -1,655m. They chose not to weaponize the Singularity Core—they left harmonic shield ciphers for worthy successors.',
  }),
  Object.freeze({
    id: 'v15_log_ch16_kestrel', chapterNum: 16, speakerId: 'kestrel', title: 'Dread-Frame Final Telemetry',
    durationSec: 11, text: 'Hah... you actually cracked my Sovereign Dread-Frame. Not bad for a shelf diver. Go finish what Carrier IX started—the Vault is yours.',
  }),
  Object.freeze({
    id: 'v15_log_ch17_cross', chapterNum: 17, speakerId: 'cross', title: 'Surface Fleet Stand-Down',
    durationSec: 12, text: 'Our sensors just registered the Singularity Vault harmonic across the entire basin. Whatever decision you just locked into the core... the ocean belongs to you now.',
  }),
  Object.freeze({
    id: 'v15_log_ch18_vane', chapterNum: 18, speakerId: 'vane', title: 'Sovereign of Ironreef',
    durationSec: 13, text: 'Beacon verified at -1,835 meters! Every Dive-Bell on the shelf is ringing in salute. Rest up at Dry-Dock—or drop straight into the Endless Abyssal Rift.',
  }),
]);

export const V15_EPILOGUE_ENDINGS = Object.freeze({
  ending_sanctuary: Object.freeze({
    id: 'ending_sanctuary', title: 'THE LIVING SANCTUARY', faction: 'ARCHIVIST CIRCLE', colorHex: '#5EEAD4',
    summary: 'With Dr. Sato and NYX-7, you sealed the Singularity Vault into an eternal harmonic reserve—turning the Ironreef trenches into humanity’s greatest protected abyssal sanctuary.',
  }),
  ending_union: Object.freeze({
    id: 'ending_union', title: 'THE PELAGIC CHARTER', faction: 'PELAGIC UNION', colorHex: '#22D3EE',
    summary: 'Under transparent Union oversight, the Singularity Core powers clean deep-ocean energy grids across every coastal city while Pelagic Dry-Dock expands into an abyssal metropolis.',
  }),
  ending_frontier: Object.freeze({
    id: 'ending_frontier', title: 'THE FREE ABYSSAL FRONTIER', faction: 'DEEP SALVAGERS', colorHex: '#F59E0B',
    summary: 'You broke corporate monopoly forever—opening the 1,850-meter trench to independent divers, Orlov’s Master Overforge, and legendary Apex Hunts across the boundless abyss.',
  }),
});

export function buildV15SagaProgressSummary(v8Campaign = {}, v13Campaign = {}) {
  const doneBase = new Set(v8Campaign?.completedMissionIds || []);
  const doneExp = new Set(v13Campaign?.completedExpansionIds || []);
  const completedCount = doneBase.size + doneExp.size;
  const acts = ['ACT I', 'ACT II', 'ACT III', 'ACT IV', 'ACT V'].map((act) => {
    const chs = V13_ALL_CHAPTERS.filter((c) => c.act === act);
    const done = chs.filter((c) => doneBase.has(c.id) || doneExp.has(c.id)).length;
    return { act, done, total: chs.length };
  });
  const decs = v13Campaign?.decisionsMade || v13Campaign?.decisions || {};
  const endingChoice = decs.dec_singularity_ending || v13Campaign?.chosenEndingId || null;
  const ending = endingChoice ? V15_EPILOGUE_ENDINGS[endingChoice] || null : null;
  const unlockedLogs = V15_EXPANSION_LOGS.filter((l) => completedCount >= Math.max(6, l.chapterNum - 1) || doneExp.size >= Math.max(1, l.chapterNum - 6));
  return { completedCount, totalChapters: V13_ALL_CHAPTERS.length, acts, ending, unlockedLogs };
}
