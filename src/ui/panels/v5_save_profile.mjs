// XR-130 Atomic CRC32 Save Profile Persistence with Automatic .bak Recovery, 5-State Status & Export/Import.
// Zero DOM dependencies — operates directly on any Storage-like { getItem, setItem } object.

import {
  classifyEnvelope,
  crc32HexPure,
  readAtomicEnvelope,
  sanitizeFiniteJsonValue,
  writeAtomicEnvelope,
} from '../../sim/v10_save_manager.mjs';

export function crc32Hex(str) {
  return crc32HexPure(str);
}

export function saveProfileAtomic(storage, key, profile) {
  return writeAtomicEnvelope(storage, key, profile);
}

export function loadProfileVerified(storage, key) {
  const res = readAtomicEnvelope(storage, key);
  return {
    rawProfile: res.data,
    recoveredFromBackup: res.recoveredFromBackup,
    corrupted: res.status === 'damaged',
    newer: res.status === 'newer',
    status: res.status,
    version: res.version,
  };
}

export function exportProfileJson(profile) {
  const clean = sanitizeFiniteJsonValue(profile);
  const dataJson = JSON.stringify(clean);
  return JSON.stringify(
    {
      app: 'ironreef',
      v: 5,
      crc32: crc32HexPure(dataJson),
      ts: Date.now(),
      data: clean,
    },
    null,
    2
  );
}

export function importProfileJson(rawText) {
  const res = classifyEnvelope(rawText);
  if (!res.ok) return { ok: false, error: res.status === 'newer' ? 'newer_version' : res.status };
  return { ok: true, version: res.version, data: res.data };
}
