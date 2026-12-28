# -*- coding: utf-8 -*-
"""Generate FloatDo icons (PNG + ICO) without third-party libraries.

Design: rounded-square in warm terracotta with a white check mark.
Run: python scripts/make_icons.py
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")

TOP = (0xE4, 0x69, 0x3C)
BOTTOM = (0xC4, 0x44, 0x1C)


def clamp(v, a=0.0, b=1.0):
    return a if v < a else b if v > b else v


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def sd_round_rect(px, py, cx, cy, hw, hh, r):
    qx = abs(px - cx) - (hw - r)
    qy = abs(py - cy) - (hh - r)
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def sd_segment(px, py, ax, ay, bx, by, r):
    pax, pay = px - ax, py - ay
    bax, bay = bx - ax, by - ay
    t = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay))
    return math.hypot(pax - bax * t, pay - bay * t) - r


def render(size, background=True, margin=0.0):
    """Return RGBA bytes (straight alpha) of the icon at `size` px."""
    ss = 4  # supersampling
    out = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    u = (x + (sx + 0.5) / ss) / size
                    v = (y + (sy + 0.5) / ss) / size
                    # map into a padded unit box to leave transparent margin
                    u = (u - margin) / (1 - 2 * margin)
                    v = (v - margin) / (1 - 2 * margin)
                    if background:
                        d_bg = sd_round_rect(u, v, 0.5, 0.5, 0.5, 0.5, 0.235)
                        a_bg = 1 - smoothstep(-0.004, 0.004, d_bg)
                    else:
                        a_bg = 0.0
                    d1 = sd_segment(u, v, 0.285, 0.525, 0.435, 0.675, 0.058)
                    d2 = sd_segment(u, v, 0.435, 0.675, 0.735, 0.345, 0.058)
                    d_fg = min(d1, d2)
                    a_fg = 1 - smoothstep(-0.006, 0.006, d_fg)
                    if background:
                        g = clamp((v - 0.08) / 0.84)
                        br = TOP[0] + (BOTTOM[0] - TOP[0]) * g
                        bg = TOP[1] + (BOTTOM[1] - TOP[1]) * g
                        bb = TOP[2] + (BOTTOM[2] - TOP[2]) * g
                        # subtle top highlight
                        hl = 0.07 * clamp(1 - abs(v - 0.12) / 0.2)
                        br, bg, bb = br + (255 - br) * hl, bg + (255 - bg) * hl, bb + (255 - bb) * hl
                        r = br * (1 - a_fg) + 255 * a_fg
                        gr = bg * (1 - a_fg) + 255 * a_fg
                        b = bb * (1 - a_fg) + 255 * a_fg
                        a = a_bg
                    else:
                        r = gr = b = 255.0
                        a = a_fg
                    ar += r * a
                    ag += gr * a
                    ab += b * a
                    aa += a
            n = ss * ss
            a = aa / n
            idx = (y * size + x) * 4
            if a <= 0.0001:
                out[idx:idx + 4] = b"\x00\x00\x00\x00"
            else:
                out[idx] = int(clamp(ar / aa, 0, 255) + 0.5)
                out[idx + 1] = int(clamp(ag / aa, 0, 255) + 0.5)
                out[idx + 2] = int(clamp(ab / aa, 0, 255) + 0.5)
                out[idx + 3] = int(clamp(a * 255 + 0.5, 0, 255))
    return bytes(out)


def png_bytes(size, rgba):
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride:(y + 1) * stride])
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")


def main():
    os.makedirs(ASSETS, exist_ok=True)
    frames = {}
    for size in (16, 24, 32, 48, 64, 128, 256):
        margin = 0.03 if size >= 32 else 0.0
        frames[size] = png_bytes(size, render(size, True, margin))
        print("rendered", size)

    with open(os.path.join(ASSETS, "icon.png"), "wb") as f:
        f.write(frames[256])
    with open(os.path.join(ASSETS, "icon-64.png"), "wb") as f:
        f.write(frames[64])
    with open(os.path.join(ASSETS, "tray.png"), "wb") as f:
        f.write(frames[32])
    # monochrome-ish tray fallback (white check only) for dark taskbars
    with open(os.path.join(ASSETS, "tray-mono.png"), "wb") as f:
        f.write(png_bytes(32, render(32, False, 0.0)))

    # ICO container with PNG-compressed frames
    sizes = [16, 24, 32, 48, 64, 128, 256]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    entries = b""
    offset = 6 + 16 * len(sizes)
    body = b""
    for s in sizes:
        data = frames[s]
        w = 0 if s >= 256 else s
        entries += struct.pack("<BBBBHHII", w, w, 0, 0, 1, 32, len(data), offset)
        body += data
        offset += len(data)
    with open(os.path.join(ASSETS, "icon.ico"), "wb") as f:
        f.write(header + entries + body)
    print("icons written to", ASSETS)


if __name__ == "__main__":
    main()
