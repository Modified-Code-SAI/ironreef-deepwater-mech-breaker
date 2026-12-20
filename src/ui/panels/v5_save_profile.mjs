// XR-130 Atomic CRC32 Save Profile Persistence with Automatic .bak Recovery & JSON Export/Import.
// Zero DOM dependencies — operates directly on any Storage-like { getItem, setItem } object.

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32Hex(str) {
  const s = String(str ?? '');
  let crc = 0xffffffff;
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code < 0x80) {
      crc = CRC32_TABLE[(crc ^ code) & 0xff] ^ (crc >>> 8);
    } else if (code < 0x800) {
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

function parseEnvelopeOrLegacy(rawText) {
  if (!rawText || typeof rawText !== 'string') return { ok: false, reason: 'empty' };
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (_) {
    return { ok: false, reason: 'json_parse' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'not_object' };
  }
  if (parsed.v === 5 && typeof parsed.crc32 === 'string' && parsed.data && typeof parsed.data === 'object') {
    const expected = crc32Hex(JSON.stringify(parsed.data));
    if (expected !== parsed.crc32.toLowerCase()) {
      return { ok: false, reason: 'crc_mismatch' };
    }
    return { ok: true, version: 5, data: parsed.data };
  }
  // Legacy v4 plain JSON profile migration path
  if (!('crc32' in parsed) && !('v' in parsed)) {
    return { ok: true, version: 4, data: parsed };
  }
  return { ok: false, reason: 'invalid_envelope' };
}

export function saveProfileAtomic(storage, key, profile) {
  if (!storage || typeof storage.setItem !== 'function' || !key) return false;
  try {
    const existing = typeof storage.getItem === 'function' ? storage.getItem(key) : null;
    if (existing) {
      const check = parseEnvelopeOrLegacy(existing);
      if (check.ok) {
        storage.setItem(`${key}.bak`, existing);
      }
    }
    const dataJson = JSON.stringify(profile);
    const envelope = JSON.stringify({
      v: 5,
      crc32: crc32Hex(dataJson),
      ts: Date.now(),
      data: profile,
    });
    storage.setItem(key, envelope);
    return true;
  } catch (_) {
    return false;
  }
}

export function loadProfileVerified(storage, key) {
  if (!storage || typeof storage.getItem !== 'function' || !key) {
    return { rawProfile: null, recoveredFromBackup: false, corrupted: false, version: 0 };
  }
  const primaryRaw = storage.getItem(key);
  const primary = parseEnvelopeOrLegacy(primaryRaw);
  if (primary.ok) {
    return {
      rawProfile: primary.data,
      recoveredFromBackup: false,
      corrupted: false,
      version: primary.version,
    };
  }
  const backupRaw = storage.getItem(`${key}.bak`);
  const backup = parseEnvelopeOrLegacy(backupRaw);
  if (backup.ok) {
    try {
      storage.setItem(key, backupRaw);
    } catch (_) {}
    return {
      rawProfile: backup.data,
      recoveredFromBackup: true,
      corrupted: false,
      version: backup.version,
    };
  }
  return {
    rawProfile: null,
    recoveredFromBackup: false,
    corrupted: Boolean(primaryRaw),
    version: 0,
  };
}

export function exportProfileJson(profile) {
  const dataJson = JSON.stringify(profile);
  return JSON.stringify(
    {
      app: 'ironreef',
      v: 5,
      crc32: crc32Hex(dataJson),
      ts: Date.now(),
      data: profile,
    },
    null,
    2
  );
}

export function importProfileJson(rawText) {
  const res = parseEnvelopeOrLegacy(rawText);
  if (!res.ok) return { ok: false, error: res.reason };
  return { ok: true, version: res.version, data: res.data };
}
