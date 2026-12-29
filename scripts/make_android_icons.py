# -*- coding: utf-8 -*-
"""Generate launcher icons + splash screens for the Capacitor Android project.

Reuses the FloatDo design from make_icons.py (warm terracotta rounded square + white check).
Run: python scripts/make_android_icons.py   (after `npx cap add android`)
"""
import importlib.util
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

spec = importlib.util.spec_from_file_location("make_icons", os.path.join(HERE, "make_icons.py"))
mi = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mi)

DENSITIES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
SPLASH_BG = (250, 247, 242)  # #FAF7F2, same warm paper as the widget


def read_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


def jpeg_like_png(w, h, buf):
    """PNG wrapper for an RGBA buffer (same encoder as make_icons.png_bytes, arbitrary size)."""
    import zlib

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw.extend(buf[y * stride:(y + 1) * stride])
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")


def compose_splash(w, h, icon_size, cache):
    if icon_size not in cache:
        cache[icon_size] = mi.render(icon_size, True, 0.0, ss=3)
    icon = cache[icon_size]
    bg = bytes(SPLASH_BG)
    out = bytearray(bg * (w * h))
    ox, oy = (w - icon_size) // 2, (h - icon_size) // 2
    for y in range(icon_size):
        src_row = y * icon_size * 4
        dst_row = ((oy + y) * w + ox) * 4
        for x in range(icon_size):
            s = src_row + x * 4
            a = icon[s + 3]
            if a == 0:
                continue
            d = dst_row + x * 4
            if a == 255:
                out[d:d + 3] = icon[s:s + 3]
            else:
                inv = 255 - a
                out[d] = (icon[s] * a + out[d] * inv) // 255
                out[d + 1] = (icon[s + 1] * a + out[d + 1] * inv) // 255
                out[d + 2] = (icon[s + 2] * a + out[d + 2] * inv) // 255
    return jpeg_like_png(w, h, out)


def main():
    if not os.path.isdir(RES):
        print("android/ project not found — run `npx cap add android` first", file=sys.stderr)
        sys.exit(1)

    # --- launcher icons (legacy PNG for all API levels; adaptive uses vector foreground) ---
    for dens, size in DENSITIES.items():
        d = os.path.join(RES, "mipmap-" + dens)
        os.makedirs(d, exist_ok=True)
        data = mi.png_bytes(size, mi.render(size, True, 0.02, ss=4))
        for name in ("ic_launcher.png", "ic_launcher_round.png"):
            with open(os.path.join(d, name), "wb") as f:
                f.write(data)
        fg = os.path.join(d, "ic_launcher_foreground.png")
        if os.path.isfile(fg):
            os.remove(fg)
        print("launcher", dens, size)

    # --- splash screens: keep each drawable-*/splash.png's size, warm paper bg + centered icon ---
    cache = {}
    done = set()
    for base, _dirs, files in os.walk(RES):
        if "splash.png" not in files:
            continue
        p = os.path.join(base, "splash.png")
        w, h = read_size(p)
        key = (w, h)
        if key in done:
            continue
        done.add(key)
        icon_size = int(round(min(w, h) * 0.26))
        with open(p, "wb") as f:
            f.write(compose_splash(w, h, icon_size, cache))
        print("splash", os.path.basename(base), f"{w}x{h}", "icon", icon_size)

    print("android icons done")


if __name__ == "__main__":
    main()
