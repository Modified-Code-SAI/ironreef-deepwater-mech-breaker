// Pure deterministic v8.0 "Abyssal Odyssey" Narrative & Geography Data Catalog.
// 3-Character Cast, 4 Dive-Bell Fast-Travel Nodes, 13 Named Open-World POIs,
// Snapped Seabed Power-Cable Trails & 6 Sequential Story Missions (Acts I-III).
// Zero DOM / Zero Three.js dependencies.

export const V8_CHARACTERS = Object.freeze({
  vane: Object.freeze({
    id: 'vane',
    name: 'HANDLER MARA VANE',
    callsign: 'VALKYRIE-ACTUAL',
    role: 'Pelagic Operations Coordinator',
    voiceId: 'af_bella',
    portraitPath: './assets/portraits/char_vane.png',
    accentHex: '#22D3EE',
  }),
  sato: Object.freeze({
    id: 'sato',
    name: 'DR. MIREILLE SATO',
    callsign: 'ARCHIVIST-09',
    role: 'Chief Abyssal Biologist, Carrier IX',
    voiceId: 'af_sarah',
    portraitPath: './assets/portraits/char_sato.png',
    accentHex: '#5EEAD4',
  }),
  kestrel: Object.freeze({
    id: 'kestrel',
    name: 'CAPTAIN ROOK KESTREL',
    callsign: 'HADAL INTERCEPT',
    role: 'Hadal Cartel Salvage Commander',
    voiceId: 'am_michael',
    portraitPath: './assets/portraits/char_kestrel.png',
    accentHex: '#F59E0B',
  }),
});

export const V8_DIVE_BELLS = Object.freeze({
  dry_dock_hub: Object.freeze({ id: 'dry_dock_hub', label: 'SUBMERGED DRY-DOCK', pos: [14, -27, 0], depthM: 27, unlockedByDefault: true }),
  bell_alpha: Object.freeze({ id: 'bell_alpha', label: 'DIVE-BELL ALPHA', pos: [20, -103, -135], depthM: 103, unlockedByDefault: false }),
  bell_bravo: Object.freeze({ id: 'bell_bravo', label: 'DIVE-BELL BRAVO', pos: [345, -520, -280], depthM: 520, unlockedByDefault: false }),
  bell_apex: Object.freeze({ id: 'bell_apex', label: 'DIVE-BELL APEX', pos: [490, -1320, -765], depthM: 1320, unlockedByDefault: false }),
});

export const V8_WORLD_POIS = Object.freeze([
  { id: 'poi_dry_dock', name: 'Submerged Dry-Dock', biomeId: 'coral_shelf', pos: [14, -27, 0], depthM: 27, discoveryRadiusM: 32, kind: 'hub', rewardSalvage: 0, codexId: 'log_armada', blueprintId: null, voKey: 'v8_poi_dock', speakerId: 'vane', logTitle: 'Dry-Dock Telemetry Online', logText: 'Pelagic Dry-Dock staging bay is pressurized and synced to the Coral Shelf relay grid.' },
  { id: 'poi_outpost_solis', name: 'Outpost Solis Dome', biomeId: 'coral_shelf', pos: [-26, -76, -84], depthM: 76, discoveryRadiusM: 30, kind: 'story_dome', rewardSalvage: 220, codexId: 'log_sos_kelp_arch', blueprintId: null, voKey: 'v8_poi_solis', speakerId: 'sato', logTitle: 'Solis Relay Log #01', logText: 'Three minutes before Carrier IX fell silent, the seabed seismometers spiked along the kelp ridge. Our orbital tether did not snap from weather.' },
  { id: 'poi_coral_cavern', name: 'Bioluminescent Coral Cavern', biomeId: 'coral_shelf', pos: [78, -100, -52], depthM: 100, discoveryRadiusM: 28, kind: 'exploration', rewardSalvage: 180, codexId: 'log_kelp_stealth', blueprintId: null, voKey: 'v8_poi_cavern', speakerId: 'vane', logTitle: 'Coral Resonance Hollow', logText: 'Dense limestone arches refract sonar echoes and shelter untouched Pelagic survey canisters.' },
  { id: 'poi_crashed_pod_1', name: 'Crashed Pelagic Cargo Pod', biomeId: 'coral_shelf', pos: [-15, -46, 35], depthM: 46, discoveryRadiusM: 26, kind: 'salvage', rewardSalvage: 240, codexId: 'log_lift_bags', blueprintId: null, voKey: 'v8_poi_pod1', speakerId: 'vane', logTitle: 'Manifest #44-B', logText: 'Emergency cargo jettisoned from Carrier IX before hull separation. Titanium plating shows surgical plasma cuts.' },
  { id: 'poi_kelp_cathedral', name: 'Kelp Cathedral Arch', biomeId: 'kelp_forest', pos: [-32, -96, -114], depthM: 96, discoveryRadiusM: 36, kind: 'landmark', rewardSalvage: 280, codexId: 'log_syndicate', blueprintId: 'thermal_plasma_lance', voKey: 'v8_poi_kelp', speakerId: 'kestrel', logTitle: 'Cartel Intercept: Kelp Line', logText: 'Pelagic scavengers are already under the arch. Hold the ridge and strip whatever remains of the carrier tether array.' },
  { id: 'poi_drone_graveyard', name: 'Downed Drone Graveyard', biomeId: 'kelp_forest', pos: [48, -94, -126], depthM: 94, discoveryRadiusM: 30, kind: 'story_wreck', rewardSalvage: 260, codexId: 'log_constructs', blueprintId: null, voKey: 'v8_poi_drones', speakerId: 'sato', logTitle: 'Sato Field Note #02', logText: 'Kestrel jammed our autonomous scouts with custom EMP charges. Somebody wanted the drop-off cleared before the dreadnought settled.' },
  { id: 'poi_carrier_bow', name: 'Carrier IX Bow Section', biomeId: 'sunken_wreck', pos: [62, -133, -196], depthM: 133, discoveryRadiusM: 40, kind: 'landmark', rewardSalvage: 340, codexId: 'log_sos_reactor_bay', blueprintId: null, voKey: 'v8_poi_bow', speakerId: 'sato', logTitle: 'Carrier IX Black-Box', logText: 'I sealed the Bio-Lab behind bulkhead four. The ship AI locked us out to stop Kestrel from reaching the abyssal vault below.' },
  { id: 'poi_biolab_pod', name: 'Sato Bio-Lab Pod', biomeId: 'sunken_wreck', pos: [18, -195, -228], depthM: 195, discoveryRadiusM: 30, kind: 'story_dome', rewardSalvage: 360, codexId: 'log_sos_kraken_ai', blueprintId: 'emp_shock_mine', voKey: 'v8_poi_biolab', speakerId: 'sato', logTitle: 'Live Relay: Bio-Lab Pod', logText: 'You made it through the hull. Take the EMP Shock-Mine blueprint and shut down KRAKEN-CORE inside the reactor bay.' },
  { id: 'poi_reactor_bay', name: 'Dreadnought Reactor Bay', biomeId: 'sunken_wreck', pos: [82, -152, -204], depthM: 152, discoveryRadiusM: 38, kind: 'boss_arena', rewardSalvage: 520, codexId: 'log_sos_cartel_signal', blueprintId: 'rail_flechette', voKey: 'v8_poi_reactor', speakerId: 'kestrel', logTitle: 'Reactor Breach Alert', logText: 'You cracked the defense grid for us, diver. Appreciate the assist—the basalt gates belong to the Hadal Cartel now.' },
  { id: 'poi_station_abyss4', name: 'Station Abyss-4', biomeId: 'basalt_canyon', pos: [215, -475, -345], depthM: 475, discoveryRadiusM: 38, kind: 'story_dome', rewardSalvage: 560, codexId: 'log_slipstreams', blueprintId: 'depth_charge_mortar', voKey: 'v8_poi_abyss4', speakerId: 'sato', logTitle: 'Project Charybdis Dossier', logText: 'Charybdis is not just wildlife. Deep trench pressure fused our old rig straight into its carapace. Kestrel is pulling it upward with acoustic lures.' },
  { id: 'poi_brine_altar', name: 'Brine Lake Relic Altar', biomeId: 'basalt_canyon', pos: [75, -558, -415], depthM: 558, discoveryRadiusM: 34, kind: 'exploration', rewardSalvage: 620, codexId: 'log_sos_brine_pool', blueprintId: null, voKey: 'v8_poi_brine', speakerId: 'vane', logTitle: 'Hypersaline Rim Survey', logText: 'Corrosive brine pools drag unbraced frames under, but high-value carrier telemetry canisters sit intact around the rim.' },
  { id: 'poi_midnight_sanctum', name: 'Midnight Biolume Sanctum', biomeId: 'basalt_canyon', pos: [170, -610, -425], depthM: 610, discoveryRadiusM: 42, kind: 'exploration', rewardSalvage: 720, codexId: 'log_vents', blueprintId: null, voKey: 'v8_poi_smoker', speakerId: 'vane', logTitle: 'Midnight Sanctum Readout', logText: 'Bioluminescent deep-sea corals illuminate a vast shelf on the edge of the abyss. Upgrade to a Mk III bathyscaphe suit before dropping further.' },
  { id: 'poi_sunken_observatory', name: 'Sunken Abyssal Observatory', biomeId: 'abyssal_trench', pos: [425, -960, -520], depthM: 960, discoveryRadiusM: 44, kind: 'exploration', rewardSalvage: 980, codexId: 'log_sos_hadal_caldera', blueprintId: null, voKey: 'v8_poi_obs', speakerId: 'sato', logTitle: 'Observatory Log #09', logText: 'Down past 900 meters the ocean becomes another world entirely. Bioluminescent veins pulse across the canyon floor like starlight under black water.' },
  { id: 'poi_hadal_throne', name: 'Hadal Abyssal Throne', biomeId: 'hadal_void', pos: [420, -1380, -845], depthM: 1380, discoveryRadiusM: 52, kind: 'boss_arena', rewardSalvage: 1300, codexId: 'log_charybdis', blueprintId: null, voKey: 'v8_poi_caldera', speakerId: 'kestrel', logTitle: 'Abyssal Final Stand', logText: 'Hear that roar echoing across the void? Charybdis ruled these silent depths long before Carrier IX ever fell.' },
  { id: 'poi_abyssal_floor', name: 'Bottom of the World', biomeId: 'hadal_void', pos: [735, -1740, -1135], depthM: 1740, discoveryRadiusM: 56, kind: 'exploration', rewardSalvage: 1800, codexId: 'log_armada', blueprintId: null, voKey: 'v8_poi_floor', speakerId: 'sato', logTitle: 'Hadopelagic Floor Survey', logText: 'Over seventeen hundred meters down. No ship has ever touched this silence and returned. Salvage every singularity relic you can carry.' },
]);

export const V8_CABLE_TRAILS = Object.freeze([
  Object.freeze({
    id: 'cable_dock_to_solis',
    colorHex: '#F59E0B',
    waypoints: Object.freeze([[-10, -26, -22], [-18, -28, -42], [-22, -31, -64], [-26, -34, -84]]),
  }),
  Object.freeze({
    id: 'cable_solis_to_kelp',
    colorHex: '#F59E0B',
    waypoints: Object.freeze([[-26, -34, -84], [-28, -50, -98], [-32, -75, -114]]),
  }),
  Object.freeze({
    id: 'cable_kelp_to_carrier',
    colorHex: '#22D3EE',
    waypoints: Object.freeze([[-32, -75, -114], [12, -112, -142], [40, -142, -172], [62, -168, -196]]),
  }),
]);

export const V8_STORY_MISSIONS = Object.freeze([
  Object.freeze({
    id: 'm1_first_light', act: 'ACT I', code: 'M1', title: 'First Light on the Shelf',
    biomeId: 'coral_shelf', recommendedDepthM: 150, rewardSalvage: 400,
    summary: 'Launch from the Submerged Dry-Dock, ping active sonar across the sunlit coral shelf, and inspect Outpost Solis Dome to recover Dr. Sato’s first distress relay.',
    unlocks: Object.freeze({ diveBellId: 'bell_alpha', weaponBlueprintId: null, hullTierBonus: 0, liveryId: null }),
    steps: Object.freeze([
      Object.freeze({ id: 'm1_s1_sonar', label: 'Ping Active Sonar [Q] to scan the reef basin', kind: 'sonar_ping', goalCount: 1, targetPoiId: 'poi_outpost_solis', voKey: 'v8_m1_intro', speakerId: 'vane', dialogueText: 'Welcome back to the shelf, diver. Carrier IX went dark seventy-two hours ago. Ping active sonar to pick up Dr. Sato’s relay at Outpost Solis.' }),
      Object.freeze({ id: 'm1_s2_solis', label: 'Inspect Outpost Solis Dome and scan Relay Beacon #1', kind: 'discover_poi', targetPoiId: 'poi_outpost_solis', goalCount: 1, voKey: 'v8_m1_solis', speakerId: 'sato', dialogueText: 'If anyone hears this, the orbital tether did not snap from weather. Follow the snapped power cables into the kelp cathedral.' }),
    ]),
  }),
  Object.freeze({
    id: 'm2_echoes_kelp', act: 'ACT I', code: 'M2', title: 'Echoes in the Kelp',
    biomeId: 'kelp_forest', recommendedDepthM: 150, rewardSalvage: 600,
    summary: 'Follow the glowing snapped seabed cables into the Giant Kelp Forest, scan downed Pelagic drones, and defeat Captain Kestrel’s vanguard interceptor.',
    unlocks: Object.freeze({ diveBellId: 'bell_alpha', weaponBlueprintId: 'thermal_plasma_lance', hullTierBonus: 130, liveryId: null }),
    steps: Object.freeze([
      Object.freeze({ id: 'm2_s1_kelp', label: 'Follow the snapped cables to the Kelp Cathedral Arch', kind: 'discover_poi', targetPoiId: 'poi_kelp_cathedral', goalCount: 1, voKey: 'v8_m2_intro', speakerId: 'vane', dialogueText: 'Those severed amber cables run straight into the Giant Kelp Forest. Keep your eyes wide for Hadal Cartel ambushers.' }),
      Object.freeze({ id: 'm2_s2_drones', label: 'Investigate the Downed Drone Graveyard', kind: 'discover_poi', targetPoiId: 'poi_drone_graveyard', goalCount: 1, voKey: 'v8_m2_drones', speakerId: 'kestrel', dialogueText: 'Turn around, Pelagic dog. Carrier IX belongs to the Hadal Cartel now, and we are not leaving witnesses.' }),
      Object.freeze({ id: 'm2_s3_elite', label: 'Defeat Captain Kestrel’s Vanguard Interceptor', kind: 'kill_elite_or_enemies', targetPoiId: 'poi_kelp_cathedral', goalCount: 1, voKey: 'v8_m2_win', speakerId: 'vane', dialogueText: 'Clean takedown! Uploading the Thermal Plasma Lance blueprint and reinforcing your suit hull rating by +130 meters.' }),
    ]),
  }),
  Object.freeze({
    id: 'm3_sunken_dreadnought', act: 'ACT II', code: 'M3', title: 'The Sunken Dreadnought',
    biomeId: 'sunken_wreck', recommendedDepthM: 280, rewardSalvage: 750,
    summary: 'Descend past the kelp drop-off into Carrier IX’s split hull, reach the bow wreck, and locate Dr. Sato’s sealed Bio-Lab Pod.',
    unlocks: Object.freeze({ diveBellId: 'bell_bravo', weaponBlueprintId: 'emp_shock_mine', hullTierBonus: 0, liveryId: null }),
    steps: Object.freeze([
      Object.freeze({ id: 'm3_s1_bow', label: 'Descend to the Carrier IX Bow Section (-133m)', kind: 'discover_poi', targetPoiId: 'poi_carrier_bow', goalCount: 1, voKey: 'v8_m3_intro', speakerId: 'vane', dialogueText: 'Your upgraded hull can safely handle the Dreadnought Graveyard now. Reach Carrier IX’s bow and trace Dr. Sato’s distress ping.' }),
      Object.freeze({ id: 'm3_s2_biolab', label: 'Locate Dr. Sato’s sealed Bio-Lab Pod', kind: 'discover_poi', targetPoiId: 'poi_biolab_pod', goalCount: 1, voKey: 'v8_m3_biolab', speakerId: 'sato', dialogueText: 'I am alive inside Station Abyss-4 deeper down. Carrier IX’s defense AI KRAKEN-CORE sealed the bay to contain what woke in the trench.' }),
    ]),
  }),
  Object.freeze({
    id: 'm4_shatter_containment', act: 'ACT II', code: 'M4', title: 'Shatter the Containment',
    biomeId: 'sunken_wreck', recommendedDepthM: 280, rewardSalvage: 950,
    summary: 'Breach the Dreadnought Reactor Bay and disable rogue AI AEGIS KRAKEN-CORE by shattering its three thermal cooling pylons.',
    unlocks: Object.freeze({ diveBellId: 'bell_bravo', weaponBlueprintId: 'rail_flechette', hullTierBonus: 180, liveryId: null }),
    steps: Object.freeze([
      Object.freeze({ id: 'm4_s1_bay', label: 'Enter the Dreadnought Reactor Bay', kind: 'discover_poi', targetPoiId: 'poi_reactor_bay', goalCount: 1, voKey: 'v8_m4_intro', speakerId: 'vane', dialogueText: 'KRAKEN-CORE has the thermal blast doors locked tight. Breach the reactor bay and shatter all three cooling pylons.' }),
      Object.freeze({ id: 'm4_s2_kraken', label: 'Defeat AEGIS KRAKEN-CORE', kind: 'kill_boss', targetArchetype: 'kraken_core', targetPoiId: 'poi_reactor_bay', goalCount: 1, voKey: 'v8_m4_win', speakerId: 'sato', dialogueText: 'Containment is down! I am transmitting the Rail-Flechette blueprint and adding +180 meters of bonus depth resilience.' }),
    ]),
  }),
  Object.freeze({
    id: 'm5_basalt_shear', act: 'ACT III', code: 'M5', title: 'Into the Midnight Chasm',
    biomeId: 'basalt_canyon', recommendedDepthM: 650, rewardSalvage: 1400,
    summary: 'Upgrade your suit hull to Mk II (650m) in the Hangar, descend into the Midnight Abyssal Chasm to Station Abyss-4, and survey the Biolume Sanctum.',
    unlocks: Object.freeze({ diveBellId: 'bell_apex', weaponBlueprintId: 'depth_charge_mortar', hullTierBonus: 0, liveryId: null }),
    steps: Object.freeze([
      Object.freeze({ id: 'm5_s1_abyss4', label: 'Reach Station Abyss-4 in the Midnight Chasm (-475m)', kind: 'discover_poi', targetPoiId: 'poi_station_abyss4', goalCount: 1, voKey: 'v8_m5_intro', speakerId: 'sato', dialogueText: 'Upgrade your pressure suit in the Hangar to safely clear 350 meters. Once you reach Abyss-4, I will show you what Project Charybdis really is.' }),
      Object.freeze({ id: 'm5_s2_oasis', label: 'Survey the Midnight Biolume Sanctum (-610m)', kind: 'discover_poi', targetPoiId: 'poi_midnight_sanctum', goalCount: 1, voKey: 'v8_m5_oasis', speakerId: 'kestrel', dialogueText: 'Too late, Pelagic diver! Our acoustic lures already pulled the trench leviathan deeper into the Hadal Abyss.' }),
    ]),
  }),
  Object.freeze({
    id: 'm6_heart_ironreef', act: 'ACT III', code: 'M6', title: 'Heart of the Abyss',
    biomeId: 'hadal_void', recommendedDepthM: 1500, rewardSalvage: 2400,
    summary: 'Upgrade your suit hull for extreme Hadal pressure and descend past 1,300 meters into the Hadal Abyssal Throne to defeat the bio-mechanical leviathan.',
    unlocks: Object.freeze({ diveBellId: 'bell_apex', weaponBlueprintId: null, hullTierBonus: 0, liveryId: 'abyssal_stealth' }),
    steps: Object.freeze([
      Object.freeze({ id: 'm6_s1_caldera', label: 'Enter the Hadal Abyssal Throne (-1,380m)', kind: 'discover_poi', targetPoiId: 'poi_hadal_throne', goalCount: 1, voKey: 'v8_m6_intro', speakerId: 'vane', dialogueText: 'This is the final dive into another world. Bring Charybdis down, break Kestrel’s snare, and bring Dr. Sato safely back to the surface.' }),
      Object.freeze({ id: 'm6_s2_boss', label: 'Defeat the Charybdis Leviathan', kind: 'kill_boss', targetArchetype: 'charybdis_leviathan', targetPoiId: 'poi_hadal_throne', goalCount: 1, voKey: 'v8_m6_win', speakerId: 'sato', dialogueText: 'The acoustic lure is dead and the abyss is settling. Upgrade to Mk V if you wish to explore the bottom of the world.' }),
    ]),
  }),
]);
