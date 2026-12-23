// Ironreef v10.0: Unified Atomic Save Architecture (Zero DOM / Zero Three.js).
// Cleanly separates device-local hardware/UI settings (`ironreef_settings_v1`)
// from portable career/campaign saves (`ironreef_profile_v1` + multi-slot `slot_1..3`).
// Protects against NaN/Infinity, schema drift, and legacy key fragmentation.

import { normalizeV8SaveState } from './v8_loadouts_and_save.mjs';

export const SETTINGS_STORAGE_KEY = 'ironreef_settings_v1';
export const PROFILE_STORAGE_KEY = 'ironreef_profile_v1';
export const LEGACY_V8_SAVE_KEY = 'ironreef_v8_odyssey_v1';
export const LEGACY_KEYBINDS_KEY = 'ironreef_keybinds_v5';
export const LEGACY_ONBOARDING_KEY = 'ironreef_onboarding_v2_done';
export const SAVE_SLOT_IDS = Object.freeze([1, 2, 3]);

export const HARDWARE_SETTING_KEYS = Object.freeze([
  'quality', 'fov', 'screenShake', 'motionBlur', 'hudScale', 'highVisibility',
  'fpsOverlay', 'pointerLock', 'pointerLockMigratedV5', 'volume', 'musicVolume',
  'sfxVolume', 'voVolume', 'uiVolume', 'ambienceVolume', 'audioDynamicRange',
  'monoMix', 'tinnitusNotchHz', 'soundRadar', 'subtitleScale', 'subtitleBackdrop',
  'reducedFlash', 'reducedMotion', 'uiAnimScale', 'colorblindMode', 'locale',
  'textDir', 'mouseSensitivity', 'invertPitch', 'keybinds', 'glyphOverride',
  'chatterLevel', 'radioComms', 'subtitles', 'missionGuidance',
]);

export const DEFAULT_DEVICE_SETTINGS = Object.freeze({
  quality: 'high',
  fov: 62,
  screenShake: 1.0,
  motionBlur: 0.5,
  hudScale: 1.0,
  highVisibility: false,
  fpsOverlay: false,
  pointerLock: true,
  pointerLockMigratedV5: true,
  volume: 0.85,
  musicVolume: 0.72,
  sfxVolume: 0.90,
  voVolume: 0.95,
  uiVolume: 0.75,
  ambienceVolume: 0.80,
  audioDynamicRange: 'full_cinema',
  monoMix: false,
  tinnitusNotchHz: 0,
  soundRadar: true,
  subtitleScale: 1.0,
  subtitleBackdrop: 0.78,
  reducedFlash: false,
  reducedMotion: false,
  uiAnimScale: 1.0,
  colorblindMode: 'default',
  locale: 'en-US',
  textDir: 'ltr',
  mouseSensitivity: 1.0,
  invertPitch: false,
  keybinds: null,
  glyphOverride: 'auto',
  chatterLevel: 'classic',
  radioComms: true,
  subtitles: true,
  missionGuidance: true,
});

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32HexPure(str) {
  const s = String(str ?? '');
  let crc = 0xffffffff;
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code < 0x80) crc = CRC32_TABLE[(crc ^ code) & 0xff] ^ (crc >>> 8);
    else if (code < 0x800) {
      crc = CRC32_TABLE[(crc ^ (0xc0 | (code >> 6))) & 0xff] ^ (crc >>> 8);
      crc = CRC32_TABLE[(crc ^ (0x80 | (code & 0x3f))) & 0xff] ^ (crc >>> 8);
    } else {
      crc = CRC32_TABLE[(crc ^ (0xe0 | (code >> 12))) & 0xff] ^ (crc >>> 8);
      crc = CRC32_TABLE[(crc ^ (0x80 | ((code >> 6) & 0x3f))) & 0xff] ^ (crc >>> 8);
      crc = CRC32_TABLE[(crc ^ (0x80 | (code & 0x3f))) & 0xff] ^ (crc >>> 8);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

export function sanitizeFiniteJsonValue(val, depth = 0) {
  if (depth > 16) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || typeof val === 'boolean' || typeof val === 'string') return val;
  if (Array.isArray(val)) {
    const cap = Math.min(val.length, 256);
    const out = new Array(cap);
    for (let i = 0; i < cap; i++) out[i] = sanitizeFiniteJsonValue(val[i], depth + 1);
    return out;
  }
  if (typeof val === 'object') {
    const out = {};
    const keys = Object.keys(val);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const v = val[k];
      if (typeof v === 'function' || typeof v === 'symbol' || v === undefined) continue;
      out[k] = sanitizeFiniteJsonValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

export function classifyEnvelope(rawText, maxSupportedVersion = 5) {
  if (!rawText || typeof rawText !== 'string') return { status: 'empty', ok: false, version: 0, data: null };
  let parsed;
  try { parsed = JSON.parse(rawText); } catch { return { status: 'damaged', ok: false, version: 0, data: null }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'damaged', ok: false, version: 0, data: null };
  }
  if (typeof parsed.v === 'number') {
    if (parsed.v > maxSupportedVersion) {
      return { status: 'newer', ok: false, version: parsed.v, data: null };
    }
    if (parsed.v === 5 && typeof parsed.crc32 === 'string' && parsed.data && typeof parsed.data === 'object') {
      const expected = crc32HexPure(JSON.stringify(parsed.data));
      if (expected !== parsed.crc32.toLowerCase()) {
        return { status: 'damaged', ok: false, version: 5, data: null };
      }
      return { status: 'ok', ok: true, version: 5, data: sanitizeFiniteJsonValue(parsed.data) };
    }
    return { status: 'damaged', ok: false, version: parsed.v, data: null };
  }
  if (!('crc32' in parsed)) {
    return { status: 'ok', ok: true, version: 4, data: sanitizeFiniteJsonValue(parsed) };
  }
  return { status: 'damaged', ok: false, version: 0, data: null };
}

export function writeAtomicEnvelope(storage, key, payload) {
  if (!storage || typeof storage.setItem !== 'function' || !key) return false;
  try {
    const clean = sanitizeFiniteJsonValue(payload);
    const existing = typeof storage.getItem === 'function' ? storage.getItem(key) : null;
    if (existing && classifyEnvelope(existing).ok) {
      storage.setItem(`${key}.bak`, existing);
    }
    const dataJson = JSON.stringify(clean);
    const envelope = JSON.stringify({ v: 5, crc32: crc32HexPure(dataJson), ts: Date.now(), data: clean });
    storage.setItem(key, envelope);
    return true;
  } catch {
    return false;
  }
}

export function readAtomicEnvelope(storage, key) {
  if (!storage || typeof storage.getItem !== 'function' || !key) {
    return { status: 'empty', data: null, recoveredFromBackup: false, version: 0 };
  }
  const primaryRaw = storage.getItem(key);
  const primary = classifyEnvelope(primaryRaw);
  if (primary.status === 'ok') {
    return { status: 'ok', data: primary.data, recoveredFromBackup: false, version: primary.version };
  }
  if (primary.status === 'newer') {
    return { status: 'newer', data: null, recoveredFromBackup: false, version: primary.version };
  }
  const backupRaw = storage.getItem(`${key}.bak`);
  const backup = classifyEnvelope(backupRaw);
  if (backup.status === 'ok') {
    try { storage.setItem(key, backupRaw); } catch {}
    return { status: 'fallen', data: backup.data, recoveredFromBackup: true, version: backup.version };
  }
  return {
    status: primaryRaw ? 'damaged' : 'empty',
    data: null,
    recoveredFromBackup: false,
    version: 0,
  };
}

export function splitSettingsAndProfile(combined) {
  const settings = { ...DEFAULT_DEVICE_SETTINGS };
  const profile = {};
  if (!combined || typeof combined !== 'object') return { settings, profile };
  const hwSet = new Set(HARDWARE_SETTING_KEYS);
  for (const [k, v] of Object.entries(combined)) {
    if (hwSet.has(k)) settings[k] = sanitizeFiniteJsonValue(v);
    else profile[k] = sanitizeFiniteJsonValue(v);
  }
  return { settings, profile };
}

export function loadDeviceSettings(storage) {
  const res = readAtomicEnvelope(storage, SETTINGS_STORAGE_KEY);
  const merged = { ...DEFAULT_DEVICE_SETTINGS, ...(res.data || {}) };
  if (!res.data && storage && typeof storage.getItem === 'function') {
    try {
      const legBinds = storage.getItem(LEGACY_KEYBINDS_KEY);
      if (legBinds) merged.keybinds = sanitizeFiniteJsonValue(JSON.parse(legBinds));
    } catch {}
    const legProf = readAtomicEnvelope(storage, PROFILE_STORAGE_KEY);
    if (legProf.data) {
      for (const k of HARDWARE_SETTING_KEYS) {
        if (legProf.data[k] !== undefined) merged[k] = sanitizeFiniteJsonValue(legProf.data[k]);
      }
    }
  }
  const clamp01 = (v, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fb;
  };
  merged.volume = clamp01(merged.volume, 0.85);
  merged.musicVolume = clamp01(merged.musicVolume, 0.72);
  merged.sfxVolume = clamp01(merged.sfxVolume, 0.90);
  merged.voVolume = clamp01(merged.voVolume, 0.95);
  merged.uiVolume = clamp01(merged.uiVolume, 0.75);
  merged.ambienceVolume = clamp01(merged.ambienceVolume, 0.80);
  merged.hudScale = Number.isFinite(Number(merged.hudScale)) ? Math.max(0.8, Math.min(1.5, Number(merged.hudScale))) : 1.0;
  merged.subtitleScale = Number.isFinite(Number(merged.subtitleScale)) ? Math.max(1.0, Math.min(2.0, Number(merged.subtitleScale))) : 1.0;
  merged.subtitleBackdrop = clamp01(merged.subtitleBackdrop, 0.78);
  merged.tinnitusNotchHz = [0, 2500, 4000, 6000].includes(Number(merged.tinnitusNotchHz)) ? Number(merged.tinnitusNotchHz) : 0;
  merged.monoMix = Boolean(merged.monoMix);
  merged.soundRadar = merged.soundRadar !== false;
  merged.reducedMotion = Boolean(merged.reducedMotion);
  merged.uiAnimScale = [0, 1, 2, 4].includes(Number(merged.uiAnimScale)) ? Number(merged.uiAnimScale) : 1.0;
  merged.chatterLevel = ['classic', 'reduced', 'minimal'].includes(merged.chatterLevel) ? merged.chatterLevel : 'classic';
  merged.glyphOverride = ['auto', 'kbm', 'xbox', 'dualsense', 'deck'].includes(merged.glyphOverride) ? merged.glyphOverride : 'auto';
  return { settings: merged, status: res.status, recoveredFromBackup: res.recoveredFromBackup };
}

export function saveDeviceSettings(storage, settings) {
  const only = {};
  for (const k of HARDWARE_SETTING_KEYS) {
    if (settings && settings[k] !== undefined) only[k] = settings[k];
  }
  return writeAtomicEnvelope(storage, SETTINGS_STORAGE_KEY, only);
}

export function getSlotStorageKey(slotId = 1) {
  const n = SAVE_SLOT_IDS.includes(Number(slotId)) ? Number(slotId) : 1;
  return n === 1 ? PROFILE_STORAGE_KEY : `ironreef_save_slot_${n}`;
}

export function loadLegacyV8IfPresent(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  const atomic = readAtomicEnvelope(storage, LEGACY_V8_SAVE_KEY);
  if (atomic.data) return normalizeV8SaveState(atomic.data);
  return null;
}

export function saveUnifiedSlot(storage, slotId, profileData, v8CampaignData = null) {
  const key = getSlotStorageKey(slotId);
  const { profile } = splitSettingsAndProfile(profileData);
  if (v8CampaignData) profile.v8Campaign = normalizeV8SaveState(v8CampaignData);
  else if (profileData?.v8Campaign) profile.v8Campaign = normalizeV8SaveState(profileData.v8Campaign);
  return writeAtomicEnvelope(storage, key, profile);
}

export function loadUnifiedSlot(storage, slotId = 1) {
  const key = getSlotStorageKey(slotId);
  const res = readAtomicEnvelope(storage, key);
  const legacyV8 = loadLegacyV8IfPresent(storage);
  const onboardingDoneLegacy = storage?.getItem?.(LEGACY_ONBOARDING_KEY) === '1';
  const base = res.data ? { ...res.data } : {};
  if (!base.v8Campaign && legacyV8) base.v8Campaign = legacyV8;
  if (base.v8Campaign) base.v8Campaign = normalizeV8SaveState(base.v8Campaign);
  if (onboardingDoneLegacy && base.onboardingDone !== true) base.onboardingDone = true;
  return {
    data: res.data || legacyV8 || onboardingDoneLegacy ? base : null,
    status: res.status,
    recoveredFromBackup: res.recoveredFromBackup,
    version: res.version,
  };
}

export function buildPortableExportPayload(profileData, v8CampaignData = null) {
  const { profile } = splitSettingsAndProfile(profileData);
  if (v8CampaignData) profile.v8Campaign = normalizeV8SaveState(v8CampaignData);
  else if (profileData?.v8Campaign) profile.v8Campaign = normalizeV8SaveState(profileData.v8Campaign);
  const clean = sanitizeFiniteJsonValue(profile);
  const dataJson = JSON.stringify(clean);
  return JSON.stringify({
    app: 'ironreef',
    v: 5,
    crc32: crc32HexPure(dataJson),
    ts: Date.now(),
    data: clean,
  }, null, 2);
}

export function extractMidDiveCheckpoint(state) {
  const lp = state?.players?.find((p) => p?.isHuman) || state?.players?.[0];
  if (!lp || !Array.isArray(lp.pos)) return null;
  const stats = state.stats || {};
  return sanitizeFiniteJsonValue({
    playerPos: [lp.pos[0], lp.pos[1], lp.pos[2]],
    hp: Math.max(1, Math.round(lp.hp || 1)),
    frameId: lp.frameId || 'breaker',
    augments: Array.isArray(lp.augments) ? lp.augments.slice(0, 24) : [],
    carriedSalvage: Math.max(0, Math.round(lp.carriedSalvage || 0)),
    cursedRelics: Array.isArray(lp.cursedRelics) ? lp.cursedRelics.slice(0, 12) : [],
    krakenSlain: Boolean(stats.krakenSlain),
    leviathanSlain: Boolean(stats.leviathanSlain),
    kestrelDefeated: Boolean(stats.kestrelDefeated),
    worldTier: Math.max(1, Math.min(4, Math.floor(Number(state.worldTier) || 1))),
    seed: (state.seed >>> 0) || 1337,
  });
}

export function resetAllCampaignKeys(storage) {
  if (!storage || typeof storage.removeItem !== 'function') return;
  for (const k of [LEGACY_V8_SAVE_KEY, `${LEGACY_V8_SAVE_KEY}.bak`, LEGACY_ONBOARDING_KEY]) {
    try { storage.removeItem(k); } catch {}
  }
}
