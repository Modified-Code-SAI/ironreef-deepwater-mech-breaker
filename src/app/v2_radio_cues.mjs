// Ironreef v4.0: Radio Narrative Script Cues & Lookup Tables (<= 160 LOC).

export const VANE = Object.freeze({ speaker: 'HANDLER VANE', callsign: 'VALKYRIE-ACTUAL' });
export const HADAL = Object.freeze({ speaker: 'CARTEL CHANNEL', callsign: 'HADAL INTERCEPT' });

export const LANDMARK_SCRIPTS = Object.freeze({
  kelp_cathedral: { ...VANE, tone: 'pelagic', priority: 72, dur: 3.6, text: 'Kelp Cathedral Arch ahead.' },
  dreadnought_reactor: { ...VANE, tone: 'pelagic', priority: 78, dur: 3.6, text: 'Dreadnought Reactor Bay breached.' },
  caldera_ring: { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'Abyssal Citadel. Deep drop ahead.' },
});

export const SOS_BEACON_SCRIPTS = Object.freeze([
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-01: Valkyrie tether sheared.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 3.8, text: 'SOS-02: Cartel salvage claim.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-03: Kelp acoustic shadow.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'SOS-04: KRAKEN-CORE rogue AI.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 3.8, text: 'SOS-05: 6x relics on rim.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-06: Thermocline shear ahead.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'SOS-07: Project Charybdis awake.' },
  { ...HADAL, tone: 'hadal', priority: 85, dur: 3.8, text: 'SOS-08: Winch tracked. Closing.' },
]);

export const KRAKEN_SCRIPTS = Object.freeze({
  1: { ...VANE, tone: 'alert', priority: 94, dur: 3.8, text: 'KRAKEN-CORE awake. Break pylons.' },
  2: { ...VANE, tone: 'alert', priority: 95, dur: 3.8, text: 'Containment Grid. Dodge crimson.' },
  3: { ...HADAL, tone: 'hadal', priority: 96, dur: 3.8, text: 'Core exposed. Burn it.' },
});

export const CAMPAIGN_STAGE_SCRIPTS = Object.freeze({
  op_1_sunlit_shelf: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Ping [Q]. Scan Beacon.' },
    { ...VANE, tone: 'pelagic', priority: 86, dur: 3.8, text: 'Decrypt two vaults/SOS logs.' },
    { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Cartel Interceptor at Kelp.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Alpha extraction ready.' },
  ]),
  op_2_dreadnought_purge: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Graveyard Purge. Scan SOS.' },
    { ...HADAL, tone: 'hadal', priority: 86, dur: 3.8, text: 'Reactor mined. Clear clusters.' },
    { ...VANE, tone: 'alert', priority: 92, dur: 3.8, text: 'Kraken-Core surging. Break pylons.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Bravo extraction ready.' },
  ]),
  op_3_charybdis_abyss: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Charybdis active. Descend -250m.' },
    { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Vault breached. Ambush inbound.' },
    { ...VANE, tone: 'alert', priority: 93, dur: 4.0, text: 'Charybdis awake. Break nodes.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Apex extraction unlocked.' },
  ]),
  op_4_apex_boss_raid: Object.freeze([
    { ...VANE, tone: 'alert', priority: 88, dur: 3.6, text: 'Hadal Showdown. Break Kraken.' },
    { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Kraken down. Charybdis rising.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 3.8, text: 'Secure Hadal Relic now.' },
    { ...VANE, tone: 'pelagic', priority: 92, dur: 4.0, text: 'Apex Dive-Bell extraction ready.' },
  ]),
});

const CHAPTER_OP_ALIASES = Object.freeze({
  op_1_sunlit_shelf: 'op_1_sunlit_shelf',
  ch1_reef_reclamation: 'op_1_sunlit_shelf',
  op_2_dreadnought_purge: 'op_2_dreadnought_purge',
  ch2_graveyard_purge: 'op_2_dreadnought_purge',
  op_3_charybdis_abyss: 'op_3_charybdis_abyss',
  ch3_project_charybdis: 'op_3_charybdis_abyss',
  op_4_apex_boss_raid: 'op_4_apex_boss_raid',
  ch4_hadal_showdown: 'op_4_apex_boss_raid',
});

export function resolveCampaignOpKey(evt) {
  const candidates = [evt?.opId, evt?.operationId, evt?.chapterId];
  for (let i = 0; i < candidates.length; i++) {
    const k = String(candidates[i] || '').trim().toLowerCase();
    if (k && CHAPTER_OP_ALIASES[k]) return CHAPTER_OP_ALIASES[k];
  }
  return 'op_1_sunlit_shelf';
}

export const CAMPAIGN_STORY_BEATS = Object.freeze({
  beat_ch1_intro: { ...VANE, tone: 'pelagic', priority: 84, dur: 3.4, text: 'Ping [Q]. Scan Beacon.' },
  beat_ch1_survey_scanned: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Survey logged. Vaults marked.' },
  beat_ch1_decrypt: { ...VANE, tone: 'pelagic', priority: 86, dur: 3.8, text: 'Decrypt two vaults/SOS logs.' },
  beat_ch1_contact: { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Cartel Interceptor at Kelp.' },
  beat_ch1_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Alpha extraction ready.' },
  beat_ch2_intro: { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Graveyard Purge. Scan SOS.' },
  beat_ch2_clusters: { ...HADAL, tone: 'hadal', priority: 86, dur: 3.8, text: 'Reactor mined. Clear clusters.' },
  beat_ch2_kraken: { ...VANE, tone: 'alert', priority: 92, dur: 3.8, text: 'Kraken-Core surging. Break pylons.' },
  beat_ch2_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Bravo extraction ready.' },
  beat_ch3_intro: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Charybdis active. Upgrade suit.' },
  beat_ch3_signal_scanned: { ...VANE, tone: 'alert', priority: 88, dur: 3.8, text: 'Abyssal signal locked below.' },
  beat_ch3_vault: { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Vault breached. Ambush inbound.' },
  beat_ch3_boss: { ...VANE, tone: 'alert', priority: 93, dur: 4.0, text: 'Charybdis awake. Break nodes.' },
  beat_ch3_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Apex extraction unlocked.' },
  beat_ch4_intro: { ...VANE, tone: 'alert', priority: 88, dur: 3.6, text: 'Hadal Showdown. Break Kraken.' },
  beat_ch4_charybdis: { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Kraken down. Charybdis rising.' },
  beat_ch4_relic: { ...VANE, tone: 'pelagic', priority: 90, dur: 3.8, text: 'Secure Hadal Relic now.' },
  beat_ch4_extract: { ...VANE, tone: 'pelagic', priority: 92, dur: 4.0, text: 'Apex Dive-Bell extraction ready.' },
  armada_signal: { ...VANE, tone: 'pelagic', priority: 83, dur: 3.6, text: 'Valkyrie burst beneath Kelp.' },
  cartel_jam: { ...HADAL, tone: 'hadal', priority: 85, dur: 3.6, text: 'Cartel overriding Pelagic buoys.' },
  kelp_mystery: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Valkyrie tether was severed.' },
  dreadnought_ai: { ...VANE, tone: 'alert', priority: 87, dur: 3.6, text: 'Kraken-Core sealed the graveyard.' },
  charybdis_origin: { ...VANE, tone: 'alert', priority: 89, dur: 3.8, text: 'Charybdis bio-reactor splice confirmed.' },
  hadal_truth: { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Dive-Bell hot. Move now.' },
});

export const DIRECT_EVENT_SCRIPTS = Object.freeze({
  leviathan_vortex: { key: 'charybdis_vortex', ...VANE, tone: 'alert', priority: 92, durationSec: 3.6, cooldownSec: 24, text: 'Maelstrom pull! Mag-Lock now.' },
  leviathan_node_break: { key: 'charybdis_node', ...VANE, tone: 'pelagic', priority: 80, durationSec: 3.4, cooldownSec: 18, text: 'Carapace node shattered.' },
  leviathan_phase_3: { key: 'charybdis_phase_3', ...VANE, tone: 'alert', priority: 95, durationSec: 3.8, once: true, text: 'Charybdis enraged. Finish core.' },
  brine_damage: { key: 'warn_brine', ...VANE, tone: 'alert', priority: 76, durationSec: 3.4, cooldownSec: 25, localOnly: true, text: 'Brine hazard. Ascend now.' },
  thermocline_enter: { key: 'warn_thermocline', ...VANE, tone: 'pelagic', priority: 66, durationSec: 3.4, cooldownSec: 28, localOnly: true, text: 'Thermocline shear. Mag-Lock.' },
  extraction_complete: { key: 'extraction_done', ...VANE, tone: 'pelagic', priority: 84, durationSec: 3.6, cooldownSec: 20, text: 'Salvage banked at 1.25x.' },
  augment_draft_ready: { key: 'augment_ready_intro', ...VANE, tone: 'pelagic', priority: 58, durationSec: 3.4, once: true, localOnly: true, text: 'Field Augment draft ready.' },
  vault_ambush: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 3.6, cooldownSec: 36, text: 'Cartel interceptors inbound.' },
  threat_escalated: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 3.6, cooldownSec: 36, text: 'Cartel threat escalated.' },
});
