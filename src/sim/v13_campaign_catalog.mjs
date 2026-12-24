// Ironreef v13.0: Sovereign Odyssey — Expanded 5-Act / 18-Chapter Story Catalog,
// 6-Character Cast, 8 Dive-Bells, 16 Deep-Ocean POIs (31 Total), 3 Factions,
// 7 Interactive Branching Story Decisions, 12 Faction Side Quests & 6 Named Apex Hunts.
// Pure deterministic data catalog (Zero DOM / Zero Three.js / Zero Math.random).

import { V8_CHARACTERS, V8_DIVE_BELLS, V8_STORY_MISSIONS, V8_WORLD_POIS } from './v8_campaign_data.mjs';

export const V13_EXTRA_CHARACTERS = Object.freeze({
  orlov: Object.freeze({
    id: 'orlov', name: 'CHIEF TAREK ORLOV', callsign: 'DRY-DOCK FORGE',
    role: 'Master Mechwright & Overforge Architect', voiceId: 'am_adam',
    portraitPath: './assets/portraits/char_orlov.png', accentHex: '#F97316',
  }),
  cross: Object.freeze({
    id: 'cross', name: 'DIRECTOR EVELYN CROSS', callsign: 'PELAGIC COMMAND',
    role: 'Executive Director, Pelagic Union Deep-Ops', voiceId: 'af_bella',
    portraitPath: './assets/portraits/char_cross.png', accentHex: '#A78BFA',
  }),
  nyx7: Object.freeze({
    id: 'nyx7', name: 'SIGNAL GHOST NYX-7', callsign: 'CARRIER IX CORE',
    role: 'Fractured Dreadnought Archival Intelligence', voiceId: 'af_sarah',
    portraitPath: './assets/portraits/char_nyx7.png', accentHex: '#38BDF8',
  }),
});

export const V13_ALL_CHARACTERS = Object.freeze({ ...V8_CHARACTERS, ...V13_EXTRA_CHARACTERS });

export const V13_FACTIONS = Object.freeze({
  pelagic_union: Object.freeze({
    id: 'pelagic_union', label: 'PELAGIC UNION', colorHex: '#22D3EE',
    desc: 'Surface salvage fleet valuing order, extraction quotas & armor discipline.',
    rankPerks: Object.freeze([
      'Rank 1: Union Telemetry Access',
      'Rank 2: +10% Salvage Credit payouts',
      'Rank 3: -15% Hangar Overforge alloy cost',
      'Rank 4: +120 Max Hull Armor on all frames',
      'Rank 5: Unlocks Pelagic Sovereign Mod Blueprint',
    ]),
  }),
  archivist_circle: Object.freeze({
    id: 'archivist_circle', label: 'ARCHIVIST CIRCLE', colorHex: '#5EEAD4',
    desc: 'Dr. Sato’s deep-sea scientists decoding Carrier IX & living trench biology.',
    rankPerks: Object.freeze([
      'Rank 1: Archivist Bio-Scan Link',
      'Rank 2: +15% Pilot & Mastery XP gain',
      'Rank 3: +22% Active Sonar scan radius & tag duration',
      'Rank 4: +12% Weak-Point & Direct-Core Crit Damage',
      'Rank 5: Unlocks Singularity Prism Resonance Core',
    ]),
  }),
  deep_salvagers: Object.freeze({
    id: 'deep_salvagers', label: 'DEEP SALVAGERS', colorHex: '#F59E0B',
    desc: 'Rogue trench divers defying corporate blackouts for mythic abyssal loot.',
    rankPerks: Object.freeze([
      'Rank 1: Black-Market Drop Signal',
      'Rank 2: +18% Rarity Loot Drop quality chance',
      'Rank 3: +12% Hydro-Jet thrust & grapple speed',
      'Rank 4: +25% Combo Style Rank Salvage bonus',
      'Rank 5: Unlocks Cartel Overclock Weapon Core',
    ]),
  }),
});

export const V13_EXTRA_DIVE_BELLS = Object.freeze({
  bell_gamma: Object.freeze({ id: 'bell_gamma', label: 'DIVE-BELL GAMMA', pos: [305, -780, -495], depthM: 780, unlockedByDefault: false }),
  bell_delta: Object.freeze({ id: 'bell_delta', label: 'DIVE-BELL DELTA', pos: [465, -1120, -645], depthM: 1120, unlockedByDefault: false }),
  bell_foundry: Object.freeze({ id: 'bell_foundry', label: 'CARTEL FOUNDRY DOCK', pos: [580, -1480, -940], depthM: 1480, unlockedByDefault: false }),
  bell_singularity: Object.freeze({ id: 'bell_singularity', label: 'SINGULARITY ANCHOR', pos: [710, -1720, -1115], depthM: 1720, unlockedByDefault: false }),
});

export const V13_ALL_DIVE_BELLS = Object.freeze({ ...V8_DIVE_BELLS, ...V13_EXTRA_DIVE_BELLS });

export const V13_EXTRA_POIS = Object.freeze([
  { id: 'poi_orlov_cache', name: 'Orlov Prototyping Barge', biomeId: 'coral_shelf', pos: [-68, -54, -24], depthM: 54, discoveryRadiusM: 32, kind: 'salvage', rewardSalvage: 310, speakerId: 'orlov', logTitle: 'Orlov Bench Note #04', logText: 'Left a crate of hyper-dense titanium coils off the west ridge. Bring me refined alloy and I will overforge any cannon past factory redline.' },
  { id: 'poi_sunken_conduit', name: 'Severed Orbital Tether Hub', biomeId: 'kelp_forest', pos: [-78, -118, -148], depthM: 118, discoveryRadiusM: 34, kind: 'story_wreck', rewardSalvage: 380, speakerId: 'nyx7', logTitle: 'NYX-7 Fragment #01', logText: 'Tether clamp fracture matches shaped thermite—not storm shear. Command authorization code traced to Pelagic Executive Directorate.' },
  { id: 'poi_armada_stern', name: 'Carrier IX Stern Flight Deck', biomeId: 'sunken_wreck', pos: [128, -215, -242], depthM: 215, discoveryRadiusM: 42, kind: 'landmark', rewardSalvage: 480, speakerId: 'cross', logTitle: 'Pelagic Command Directive', logText: 'Diver, ignore Dr. Sato’s unauthorized transmissions. Secure the Stern Black-Box intact and report directly to Pelagic Command.' },
  { id: 'poi_cartel_outpost', name: 'Cartel Listening Rig K-09', biomeId: 'sunken_wreck', pos: [-54, -245, -268], depthM: 245, discoveryRadiusM: 36, kind: 'combat_site', rewardSalvage: 540, speakerId: 'kestrel', logTitle: 'Intercepted Cartel Comms', logText: 'Cross paid us to sink Carrier IX quietly, then left us to drown when Charybdis woke. We are taking the deep vault for ourselves.' },
  { id: 'poi_thermocline_gate', name: 'Thermocline Shear Gate', biomeId: 'basalt_canyon', pos: [148, -412, -315], depthM: 412, discoveryRadiusM: 38, kind: 'landmark', rewardSalvage: 640, speakerId: 'vane', logTitle: 'Shear Corridor Readout', logText: 'Cold abyssal jets tear straight across this canyon mouth. Brace your anchors or ride the slipstream straight into Station Abyss-4.' },
  { id: 'poi_relay_spire_1', name: 'Acoustic Lure Spire Alpha', biomeId: 'basalt_canyon', pos: [285, -595, -455], depthM: 595, discoveryRadiusM: 40, kind: 'story_objective', rewardSalvage: 760, speakerId: 'sato', logTitle: 'Spire Alpha Telemetry', logText: 'This pylon broadcasts 14-hertz distress harmonics mimicking a wounded leviathan. Shattering its array will calm the canyon swarms.' },
  { id: 'poi_ghost_vault', name: 'NYX-7 Archive Vault', biomeId: 'abyssal_trench', pos: [338, -815, -518], depthM: 815, discoveryRadiusM: 40, kind: 'story_dome', rewardSalvage: 920, speakerId: 'nyx7', logTitle: 'NYX-7 Core Memory', logText: 'Project Charybdis was never containment. Pelagic Command tried to harvest abyssal bio-capacitors—and woke an apex organism older than the crust.' },
  { id: 'poi_brine_citadel', name: 'Hypersaline Brine Citadel', biomeId: 'abyssal_trench', pos: [262, -920, -610], depthM: 920, discoveryRadiusM: 42, kind: 'combat_site', rewardSalvage: 1050, speakerId: 'kestrel', logTitle: 'Citadel Garrison Order', logText: 'All Cartel Dredge-Walkers hold the brine ledges! Nobody reaches the lower foundry while the siphon rig is charging!' },
  { id: 'poi_relay_spire_2', name: 'Acoustic Lure Spire Beta', biomeId: 'abyssal_trench', pos: [488, -1085, -622], depthM: 1085, discoveryRadiusM: 44, kind: 'story_objective', rewardSalvage: 1180, speakerId: 'sato', logTitle: 'Spire Beta Harmonic Log', logText: 'Two lures down! Pressure readings show Charybdis retreating toward the deep trench sanctuary, but Kestrel’s Dread-Frame is closing fast.' },
  { id: 'poi_biolum_forest', name: 'Luminous Sea-Pen Forest', biomeId: 'abyssal_trench', pos: [540, -1190, -720], depthM: 1190, discoveryRadiusM: 46, kind: 'exploration', rewardSalvage: 1240, speakerId: 'sato', logTitle: 'Biolume Ecology #14', logText: 'Miles of sapphire-violet sea-pens pulsing in unison. Every organism down here communicates through acoustic bioluminescence.' },
  { id: 'poi_cartel_foundry', name: 'Cartel Black-Site Foundry', biomeId: 'hadal_void', pos: [592, -1495, -958], depthM: 1495, discoveryRadiusM: 48, kind: 'boss_arena', rewardSalvage: 1550, speakerId: 'orlov', logTitle: 'Foundry Schematic Scan', logText: 'Look at those pressure-forged rigs—Kestrel built an illegal deep-trench mech factory using stolen Carrier IX fusion cores!' },
  { id: 'poi_relay_spire_3', name: 'Acoustic Lure Spire Omega', biomeId: 'hadal_void', pos: [512, -1580, -1025], depthM: 1580, discoveryRadiusM: 46, kind: 'story_objective', rewardSalvage: 1680, speakerId: 'vane', logTitle: 'Final Lure Neutralized', logText: 'All three acoustic lures are dark! The hadal pressure field is stabilizing—now push into Kestrel’s flagship dock.' },
  { id: 'poi_sunken_ark', name: 'Pre-Collapse Survey Ark', biomeId: 'hadal_void', pos: [668, -1655, -1045], depthM: 1655, discoveryRadiusM: 48, kind: 'exploration', rewardSalvage: 1850, speakerId: 'nyx7', logTitle: 'First Expedition Black-Box', logText: 'Hull markings predate the Pelagic Union by forty years. We were not the first divers to hear the trench sing.' },
  { id: 'poi_dread_arena', name: 'Kestrel Flagship Crucible', biomeId: 'hadal_void', pos: [625, -1690, -1095], depthM: 1690, discoveryRadiusM: 52, kind: 'boss_arena', rewardSalvage: 2100, speakerId: 'kestrel', logTitle: 'Kestrel Last Stand', logText: 'You beat my scouts, shattered my foundry, and chased me to the edge of the earth. Let’s see whose bathys-frame survives -1,700 meters!' },
  { id: 'poi_singularity_vault', name: 'Hadopelagic Singularity Vault', biomeId: 'hadal_void', pos: [748, -1785, -1160], depthM: 1785, discoveryRadiusM: 54, kind: 'story_dome', rewardSalvage: 2600, speakerId: 'sato', logTitle: 'The Singularity Heart', logText: 'A crystalline hydrothermal lattice vibrating in harmonic equilibrium with the entire ocean. What we choose here defines the future of Ironreef.' },
  { id: 'poi_abyssal_crown', name: 'Sovereign Trench Spire', biomeId: 'hadal_void', pos: [792, -1835, -1210], depthM: 1835, discoveryRadiusM: 56, kind: 'exploration', rewardSalvage: 3000, speakerId: 'orlov', logTitle: 'Abyssal Sovereign Crest', logText: 'At -1,835 meters the titanium sings under 184 atmospheres. Only a true Sovereign Diver plants their beacon at the deepest spire on earth.' },
]);

export const V13_ALL_POIS = Object.freeze([...V8_WORLD_POIS, ...V13_EXTRA_POIS]);

// Chapters 7-18 (Acts IV & V) seamlessly extend M1-M6 into an 18-chapter commercial campaign!
export const V13_EXPANSION_CHAPTERS = Object.freeze([
  Object.freeze({
    id: 'm7_tether_truth', chapterNum: 7, act: 'ACT IV', code: 'M7', title: 'Anatomy of a Sabotage',
    biomeId: 'kelp_forest', recommendedDepthM: 220, rewardSalvage: 950, rewardXp: 420, rewardSkillPoints: 1,
    summary: 'Follow NYX-7’s encrypted coordinates to the Severed Orbital Tether Hub and Carrier IX’s Stern Flight Deck to uncover who actually sabotaged the flagship.',
    unlocks: Object.freeze({ diveBellId: 'bell_gamma', alloyBonus: 18 }),
    decisionId: 'dec_tether_evidence',
    steps: Object.freeze([
      Object.freeze({ id: 'm7_s1_tether', label: 'Scan the Severed Orbital Tether Hub (-118m)', kind: 'discover_poi', targetPoiId: 'poi_sunken_conduit', goalCount: 1, speakerId: 'nyx7', dialogueText: 'Diver—I am NYX-7, Carrier IX’s archival AI. Inspect the severed orbital clamp in the western kelp line. You deserve to see the burn marks.' }),
      Object.freeze({ id: 'm7_s2_stern', label: 'Reach Carrier IX Stern Flight Deck (-215m)', kind: 'discover_poi', targetPoiId: 'poi_armada_stern', goalCount: 1, speakerId: 'cross', dialogueText: 'This is Director Cross, Pelagic Command. That AI is corrupted hardware. Recover the Stern Black-Box and transmit it exclusively to my desk.' }),
      Object.freeze({ id: 'm7_s3_patrol', label: 'Clear 4 Cartel Saboteurs patrolling the Stern', kind: 'kill_enemies', targetPoiId: 'poi_armada_stern', goalCount: 4, speakerId: 'orlov', dialogueText: 'Watch your flank—Cartel salvage rigs just dropped onto the flight deck. Break their resonance and rip their alloy!' }),
    ]),
  }),
  Object.freeze({
    id: 'm8_cartel_wiretap', chapterNum: 8, act: 'ACT IV', code: 'M8', title: 'The Cartel Wiretap',
    biomeId: 'sunken_wreck', recommendedDepthM: 280, rewardSalvage: 1100, rewardXp: 480, rewardSkillPoints: 1,
    summary: 'Assault Cartel Listening Rig K-09 in the Twilight Graveyard, intercept Kestrel’s decryption keys, and break the Cartel Enforcer guarding the rig.',
    unlocks: Object.freeze({ alloyBonus: 22 }),
    steps: Object.freeze([
      Object.freeze({ id: 'm8_s1_rig', label: 'Infiltrate Cartel Listening Rig K-09 (-245m)', kind: 'discover_poi', targetPoiId: 'poi_cartel_outpost', goalCount: 1, speakerId: 'vane', dialogueText: 'Kestrel is relaying commands from a listening rig wedged under the dreadnought drop-off. Hit it hard before they wipe the ciphers.' }),
      Object.freeze({ id: 'm8_s2_boss', label: 'Defeat Cartel Enforcer IRON HARPOONER', kind: 'kill_named', spawnId: 'boss_iron_harpooner', archetype: 'dredge_walker', mutator: 'overcharged_capacitor', targetPoiId: 'poi_cartel_outpost', goalCount: 1, speakerId: 'kestrel', dialogueText: 'Harpooner, pin that Pelagic frame to the wreck and strip its reactor! Show them how real trench divers fight!' }),
    ]),
  }),
  Object.freeze({
    id: 'm9_shear_crossing', chapterNum: 9, act: 'ACT IV', code: 'M9', title: 'Crossing the Thermocline',
    biomeId: 'basalt_canyon', recommendedDepthM: 600, rewardSalvage: 1350, rewardXp: 540, rewardSkillPoints: 1,
    summary: 'Upgrade your suit and brave the violent currents of the Thermocline Shear Gate to dismantle Acoustic Lure Spire Alpha.',
    unlocks: Object.freeze({ alloyBonus: 26 }),
    steps: Object.freeze([
      Object.freeze({ id: 'm9_s1_gate', label: 'Navigate the Thermocline Shear Gate (-412m)', kind: 'discover_poi', targetPoiId: 'poi_thermocline_gate', goalCount: 1, speakerId: 'orlov', dialogueText: 'Currents through the Shear Gate hit twenty meters per second. Lock your Mag-Anchors [C] when firing or ride the slipstream straight across!' }),
      Object.freeze({ id: 'm9_s2_spire1', label: 'Reach Acoustic Lure Spire Alpha (-595m)', kind: 'discover_poi', targetPoiId: 'poi_relay_spire_1', goalCount: 1, speakerId: 'sato', dialogueText: 'Spire Alpha is flooding the canyon with predator harmonics. Ping sonar to overload its receiver array and clear its escort drones.' }),
      Object.freeze({ id: 'm9_s3_clear', label: 'Neutralize 5 Spire Alpha Defense Constructs', kind: 'kill_enemies', targetPoiId: 'poi_relay_spire_1', goalCount: 5, speakerId: 'sato', dialogueText: 'Spire Alpha is offline! Dive-Bell Gamma is now linked deeper in the Abyssal Trench.' }),
    ]),
  }),
  Object.freeze({
    id: 'm10_archive_ghost', chapterNum: 10, act: 'ACT IV', code: 'M10', title: 'Memory of the Deep',
    biomeId: 'abyssal_trench', recommendedDepthM: 880, rewardSalvage: 1550, rewardXp: 620, rewardSkillPoints: 1,
    summary: 'Descend into the Abyssal Trench to locate NYX-7’s hidden Archive Vault and uncover the true origin of Project Charybdis.',
    unlocks: Object.freeze({ diveBellId: 'bell_delta', alloyBonus: 30 }),
    decisionId: 'dec_nyx_protocol',
    steps: Object.freeze([
      Object.freeze({ id: 'm10_s1_vault', label: 'Reach the NYX-7 Archive Vault (-815m)', kind: 'discover_poi', targetPoiId: 'poi_ghost_vault', goalCount: 1, speakerId: 'nyx7', dialogueText: 'Welcome to 815 meters below sunlight. Inside this titanium sphere lies the unredacted Charybdis ledger Pelagic Command buried.' }),
      Object.freeze({ id: 'm10_s2_sonar', label: 'Pulse Active Sonar [Q] twice to decrypt NYX-7 Core', kind: 'sonar_ping', targetPoiId: 'poi_ghost_vault', goalCount: 2, speakerId: 'sato', dialogueText: 'Incredible... Cross ordered Carrier IX to weaponize the trench lattice. Now we must decide who gets these keys.' }),
    ]),
  }),
  Object.freeze({
    id: 'm11_brine_siege', chapterNum: 11, act: 'ACT IV', code: 'M11', title: 'Siege of the Brine Citadel',
    biomeId: 'abyssal_trench', recommendedDepthM: 960, rewardSalvage: 1750, rewardXp: 680, rewardSkillPoints: 1,
    summary: 'Storm Kestrel’s Hypersaline Brine Citadel and defeat the bio-augmented SIREN MATRIARCH guarding the Cartel siphon line.',
    unlocks: Object.freeze({ alloyBonus: 34 }),
    steps: Object.freeze([
      Object.freeze({ id: 'm11_s1_citadel', label: 'Breach the Hypersaline Brine Citadel (-920m)', kind: 'discover_poi', targetPoiId: 'poi_brine_citadel', goalCount: 1, speakerId: 'vane', dialogueText: 'Watch the corrosive halocline pools—they will chew right through unshielded armor. Keep high along the basalt ridges!' }),
      Object.freeze({ id: 'm11_s2_boss', label: 'Defeat Apex Hunt: SIREN MATRIARCH', kind: 'kill_named', spawnId: 'boss_siren_matriarch', archetype: 'siren_angler', mutator: 'sonar_jammer', targetPoiId: 'poi_brine_citadel', goalCount: 1, speakerId: 'sato', dialogueText: 'Her bioluminescent lure jams guidance locks—parry her crimson lunge and rip her resonance core!' }),
    ]),
  }),
  Object.freeze({
    id: 'm12_luminous_descent', chapterNum: 12, act: 'ACT IV', code: 'M12', title: 'Cathedral of Starlight',
    biomeId: 'abyssal_trench', recommendedDepthM: 1200, rewardSalvage: 1950, rewardXp: 760, rewardSkillPoints: 1,
    summary: 'Shatter Acoustic Lure Spire Beta and cross the breathtaking Luminous Sea-Pen Forest to reach the threshold of the Hadopelagic Void.',
    unlocks: Object.freeze({ diveBellId: 'bell_foundry', alloyBonus: 38 }),
    decisionId: 'dec_cross_ultimatum',
    steps: Object.freeze([
      Object.freeze({ id: 'm12_s1_spire2', label: 'Disable Acoustic Lure Spire Beta (-1,085m)', kind: 'discover_poi', targetPoiId: 'poi_relay_spire_2', goalCount: 1, speakerId: 'sato', dialogueText: 'Spire Beta is screaming at full output. Break its escort pack and kill the transmitter.' }),
      Object.freeze({ id: 'm12_s2_forest', label: 'Traverse the Luminous Sea-Pen Forest (-1,190m)', kind: 'discover_poi', targetPoiId: 'poi_biolum_forest', goalCount: 1, speakerId: 'vane', dialogueText: 'Look at that bioluminescence stretching into eternity... Enjoy the quiet while it lasts, diver. Kestrel’s Foundry sits directly below.' }),
    ]),
  }),
  Object.freeze({
    id: 'm13_black_foundry', chapterNum: 13, act: 'ACT V', code: 'M13', title: 'The Black-Site Foundry',
    biomeId: 'hadal_void', recommendedDepthM: 1500, rewardSalvage: 2200, rewardXp: 860, rewardSkillPoints: 1,
    summary: 'Descend past 1,450 meters with a Mk IV Void-Shell suit, breach the Cartel Black-Site Foundry, and topple its DREAD-FORGE WARDEN.',
    unlocks: Object.freeze({ alloyBonus: 44 }),
    steps: Object.freeze([
      Object.freeze({ id: 'm13_s1_foundry', label: 'Enter Cartel Black-Site Foundry (-1,495m)', kind: 'discover_poi', targetPoiId: 'poi_cartel_foundry', goalCount: 1, speakerId: 'orlov', dialogueText: 'That foundry is running stolen Carrier IX reactors at 150 atmospheres! Cut its Warden down before they launch another dreadnought.' }),
      Object.freeze({ id: 'm13_s2_warden', label: 'Destroy the DREAD-FORGE WARDEN', kind: 'kill_named', spawnId: 'boss_dread_forge_warden', archetype: 'dredge_walker', mutator: 'brine_carapace', targetPoiId: 'poi_cartel_foundry', goalCount: 1, speakerId: 'orlov', dialogueText: 'Masterwork takedown! Strip that sovereign alloy—you’ve earned every ounce of firepower for what lies at the bottom.' }),
    ]),
  }),
  Object.freeze({
    id: 'm14_silence_omega', chapterNum: 14, act: 'ACT V', code: 'M14', title: 'Silencing Spire Omega',
    biomeId: 'hadal_void', recommendedDepthM: 1600, rewardSalvage: 2450, rewardXp: 940, rewardSkillPoints: 1,
    summary: 'Destroy the third and final Cartel Acoustic Lure Spire Omega and clear the elite Hadal Guard holding the trench wall.',
    unlocks: Object.freeze({ alloyBonus: 48 }),
    steps: Object.freeze([
      Object.freeze({ id: 'm14_s1_spire3', label: 'Reach Acoustic Lure Spire Omega (-1,580m)', kind: 'discover_poi', targetPoiId: 'poi_relay_spire_3', goalCount: 1, speakerId: 'vane', dialogueText: 'One last acoustic lure stands between us and the abyssal floor. Cut it loose!' }),
      Object.freeze({ id: 'm14_s2_guard', label: 'Defeat 6 Hadal Elite Guards around Spire Omega', kind: 'kill_enemies', targetPoiId: 'poi_relay_spire_3', goalCount: 6, speakerId: 'kestrel', dialogueText: 'All units—collapse on Spire Omega! Do not let that Pelagic ghost reach the Crucible!' }),
    ]),
  }),
  Object.freeze({
    id: 'm15_precursor_ark', chapterNum: 15, act: 'ACT V', code: 'M15', title: 'Echoes of the First Ark',
    biomeId: 'hadal_void', recommendedDepthM: 1700, rewardSalvage: 2700, rewardXp: 1050, rewardSkillPoints: 1,
    summary: 'Explore the Pre-Collapse Survey Ark buried at -1,655m to recover harmonic shielding codes needed to survive the Singularity Core.',
    unlocks: Object.freeze({ diveBellId: 'bell_singularity', alloyBonus: 52 }),
    decisionId: 'dec_ark_relics',
    steps: Object.freeze([
      Object.freeze({ id: 'm15_s1_ark', label: 'Discover the Pre-Collapse Survey Ark (-1,655m)', kind: 'discover_poi', targetPoiId: 'poi_sunken_ark', goalCount: 1, speakerId: 'nyx7', dialogueText: 'Forty years before Carrier IX, another crew mapped this floor. Their harmonic shield cipher is still broadcasting inside the Ark.' }),
      Object.freeze({ id: 'm15_s2_parry', label: 'Master the Void: Land 3 Parries [X] or Breach Rips', kind: 'parry_or_breach', targetPoiId: 'poi_sunken_ark', goalCount: 3, speakerId: 'orlov', dialogueText: 'Cipher synced! Your mech frame is now tuned for 1,850-meter singularity resonance.' }),
    ]),
  }),
  Object.freeze({
    id: 'm16_kestrel_crucible', chapterNum: 16, act: 'ACT V', code: 'M16', title: 'Iron Leviathan',
    biomeId: 'hadal_void', recommendedDepthM: 1750, rewardSalvage: 3100, rewardXp: 1200, rewardSkillPoints: 2,
    summary: 'Confront Captain Rook Kestrel inside the Flagship Crucible and defeat his custom sovereign war-mech in a decisive deep-abyss duel.',
    unlocks: Object.freeze({ alloyBonus: 60 }),
    decisionId: 'dec_kestrel_fate',
    steps: Object.freeze([
      Object.freeze({ id: 'm16_s1_arena', label: 'Enter Kestrel’s Flagship Crucible (-1,690m)', kind: 'discover_poi', targetPoiId: 'poi_dread_arena', goalCount: 1, speakerId: 'kestrel', dialogueText: 'No more drones, no more middlemen. Just two bathys-frames at the bottom of the ocean. Show me everything you’ve built!' }),
      Object.freeze({ id: 'm16_s2_duel', label: 'Defeat CAPTAIN KESTREL (DREAD-FRAME)', kind: 'kill_named', spawnId: 'boss_kestrel_sovereign', archetype: 'kraken_core', mutator: 'overcharged_capacitor', targetPoiId: 'poi_dread_arena', goalCount: 1, speakerId: 'vane', dialogueText: 'Kestrel’s Dread-Frame is down! His escape pod beacon is pulsing—make the call, diver.' }),
    ]),
  }),
  Object.freeze({
    id: 'm17_singularity_heart', chapterNum: 17, act: 'ACT V', code: 'M17', title: 'The Singularity Vault',
    biomeId: 'hadal_void', recommendedDepthM: 1800, rewardSalvage: 3600, rewardXp: 1400, rewardSkillPoints: 2,
    summary: 'Descend with a Mk V Sovereign Core to -1,785m, defeat the Awakened Hadal Guardian, and decide the fate of the Ironreef Singularity.',
    unlocks: Object.freeze({ alloyBonus: 75 }),
    decisionId: 'dec_singularity_ending',
    steps: Object.freeze([
      Object.freeze({ id: 'm17_s1_vault', label: 'Reach the Hadopelagic Singularity Vault (-1,785m)', kind: 'discover_poi', targetPoiId: 'poi_singularity_vault', goalCount: 1, speakerId: 'sato', dialogueText: 'There it is—the heart of Ironreef. The crystal harmonic resonates across every trench on the planet.' }),
      Object.freeze({ id: 'm17_s2_guardian', label: 'Defeat the HADAL SOVEREIGN GUARDIAN', kind: 'kill_named', spawnId: 'boss_hadal_sovereign', archetype: 'charybdis_leviathan', mutator: 'brine_carapace', targetPoiId: 'poi_singularity_vault', goalCount: 1, speakerId: 'nyx7', dialogueText: 'Resonance harmonized! The vault interface awaits your sovereign directive.' }),
    ]),
  }),
  Object.freeze({
    id: 'm18_sovereign_ascension', chapterNum: 18, act: 'ACT V', code: 'M18', title: 'Crown of the Abyss',
    biomeId: 'hadal_void', recommendedDepthM: 1850, rewardSalvage: 5000, rewardXp: 2000, rewardSkillPoints: 3,
    summary: 'Plant the Sovereign Telemetry Beacon atop the -1,835m Abyssal Spire and claim the permanent Abyssal Sovereign mantle across all World Tiers.',
    unlocks: Object.freeze({ alloyBonus: 100, titleUnlock: 'SOVEREIGN OF IRONREEF' }),
    steps: Object.freeze([
      Object.freeze({ id: 'm18_s1_crest', label: 'Reach the Sovereign Trench Spire (-1,835m)', kind: 'discover_poi', targetPoiId: 'poi_abyssal_crown', goalCount: 1, speakerId: 'orlov', dialogueText: '1,835 meters. Nobody in human history has stood where your boots are touching right now.' }),
      Object.freeze({ id: 'm18_s2_beacon', label: 'Broadcast the Sovereign Sonar Pulse [Q]', kind: 'sonar_ping', targetPoiId: 'poi_abyssal_crown', goalCount: 1, speakerId: 'vane', dialogueText: 'Signal received loud and clear at Dry-Dock! Welcome home, Sovereign of Ironreef. Endless Apex Hunts & Ascension Tiers await!' }),
    ]),
  }),
]);

export const V13_ALL_CHAPTERS = Object.freeze([
  ...V8_STORY_MISSIONS.map((m, idx) => Object.freeze({ ...m, chapterNum: idx + 1, rewardXp: 240 + idx * 55, rewardSkillPoints: 1 })),
  ...V13_EXPANSION_CHAPTERS,
]);

export const V13_STORY_DECISIONS = Object.freeze({
  dec_tether_evidence: Object.freeze({
    id: 'dec_tether_evidence', chapterNum: 7, title: 'CARRIER IX BLACK-BOX CUSTODY',
    prompt: 'The severed orbital clamp proves corporate sabotage. Who receives the unredacted telemetry?',
    options: Object.freeze([
      Object.freeze({ id: 'opt_pelagic', label: 'Transmit to Pelagic Command', sub: '+250 Pelagic Rep · +650 CR', factionId: 'pelagic_union', repDelta: 250, salvageBonus: 650, alloyBonus: 10 }),
      Object.freeze({ id: 'opt_archivist', label: 'Decrypt with Dr. Sato & NYX-7', sub: '+250 Archivist Rep · +1 Skill Pt', factionId: 'archivist_circle', repDelta: 250, skillPointBonus: 1, alloyBonus: 12 }),
      Object.freeze({ id: 'opt_salvagers', label: 'Broadcast Open-Channel to Trench Divers', sub: '+250 Deep Salvagers Rep · +22 Alloy', factionId: 'deep_salvagers', repDelta: 250, salvageBonus: 350, alloyBonus: 22 }),
    ]),
  }),
  dec_nyx_protocol: Object.freeze({
    id: 'dec_nyx_protocol', chapterNum: 10, title: 'THE NYX-7 ARCHIVE DIRECTIVE',
    prompt: 'NYX-7 offers to unlock Carrier IX’s experimental abyssal telemetry—or purge it forever.',
    options: Object.freeze([
      Object.freeze({ id: 'opt_liberate', label: 'Link NYX-7 to Sato’s Bio-Network', sub: '+300 Archivist Rep · +1 Skill Pt', factionId: 'archivist_circle', repDelta: 300, skillPointBonus: 1, alloyBonus: 15 }),
      Object.freeze({ id: 'opt_weaponize', label: 'Extract Experimental Weapons Cache', sub: '+300 Salvagers Rep · +35 Alloy', factionId: 'deep_salvagers', repDelta: 300, alloyBonus: 35 }),
      Object.freeze({ id: 'opt_quarantine', label: 'Enforce Union AI Quarantine', sub: '+300 Pelagic Rep · +900 CR', factionId: 'pelagic_union', repDelta: 300, salvageBonus: 900 }),
    ]),
  }),
  dec_cross_ultimatum: Object.freeze({
    id: 'dec_cross_ultimatum', chapterNum: 12, title: 'DIRECTOR CROSS ULTIMATUM',
    prompt: 'Pelagic Command threatens to revoke Dry-Dock clearance unless you abandon the Hadal Void descent.',
    options: Object.freeze([
      Object.freeze({ id: 'opt_defy', label: 'Cut Comms & Rally Independent Divers', sub: '+320 Salvagers Rep · +1 Skill Pt', factionId: 'deep_salvagers', repDelta: 320, skillPointBonus: 1, alloyBonus: 24 }),
      Object.freeze({ id: 'opt_negotiate', label: 'Leverage Union Charter for Supply Drop', sub: '+320 Pelagic Rep · +1,100 CR', factionId: 'pelagic_union', repDelta: 320, salvageBonus: 1100 }),
      Object.freeze({ id: 'opt_publish', label: 'Publish Sato’s Bio-Safety Mandate', sub: '+320 Archivist Rep · +600 CR · +18 Alloy', factionId: 'archivist_circle', repDelta: 320, salvageBonus: 600, alloyBonus: 18 }),
    ]),
  }),
  dec_ark_relics: Object.freeze({
    id: 'dec_ark_relics', chapterNum: 15, title: 'FIRST ARK HARMONIC CORES',
    prompt: 'The 40-year-old Pre-Collapse Survey Ark holds pristine harmonic resonators.',
    options: Object.freeze([
      Object.freeze({ id: 'opt_preserve', label: 'Preserve as Archivist Sanctuary', sub: '+350 Archivist Rep · +1 Skill Pt', factionId: 'archivist_circle', repDelta: 350, skillPointBonus: 1 }),
      Object.freeze({ id: 'opt_forge', label: 'Deliver Cores to Orlov’s Overforge', sub: '+350 Salvagers Rep · +48 Alloy', factionId: 'deep_salvagers', repDelta: 350, alloyBonus: 48 }),
      Object.freeze({ id: 'opt_charter', label: 'Register Under Pelagic Salvage Law', sub: '+350 Pelagic Rep · +1,400 CR', factionId: 'pelagic_union', repDelta: 350, salvageBonus: 1400 }),
    ]),
  }),
  dec_kestrel_fate: Object.freeze({
    id: 'dec_kestrel_fate', chapterNum: 16, title: 'CAPTAIN KESTREL’S ESCAPE POD',
    prompt: 'Kestrel’s Dread-Frame lies shattered at -1,690m. His life-support pod signals a narrow rescue interval.',
    options: Object.freeze([
      Object.freeze({ id: 'opt_arrest', label: 'Tow Pod to Pelagic Tribunal', sub: '+400 Pelagic Rep · +1,600 CR', factionId: 'pelagic_union', repDelta: 400, salvageBonus: 1600 }),
      Object.freeze({ id: 'opt_truce', label: 'Broker Deep-Trench Salvager Truce', sub: '+400 Salvagers Rep · +55 Alloy', factionId: 'deep_salvagers', repDelta: 400, alloyBonus: 55 }),
      Object.freeze({ id: 'opt_debrief', label: 'Hand Over to Sato for Acoustic Intel', sub: '+400 Archivist Rep · +1 Skill Pt', factionId: 'archivist_circle', repDelta: 400, skillPointBonus: 1 }),
    ]),
  }),
  dec_singularity_ending: Object.freeze({
    id: 'dec_singularity_ending', chapterNum: 17, title: 'FATE OF THE IRONREEF SINGULARITY',
    prompt: 'You stand before the crystalline heart of the abyss. Choose Ironreef’s destiny:',
    options: Object.freeze([
      Object.freeze({ id: 'ending_sanctuary', label: 'HARMONIZE: Seal Trench as Living Sanctuary', sub: 'Archivist Ending · +2 Skill Pts · +60 Alloy', factionId: 'archivist_circle', repDelta: 500, skillPointBonus: 2, alloyBonus: 60 }),
      Object.freeze({ id: 'ending_union', label: 'CHARTER: Open Regulated Pelagic Clean-Energy Grid', sub: 'Pelagic Ending · +3,000 CR · +50 Alloy', factionId: 'pelagic_union', repDelta: 500, salvageBonus: 3000, alloyBonus: 50 }),
      Object.freeze({ id: 'ending_frontier', label: 'LIBERATE: Open the Free Abyssal Frontier', sub: 'Salvager Ending · +1,500 CR · +85 Alloy', factionId: 'deep_salvagers', repDelta: 500, salvageBonus: 1500, alloyBonus: 85 }),
    ]),
  }),
});

export const V13_APEX_HUNTS = Object.freeze([
  Object.freeze({ id: 'hunt_reef_stalker', title: 'APEX HUNT: REEF STALKER ALPHA', biome: 'Coral Shelf', depthM: 68, pos: [92, -62], archetype: 'manta_drone', mutator: 'overcharged_capacitor', hpMult: 1.85, rewardCr: 480, rewardXp: 280, rewardAlloy: 14, requiredSuitTier: 1 }),
  Object.freeze({ id: 'hunt_kelp_phantom', title: 'APEX HUNT: KELP PHANTOM', biome: 'Kelp Forest', depthM: 124, pos: [-74, -138], archetype: 'siren_angler', mutator: 'sonar_jammer', hpMult: 2.0, rewardCr: 680, rewardXp: 380, rewardAlloy: 18, requiredSuitTier: 1 }),
  Object.freeze({ id: 'hunt_wreck_juggernaut', title: 'APEX HUNT: DREADNOUGHT JUGGERNAUT', biome: 'Dreadnoughts', depthM: 220, pos: [118, -225], archetype: 'dredge_walker', mutator: 'brine_carapace', hpMult: 2.2, rewardCr: 960, rewardXp: 520, rewardAlloy: 24, requiredSuitTier: 1 }),
  Object.freeze({ id: 'hunt_chasm_reaper', title: 'APEX HUNT: MIDNIGHT REAPER', biome: 'Midnight Chasm', depthM: 540, pos: [248, -420], archetype: 'siren_angler', mutator: 'overcharged_capacitor', hpMult: 2.45, rewardCr: 1350, rewardXp: 680, rewardAlloy: 32, requiredSuitTier: 2 }),
  Object.freeze({ id: 'hunt_trench_warden', title: 'APEX HUNT: ABYSSAL KRAKEN-BETA', biome: 'Abyssal Trench', depthM: 1020, pos: [410, -610], archetype: 'kraken_core', mutator: 'sonar_jammer', hpMult: 1.35, rewardCr: 1950, rewardXp: 950, rewardAlloy: 46, requiredSuitTier: 3 }),
  Object.freeze({ id: 'hunt_void_monarch', title: 'APEX HUNT: VOID MONARCH', biome: 'Hadopelagic Void', depthM: 1710, pos: [690, -1080], archetype: 'charybdis_leviathan', mutator: 'overcharged_capacitor', hpMult: 1.45, rewardCr: 2850, rewardXp: 1400, rewardAlloy: 68, requiredSuitTier: 5 }),
]);
