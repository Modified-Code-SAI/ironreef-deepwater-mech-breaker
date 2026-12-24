#!/usr/bin/env python3
"""Clean-room procedural 32-bit Radiance (.hdr) equirectangular HDRI generator for Ironreef.

Generates two physically calibrated, seam-free 1024x512 RGBE HDRIs using Greg Ward's
standard new-style scanline RLE format (#?RADIANCE / FORMAT=32-bit_rle_rgbe):
  1. assets/hdri/pelagic_snell_reef_1k.hdr     - Sunlit pelagic Snell window + reef caustic sky
  2. assets/hdri/abyssal_trench_biolum_1k.hdr  - Abyssal indigo water + bioluminescent specular pockets

Uses only Python stdlib (math, struct, os, pathlib). Seamless in azimuth via cos(phi)/sin(phi).
"""

from __future__ import annotations

import math
import os
import struct
from pathlib import Path

WIDTH = 1024
HEIGHT = 512
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "hdri"


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = _clamp01((x - edge0) / max(edge1 - edge0, 1e-6))
    return t * t * (3.0 - 2.0 * t)


def _mix(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _rgb_to_rgbe(r: float, g: float, b: float) -> tuple[int, int, int, int]:
    r = max(0.0, r)
    g = max(0.0, g)
    b = max(0.0, b)
    v = r if r >= g else g
    if b > v:
        v = b
    if v < 1e-32:
        return (0, 0, 0, 0)
    m, e = math.frexp(v)
    scale = (m * 256.0) / v
    ri = min(255, int(r * scale))
    gi = min(255, int(g * scale))
    bi = min(255, int(b * scale))
    ei = e + 128
    if ei < 0:
        return (0, 0, 0, 0)
    if ei > 255:
        return (255, 255, 255, 255)
    return (ri, gi, bi, ei)


def _rle_encode_channel(channel: bytes) -> bytearray:
    """Standard Greg Ward Radiance per-channel RLE encoder (length >= 8 and <= 0x7fff)."""
    out = bytearray()
    n = len(channel)
    i = 0
    while i < n:
        # Look for a run of >= 4 identical bytes
        run_end = i + 1
        val = channel[i]
        while run_end < n and (run_end - i) < 127 and channel[run_end] == val:
            run_end += 1
        run_len = run_end - i
        if run_len >= 4:
            out.append(128 + run_len)
            out.append(val)
            i = run_end
            continue

        # Literal run until next run of >= 4 identical bytes or max 128 bytes
        lit_start = i
        i += 1
        while i < n and (i - lit_start) < 128:
            if i + 3 < n and channel[i] == channel[i + 1] == channel[i + 2] == channel[i + 3]:
                break
            i += 1
        lit_len = i - lit_start
        out.append(lit_len)
        out.extend(channel[lit_start:i])
    return out


def _write_radiance_hdr(path: Path, width: int, height: int, scanlines_rgbe: list[tuple[bytes, bytes, bytes, bytes]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    header = (
        "#?RADIANCE\n"
        "FORMAT=32-bit_rle_rgbe\n"
        "\n"
        f"-Y {height} +X {width}\n"
    ).encode("ascii")
    with path.open("wb") as f:
        f.write(header)
        scan_hdr = struct.pack(">BBBB", 2, 2, (width >> 8) & 0xFF, width & 0xFF)
        for r_bytes, g_bytes, b_bytes, e_bytes in scanlines_rgbe:
            f.write(scan_hdr)
            f.write(_rle_encode_channel(r_bytes))
            f.write(_rle_encode_channel(g_bytes))
            f.write(_rle_encode_channel(b_bytes))
            f.write(_rle_encode_channel(e_bytes))


def _normalize(x: float, y: float, z: float) -> tuple[float, float, float]:
    l = math.sqrt(x * x + y * y + z * z) or 1.0
    return (x / l, y / l, z / l)


def _trig_wave_caustic(dx: float, dy: float, dz: float, freq: float = 1.0) -> float:
    """Seam-free 3D directional surface-ripple caustic pattern in unit sphere coordinates."""
    # Domain-warped spherical harmonics-like trig lattice (100% continuous across phi=0/2pi seam!)
    wx = dx * 2.7 + 0.35 * math.sin(dz * 3.1 + dy * 1.9)
    wz = dz * 2.7 + 0.35 * math.cos(dx * 2.9 - dy * 2.2)
    a = math.sin(wx * freq * 1.8 + math.cos(wz * freq * 2.1))
    b = math.cos(wz * freq * 2.3 - math.sin(wx * freq * 1.6))
    c = math.sin((wx + wz) * freq * 2.9 + dy * 2.4)
    ridge1 = 1.0 - abs(a * 0.55 + b * 0.45)
    ridge2 = 1.0 - abs(b * 0.5 + c * 0.5)
    cell = ridge1 * ridge2
    return cell * cell * cell


def generate_pelagic_snell_reef(width: int = WIDTH, height: int = HEIGHT) -> tuple[list, dict]:
    # Aligned with tropical_high_noon sunDir [0.32, 0.91, 0.26]
    sx, sy, sz = _normalize(0.32, 0.91, 0.26)
    # 48.6° Snell's window critical cone => cos(48.6°) = 0.661
    snell_cos = math.cos(math.radians(48.6))

    scanlines = []
    sum_lum = 0.0
    peak_lum = 0.0
    count = 0

    for y in range(height):
        # Row 0 is top (+Y zenith), row height-1 is bottom (-Y nadir)
        theta = (y + 0.5) * math.pi / height
        sin_t = math.sin(theta)
        dy = math.cos(theta)  # +1 zenith -> -1 nadir

        r_row = bytearray(width)
        g_row = bytearray(width)
        b_row = bytearray(width)
        e_row = bytearray(width)

        up_t = _clamp01(dy)
        dn_t = _clamp01(-dy)
        snell_mask = _smoothstep(snell_cos - 0.14, snell_cos + 0.12, dy)
        snell_rim = math.exp(-((dy - snell_cos) / 0.09) ** 2) * 0.45

        for x in range(width):
            phi = (x + 0.5) * (2.0 * math.pi) / width
            dx = sin_t * math.cos(phi)
            dz = sin_t * math.sin(phi)

            sun_dot = max(0.0, dx * sx + dy * sy + dz * sz)

            # Base pelagic turquoise-to-deep-cyan water column
            horiz_r, horiz_g, horiz_b = 0.09, 0.52, 0.66
            zenith_r, zenith_g, zenith_b = 0.22, 0.88, 1.08
            nadir_r, nadir_g, nadir_b = 0.26, 0.34, 0.32  # warm sunlit coral-sand bounce

            if dy >= 0.0:
                ht = up_t ** 0.58
                r = _mix(horiz_r, zenith_r, ht)
                g = _mix(horiz_g, zenith_g, ht)
                b = _mix(horiz_b, zenith_b, ht)
            else:
                dt = dn_t ** 0.52
                r = _mix(horiz_r * 0.72, nadir_r, dt)
                g = _mix(horiz_g * 0.72, nadir_g, dt)
                b = _mix(horiz_b * 0.72, nadir_b, dt)

            # Snell window bright refracted sky dome + subtle wave ripple caustics
            caustic = _trig_wave_caustic(dx, dy, dz, freq=1.65)
            caustic_fine = _trig_wave_caustic(dx + 0.4, dy * 0.8, dz - 0.3, freq=3.1)
            ripples = caustic * 0.7 + caustic_fine * 0.45

            if snell_mask > 0.001 or snell_rim > 0.001:
                sw = snell_mask * (0.9 + 0.85 * ripples) + snell_rim * (0.5 + ripples)
                r += sw * 0.75
                g += sw * 1.48
                b += sw * 1.82

            # Mie corona + crisp HDR solar caustic disk (peak ~22.0 linear HDR for ACES Filmic highlights!)
            mie = (sun_dot ** 12.0) * 1.65 + (sun_dot ** 48.0) * 4.2
            sun_disk = _smoothstep(0.992, 0.9992, sun_dot) * 17.5
            r += mie * 1.02 + sun_disk * 1.08
            g += mie * 1.06 + sun_disk * 1.04
            b += mie * 0.96 + sun_disk * 0.90

            # Warm coral-sand shelf caustic bounce on lower hemisphere
            if dy < 0.15:
                sand_bounce_w = _smoothstep(0.15, -0.55, dy)
                sand_c = ripples * 0.24 + 0.06
                r += sand_bounce_w * sand_c * 0.88
                g += sand_bounce_w * sand_c * 0.74
                b += sand_bounce_w * sand_c * 0.56

            # Secondary cool pelagic sky pocket opposite sun for sculpted titanium rim reflections
            opp_dot = max(0.0, -(dx * sx + dz * sz) * 0.85 + dy * 0.45)
            rim_fill = (opp_dot ** 8.0) * 0.55
            r += rim_fill * 0.20
            g += rim_fill * 0.72
            b += rim_fill * 0.95

            ri, gi, bi, ei = _rgb_to_rgbe(r, g, b)
            r_row[x] = ri
            g_row[x] = gi
            b_row[x] = bi
            e_row[x] = ei

            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            sum_lum += lum
            if lum > peak_lum:
                peak_lum = lum
            count += 1

        scanlines.append((bytes(r_row), bytes(g_row), bytes(b_row), bytes(e_row)))

    stats = {"meanLum": round(sum_lum / max(count, 1), 3), "peakLum": round(peak_lum, 3)}
    return scanlines, stats


def generate_abyssal_trench_biolum(width: int = WIDTH, height: int = HEIGHT) -> tuple[list, dict]:
    # Cool overhead downwelling + 3 seam-free bioluminescent pockets (cyan, teal, violet)
    pockets = [
        (*_normalize(0.48, 0.52, 0.71), (0.14, 0.92, 1.08), 11.8, 0.985),
        (*_normalize(-0.76, 0.22, -0.61), (0.42, 0.38, 1.15), 10.6, 0.982),
        (*_normalize(0.28, -0.18, -0.94), (0.10, 0.78, 0.92), 8.8, 0.986),
    ]

    scanlines = []
    sum_lum = 0.0
    peak_lum = 0.0
    count = 0

    for y in range(height):
        theta = (y + 0.5) * math.pi / height
        sin_t = math.sin(theta)
        dy = math.cos(theta)

        r_row = bytearray(width)
        g_row = bytearray(width)
        b_row = bytearray(width)
        e_row = bytearray(width)

        up_t = _clamp01(dy)
        dn_t = _clamp01(-dy)

        for x in range(width):
            phi = (x + 0.5) * (2.0 * math.pi) / width
            dx = sin_t * math.cos(phi)
            dz = sin_t * math.sin(phi)

            # Deep indigo pelagic zenith -> abyssal blue horizon -> dark volcanic basalt bounce
            if dy >= 0.0:
                ht = up_t ** 0.75
                r = _mix(0.025, 0.045, ht)
                g = _mix(0.068, 0.165, ht)
                b = _mix(0.145, 0.340, ht)
            else:
                dt = dn_t ** 0.6
                r = _mix(0.022, 0.018, dt)
                g = _mix(0.056, 0.032, dt)
                b = _mix(0.118, 0.062, dt)

            # Subtle drifting bioluminescent nebula wisps
            wisp = _trig_wave_caustic(dx, dy, dz, freq=2.2)
            r += wisp * 0.08
            g += wisp * 0.36
            b += wisp * 0.54

            # Crisp specular bioluminescent HDR pockets for wet armor & visor highlights
            for px, py, pz, (cr, cg, cb), power, thresh in pockets:
                d = max(0.0, dx * px + dy * py + dz * pz)
                halo = (d ** 18.0) * 1.4
                core = _smoothstep(thresh - 0.012, thresh + 0.011, d) * power
                r += cr * (halo + core)
                g += cg * (halo + core)
                b += cb * (halo + core)

            # Subtle cool overhead faint downwelling disk
            top_glow = (up_t ** 6.0) * 0.95
            r += top_glow * 0.10
            g += top_glow * 0.38
            b += top_glow * 0.68

            ri, gi, bi, ei = _rgb_to_rgbe(r, g, b)
            r_row[x] = ri
            g_row[x] = gi
            b_row[x] = bi
            e_row[x] = ei

            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            sum_lum += lum
            if lum > peak_lum:
                peak_lum = lum
            count += 1

        scanlines.append((bytes(r_row), bytes(g_row), bytes(b_row), bytes(e_row)))

    stats = {"meanLum": round(sum_lum / max(count, 1), 3), "peakLum": round(peak_lum, 3)}
    return scanlines, stats


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    jobs = [
        ("pelagic_snell_reef_1k.hdr", generate_pelagic_snell_reef),
        ("abyssal_trench_biolum_1k.hdr", generate_abyssal_trench_biolum),
    ]
    for filename, fn in jobs:
        out_path = OUT_DIR / filename
        scanlines, stats = fn(WIDTH, HEIGHT)
        _write_radiance_hdr(out_path, WIDTH, HEIGHT, scanlines)
        size_kb = os.path.getsize(out_path) / 1024.0
        print(f"Wrote {out_path.relative_to(ROOT)} ({WIDTH}x{HEIGHT}, {size_kb:.1f} KB, meanLum={stats['meanLum']}, peakLum={stats['peakLum']})")


if __name__ == "__main__":
    main()
