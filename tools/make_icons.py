#!/usr/bin/env python3
"""Draws the extension icons: five resource-coloured bars on a dark tile.

    python3 tools/make_icons.py

Standard library only. Writes icons/icon16.png, icon48.png and icon128.png.
"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILE = (17, 24, 34)
BARS = [  # colour, height (fraction of the tile)
    ((63, 145, 66), 0.34),    # lumber
    ((207, 96, 55), 0.52),    # brick
    ((155, 207, 82), 0.26),   # wool
    ((230, 184, 46), 0.44),   # grain
    ((138, 151, 166), 0.60),  # ore
]


def colour_at(u, v):
    """Colour at (u, v), both 0..1. None if the point is outside the rounded tile."""
    radius = 0.2
    cx = min(max(u, radius), 1 - radius)
    cy = min(max(v, radius), 1 - radius)
    if (u - cx) ** 2 + (v - cy) ** 2 > radius ** 2:
        return None
    left, width, gap, base = 0.15, 0.108, 0.04, 0.82
    for i, (colour, height) in enumerate(BARS):
        x0 = left + i * (width + gap)
        if x0 <= u <= x0 + width and base - height <= v <= base:
            return colour
    return TILE


def render(size, samples=4):
    rows = bytearray()
    for y in range(size):
        rows.append(0)  # filter byte for this row (0 = none)
        for x in range(size):
            r = g = b = hits = 0
            for sy in range(samples):
                for sx in range(samples):
                    c = colour_at((x + (sx + 0.5) / samples) / size, (y + (sy + 0.5) / samples) / size)
                    if c:
                        r += c[0]; g += c[1]; b += c[2]; hits += 1
            total = samples * samples
            if hits:
                rows.extend((r // hits, g // hits, b // hits, 255 * hits // total))
            else:
                rows.extend((0, 0, 0, 0))
    return bytes(rows)


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path, size):
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(render(size), 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    os.makedirs(os.path.join(ROOT, "icons"), exist_ok=True)
    for size in (16, 48, 128):
        path = os.path.join(ROOT, "icons", f"icon{size}.png")
        write_png(path, size)
        print("wrote", os.path.relpath(path, ROOT))
