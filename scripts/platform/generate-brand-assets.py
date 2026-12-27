#!/usr/bin/env python3
"""
Basalt Brand Asset Pipeline
Generates all branding assets, app icons, favicons, banners, and SVGs
from the high-resolution source image at ~/Downloads/basalt.png.

Usage:
  python3 scripts/platform/generate-brand-assets.py          # all branding assets
  python3 scripts/platform/generate-brand-assets.py --icons  # icon surfaces only
"""

import os
import sys
import subprocess
import tempfile
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageMath
except ImportError:
    sys.exit("Pillow is required: python -m pip install pillow")

SOURCE_PATH = Path("/home/pranav/Downloads/basalt.png")
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
ASSETS_BRANDING = REPO_ROOT / "assets" / "branding"
APP_ICONS = REPO_ROOT / "apps" / "desktop" / "build"
RENDERER_PUBLIC = REPO_ROOT / "apps" / "desktop" / "src" / "renderer" / "public"
RENDERER_ASSETS = REPO_ROOT / "apps" / "desktop" / "src" / "renderer" / "assets" / "branding"
DOCS_IMG = REPO_ROOT / "apps" / "docs-web" / "static" / "img"
SCRATCH = Path(tempfile.mkdtemp(prefix="basalt-brand-"))

DARK_BG = "#0d0e12"
STONE_WHITE = "#f2f4f8"

# Platform artwork boxes. Every ratio is the fraction of the square canvas the
# mark's bounding box fills; the rest is the safe margin each platform expects.
# macOS: Apple's 1024 grid puts the icon in an 824 px box (100 px transparent
# margin all round), so the artwork must not bleed to the canvas edge.
MAC_CONTENT = 824 / 1024
# Windows/Linux have no system mask and no grid margin. 8% total padding keeps
# the glow off the edge while the glyph still reads at 16 px.
DESKTOP_CONTENT = 0.92
# MS target-size sizes: a pixel-perfect frame avoids downscaling at 100–400%.
ICO_SIZES = (16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256)
# freedesktop hicolor sizes used by electron-builder and desktop shells.
LINUX_SIZES = (16, 22, 24, 32, 48, 64, 96, 128, 256, 512, 1024)

def ensure_dirs():
    for d in [ASSETS_BRANDING, APP_ICONS, RENDERER_PUBLIC, RENDERER_ASSETS, SCRATCH]:
        d.mkdir(parents=True, exist_ok=True)

def read_ppm(path):
    proc = subprocess.Popen(['magick', str(path), 'ppm:-'], stdout=subprocess.PIPE)
    proc.stdout.readline() # P6
    line = proc.stdout.readline().decode('latin1').strip()
    while line.startswith('#'):
        line = proc.stdout.readline().decode('latin1').strip()
    w, h = [int(x) for x in line.split()]
    proc.stdout.readline() # maxval
    data = proc.stdout.read()
    return w, h, data

def write_pam(w, h, rgba_bytes, out_path):
    header = f'P7\nWIDTH {w}\nHEIGHT {h}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n'.encode('ascii')
    proc = subprocess.Popen(['magick', 'pam:-', str(out_path)], stdin=subprocess.PIPE)
    proc.stdin.write(header + rgba_bytes)
    proc.stdin.close()
    proc.wait()

def resize_rgba(image, size):
    """Resize RGBA without bleeding transparent pixels into the edges."""
    image = image.convert("RGBA")
    r, g, b, a = image.split()
    pre = Image.merge(
        "RGBA",
        (ImageChops.multiply(r, a), ImageChops.multiply(g, a), ImageChops.multiply(b, a), a),
    ).resize(size, Image.LANCZOS)
    r, g, b, a = pre.split()
    bands = []
    for band in (r, g, b):
        bands.append(ImageMath.lambda_eval(
            lambda args: args["convert"](
                args["b"] / args["max"](args["a"] / 255.0, 0.004), "L"
            ),
            b=band, a=a,
        ))
    out = Image.merge("RGB", bands).convert("RGBA")
    out.putalpha(a)
    return out

def mark_artwork():
    """The mark with its transparent padding trimmed off."""
    image = Image.open(ASSETS_BRANDING / "basalt-mark-transparent.png").convert("RGBA")
    box = image.getchannel("A").getbbox()
    if box is None:
        sys.exit("basalt-mark-transparent.png has no visible pixels")
    return image.crop(box)

def render_mark(size, content_ratio, background=None):
    """Render the mark on a square canvas at a platform-specific content box."""
    art = mark_artwork()
    box = max(1, min(size - 2, int(size * content_ratio)))
    scale = box / max(art.width, art.height)
    content = resize_rgba(art, (max(1, round(art.width * scale)), max(1, round(art.height * scale))))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(content, ((size - content.width) // 2, (size - content.height) // 2))
    if background is None:
        return canvas
    flat = Image.new("RGBA", (size, size), background)
    return Image.alpha_composite(flat, canvas).convert("RGB")

def write_ico(path, sizes, content_ratio=DESKTOP_CONTENT):
    frames = []
    for size in sizes:
        frame = SCRATCH / f"icon_{size}.png"
        render_mark(size, content_ratio).save(frame)
        frames.append(str(frame))
    subprocess.run(['magick', *frames, str(path)], check=True)

def monolith_svg(label, *, favicon=False):
    """True vector SVG of the Stepped Basalt Monolith (Option 1) with
    physically consistent top-down lighting in both dark and light polarities.
    """
    if favicon:
        style_block = (
            "  <style>\n"
            "    .b-root { color: #191b22; }\n"
            "    .basalt-facet-top { fill: currentColor; fill-opacity: 0.28; stroke: currentColor; stroke-opacity: 0.18; stroke-width: 0.35; stroke-linejoin: round; }\n"
            "    .basalt-facet-left { fill: currentColor; fill-opacity: 0.62; }\n"
            "    .basalt-facet-right { fill: currentColor; fill-opacity: 0.92; }\n"
            "    .basalt-seam { stroke: #d9642c; stroke-width: 1.6; stroke-linecap: round; }\n"
            "    @media (prefers-color-scheme: dark) {\n"
            "      .b-root { color: #eceef3; }\n"
            "      .basalt-facet-top { fill-opacity: 0.96; stroke: none; }\n"
            "      .basalt-facet-left { fill-opacity: 0.60; }\n"
            "      .basalt-facet-right { fill-opacity: 0.34; }\n"
            "      .basalt-seam { stroke: #f0753a; stroke-width: 1.45; }\n"
            "    }\n"
            "  </style>\n"
        )
        root_attrs = 'class="basalt-monolith b-root"'
    else:
        style_block = (
            "  <style>\n"
            "    .basalt-monolith .basalt-facet-top { fill: currentColor; fill-opacity: 0.96; }\n"
            "    .basalt-monolith .basalt-facet-left { fill: currentColor; fill-opacity: 0.60; }\n"
            "    .basalt-monolith .basalt-facet-right { fill: currentColor; fill-opacity: 0.34; }\n"
            "    .basalt-monolith .basalt-seam { stroke: var(--sat-accent-primary, #f0753a); stroke-width: 1.45; stroke-linecap: round; }\n"
            '    [data-theme-mode="light"] .basalt-monolith .basalt-facet-top,\n'
            '    .theme-light .basalt-monolith .basalt-facet-top,\n'
            '    [data-theme="light"] .basalt-monolith .basalt-facet-top { fill-opacity: 0.28; stroke: currentColor; stroke-opacity: 0.18; stroke-width: 0.35; stroke-linejoin: round; }\n'
            '    [data-theme-mode="light"] .basalt-monolith .basalt-facet-left,\n'
            '    .theme-light .basalt-monolith .basalt-facet-left,\n'
            '    [data-theme="light"] .basalt-monolith .basalt-facet-left { fill-opacity: 0.62; }\n'
            '    [data-theme-mode="light"] .basalt-monolith .basalt-facet-right,\n'
            '    .theme-light .basalt-monolith .basalt-facet-right,\n'
            '    [data-theme="light"] .basalt-monolith .basalt-facet-right { fill-opacity: 0.92; }\n'
            '    [data-theme-mode="light"] .basalt-monolith .basalt-seam,\n'
            '    .theme-light .basalt-monolith .basalt-seam,\n'
            '    [data-theme="light"] .basalt-monolith .basalt-seam { stroke-width: 1.6; }\n'
            "    @media (prefers-color-scheme: light) {\n"
            '      :root:not([data-theme-mode="dark"]):not(.theme-dark) .basalt-monolith .basalt-facet-top { fill-opacity: 0.28; stroke: currentColor; stroke-opacity: 0.18; stroke-width: 0.35; stroke-linejoin: round; }\n'
            '      :root:not([data-theme-mode="dark"]):not(.theme-dark) .basalt-monolith .basalt-facet-left { fill-opacity: 0.62; }\n'
            '      :root:not([data-theme-mode="dark"]):not(.theme-dark) .basalt-monolith .basalt-facet-right { fill-opacity: 0.92; }\n'
            '      :root:not([data-theme-mode="dark"]):not(.theme-dark) .basalt-monolith .basalt-seam { stroke-width: 1.6; }\n'
            "    }\n"
            "  </style>\n"
        )
        root_attrs = 'class="basalt-monolith"'
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" role="img" aria-label="{label}" {root_attrs}>\n'
        f"{style_block}"
        '  <polygon class="basalt-facet-top" points="16,2.5 22.2,6.1 16,9.7 9.8,6.1"/>\n'
        '  <polygon class="basalt-facet-left" points="9.8,6.1 16,9.7 16,14.4 9.8,10.8"/>\n'
        '  <polygon class="basalt-facet-right" points="22.2,6.1 22.2,15.2 16,18.8 16,9.7"/>\n'
        '  <polygon class="basalt-facet-top" points="9.8,10.8 16,14.4 9.8,18 3.6,14.4"/>\n'
        '  <polygon class="basalt-facet-left" points="3.6,14.4 9.8,18 9.8,28.8 3.6,25.2"/>\n'
        '  <polygon class="basalt-facet-right" points="16,14.4 16,25.2 9.8,28.8 9.8,18"/>\n'
        '  <polygon class="basalt-facet-top" points="22.2,15.2 28.4,18.8 22.2,22.4 16,18.8"/>\n'
        '  <polygon class="basalt-facet-left" points="16,18.8 22.2,22.4 22.2,28.8 16,25.2"/>\n'
        '  <polygon class="basalt-facet-right" points="28.4,18.8 28.4,25.2 22.2,28.8 22.2,22.4"/>\n'
        '  <line class="basalt-seam" x1="16" y1="14.8" x2="16" y2="18.3"/>\n'
        "</svg>\n"
    )

def process_emblem():
    """Derive icon/lockup variants from the committed transparent mark.

    basalt-mark-transparent.png is the source of truth: it already carries
    alpha. Cropping a master out of a marketing PNG hard-coded whatever
    artwork that PNG held — and the old crop baked a solid dark square into
    every icon, so the icon path needs the alpha-preserving variant.
    """
    print("Processing Emblem...")
    src = ASSETS_BRANDING / "basalt-mark-transparent.png"
    if not src.exists():
        print(f"Error: missing mark source at {src}")
        sys.exit(1)

    # Square-pad the art so icon/lockup geometry (which assumes a square
    # source, as the previous 820x820 crop was) keeps its proportions.
    canvas, fill = 512, int(512 * 0.92)
    padded = SCRATCH / "emblem_padded.png"
    subprocess.run([
        'magick', str(src), '-resize', f'{fill}x{fill}',
        '-background', 'none', '-gravity', 'center',
        '-extent', f'{canvas}x{canvas}',
        str(padded),
    ], check=True)

    # Opaque variants for the lockups, which paint their own background.
    emblem_dark = ASSETS_BRANDING / "basalt-mark-dark.png"
    emblem_light = ASSETS_BRANDING / "basalt-mark-light.png"
    subprocess.run(['magick', str(padded), '-background', DARK_BG, '-flatten', str(emblem_dark)], check=True)
    subprocess.run(['magick', str(padded), '-background', 'white', '-flatten', str(emblem_light)], check=True)

    return padded, emblem_dark, emblem_light

def process_wordmark():
    print("Processing Wordmark...")
    # Crop wordmark (Y: 950 to 1085, X: 120 to 1135) -> 1015x135
    crop_box = "1015x135+120+950"
    raw_wordmark = SCRATCH / "wordmark_cropped_raw.png"
    subprocess.run(['magick', str(SOURCE_PATH), '-crop', crop_box, '+repage', str(raw_wordmark)], check=True)
    
    w, h, data = read_ppm(raw_wordmark)
    
    # 1. Dark mode wordmark: stone white #f2f4f8 letters with orange glow in first 'A'
    dark_wm = bytearray(w * h * 4)
    # 2. Light mode transparent wordmark: dark black letters with orange glow
    light_wm = bytearray(w * h * 4)
    
    for i in range(w * h):
        r = data[i*3]
        g = data[i*3+1]
        b = data[i*3+2]
        
        is_bg = (r > 240 and g > 240 and b > 240 and abs(r - b) < 14)
        is_orange = (r > 150 and r > b + 40)
        brightness = (r * 299 + g * 587 + b * 114) / 1000.0
        
        if is_bg:
            dark_wm[i*4 : i*4+4] = b'\x00\x00\x00\x00'
            light_wm[i*4 : i*4+4] = b'\x00\x00\x00\x00'
        elif is_orange:
            # Magma orange glow
            glow = max(0.0, min(1.0, (255 - b) / 180.0))
            alpha = int(255 * glow)
            
            # Dark mode: glowing orange
            dark_wm[i*4] = 255
            dark_wm[i*4+1] = int(min(255, max(85, g * 0.95)))
            dark_wm[i*4+2] = int(min(255, b * 0.2))
            dark_wm[i*4+3] = alpha
            
            # Light mode: original glowing orange
            light_wm[i*4] = r
            light_wm[i*4+1] = g
            light_wm[i*4+2] = b
            light_wm[i*4+3] = alpha
        else:
            alpha = min(255, int(255 * max(0.0, (240 - brightness) / 200.0)))
            # Dark mode: stone white
            dark_wm[i*4] = 242
            dark_wm[i*4+1] = 244
            dark_wm[i*4+2] = 248
            dark_wm[i*4+3] = alpha
            
            # Light mode: basalt black
            light_wm[i*4] = 13
            light_wm[i*4+1] = 14
            light_wm[i*4+2] = 18
            light_wm[i*4+3] = alpha
            
    wm_dark = ASSETS_BRANDING / "basalt-wordmark-dark.png"
    wm_light = ASSETS_BRANDING / "basalt-wordmark-light.png"
    write_pam(w, h, bytes(dark_wm), wm_dark)
    write_pam(w, h, bytes(light_wm), wm_light)
    
    return wm_dark, wm_light

def generate_svgs():
    print("Generating SVGs...")
    # 1. Wordmark SVG
    wordmark_svg_content = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1020 130" fill="none" role="img" aria-label="Basalt">
  <defs>
    <!-- Magma Orange ember glow inside the apex of the first 'A' -->
    <radialGradient id="basalt-magma-glow" cx="50%" cy="10%" r="90%" fx="50%" fy="10%">
      <stop offset="0%" stop-color="#ff3a00" stop-opacity="1" />
      <stop offset="35%" stop-color="#ff6a00" stop-opacity="0.9" />
      <stop offset="70%" stop-color="#ff9900" stop-opacity="0.5" />
      <stop offset="100%" stop-color="#ff7700" stop-opacity="0" />
    </radialGradient>
    <filter id="basalt-ember-blur" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3" result="blur" />
      <feComposite in="SourceGraphic" in2="blur" operator="over" />
    </filter>
  </defs>

  <g transform="translate(0, 130) scale(0.1, -0.1)" stroke="none">
    <!-- Inner glowing ember core in the crotch of the first 'A' -->
    <path d="M2550 780 L2340 280 L2860 280 Z" fill="url(#basalt-magma-glow)" filter="url(#basalt-ember-blur)" />
    
    <!-- Letterforms (fill="currentColor" inherits active theme font color) -->
    <!-- B -->
    <path fill="currentColor" d="M125 1208 c-3 -7 -4 -260 -3 -563 l3 -550 560 0 c514 0 564 1 612 18 80 28 127 68 159 134 25 49 29 72 32 161 3 65 0 120 -9 149 -15 54 -67 111 -110 120 -26 5 -42 23 -20 23 20 0 75 56 92 95 24 53 26 208 3 263 -33 81 -109 134 -215 152 -98 15 -1098 14 -1104 -2z m971 -269 c29 -32 26 -105 -5 -130 -22 -18 -43 -19 -317 -19 l-294 0 0 85 0 85 298 0 c291 0 299 -1 318 -21z m4 -399 c27 -15 43 -81 31 -126 -18 -64 -14 -63 -348 -64 l-303 0 0 100 0 100 301 0 c184 0 308 -4 319 -10z"/>
    <!-- First 'A' (stylized inverted chevron) -->
    <path fill="currentColor" d="M2488 1198 c-24 -37 -410 -674 -545 -898 l-123 -205 189 -3 c266 -4 261 -6 369 163 132 208 224 365 232 399 11 43 49 126 59 126 4 0 18 -31 30 -69 15 -46 75 -154 181 -327 194 -315 162 -294 438 -294 100 0 182 2 182 5 0 2 -47 84 -105 182 -58 98 -205 349 -328 558 l-223 380 -171 3 c-168 2 -171 2 -185 -20z"/>
    <!-- S -->
    <path fill="currentColor" d="M4250 1219 c-170 -6 -225 -24 -288 -93 -57 -62 -76 -128 -76 -261 0 -137 16 -188 80 -243 78 -70 117 -76 526 -82 355 -5 358 -5 380 -28 33 -32 33 -122 0 -154 -22 -23 -27 -23 -294 -26 -315 -3 -323 -2 -339 64 l-11 44 -170 0 -170 0 4 -83 c4 -101 32 -165 91 -208 81 -59 106 -62 515 -67 236 -2 404 0 455 7 113 15 195 56 236 118 45 67 55 113 55 243 -1 136 -22 200 -85 254 -76 65 -103 69 -512 76 -362 6 -368 6 -390 28 -32 32 -31 112 1 144 22 23 28 23 276 26 295 4 320 -1 332 -62 l6 -36 170 0 171 0 -5 70 c-10 133 -77 222 -192 255 -57 16 -510 24 -766 14z"/>
    <!-- Second 'A' (unbarred chevron matching first 'A') -->
    <path fill="currentColor" d="M6192 1193 c-27 -40 -414 -694 -615 -1040 l-36 -63 188 0 189 0 148 248 c81 136 181 304 223 374 41 70 77 125 80 122 3 -2 100 -170 217 -372 l212 -367 186 -3 c102 -1 186 1 186 6 0 7 -302 536 -562 985 l-80 137 -158 0 -159 0 -19 -27z"/>
    <!-- L -->
    <path fill="currentColor" d="M7560 655 l0 -565 548 2 547 3 0 130 0 130 -372 3 -373 2 0 430 0 430 -175 0 -175 0 0 -565z"/>
    <!-- T -->
    <path fill="currentColor" d="M8800 1085 l0 -135 230 0 230 0 0 -430 0 -430 180 0 180 0 0 430 0 430 230 0 230 0 0 135 0 135 -640 0 -640 0 0 -135z"/>
  </g>
</svg>
"""
    (ASSETS_BRANDING / "basalt-wordmark.svg").write_text(wordmark_svg_content)
    (RENDERER_ASSETS / "basalt-wordmark.svg").write_text(wordmark_svg_content)

    # 2. Emblem SVG & Favicon SVG — true crisp geometric vectors of the
    #    Stepped Basalt Monolith (no embedded raster PNGs).
    emblem_svg_content = monolith_svg("Basalt Emblem", favicon=False)
    favicon_mark = monolith_svg("Basalt Emblem", favicon=True)
    (ASSETS_BRANDING / "basalt-mark.svg").write_text(emblem_svg_content)
    (RENDERER_ASSETS / "basalt-mark.svg").write_text(emblem_svg_content)
    (RENDERER_PUBLIC / "favicon.svg").write_text(favicon_mark)

def generate_lockups(emblem_dark, wm_dark, emblem_light, wm_light):
    print("Generating Lockups & Banners...")
    
    # 1. Vertical Full Logo Dark (1024x1024)
    logo_dark = ASSETS_BRANDING / "basalt-logo-dark.png"
    # Composite emblem + wordmark onto #0d0e12 background
    cmd = [
        'magick', '-size', '1024x1024', f'xc:{DARK_BG}',
        str(emblem_dark), '-geometry', '680x680+172+60', '-composite',
        str(wm_dark), '-geometry', '800x106+112+780', '-composite',
        str(logo_dark)
    ]
    subprocess.run(cmd, check=True)

    # 2. Vertical Full Logo Light (1024x1024)
    logo_light = ASSETS_BRANDING / "basalt-logo-light.png"
    cmd = [
        'magick', '-size', '1024x1024', 'xc:#ffffff',
        str(emblem_light), '-geometry', '680x680+172+60', '-composite',
        str(wm_light), '-geometry', '800x106+112+780', '-composite',
        str(logo_light)
    ]
    subprocess.run(cmd, check=True)

    # 3. Transparent Full Logo (1024x1024)
    logo_trans = ASSETS_BRANDING / "basalt-logo-transparent.png"
    cmd = [
        'magick', '-size', '1024x1024', 'xc:none',
        str(emblem_dark), '-geometry', '680x680+172+60', '-composite',
        str(wm_dark), '-geometry', '800x106+112+780', '-composite',
        str(logo_trans)
    ]
    subprocess.run(cmd, check=True)

    # 4. Horizontal Lockup Dark (1200x400)
    logo_h_dark = ASSETS_BRANDING / "basalt-logo-horizontal-dark.png"
    cmd = [
        'magick', '-size', '1200x400', f'xc:{DARK_BG}',
        str(emblem_dark), '-geometry', '320x320+60+40', '-composite',
        str(wm_dark), '-geometry', '680x90+440+155', '-composite',
        str(logo_h_dark)
    ]
    subprocess.run(cmd, check=True)

    # 5. Social & README Banner (1280x640)
    banner = ASSETS_BRANDING / "basalt-banner.png"
    cmd = [
        'magick', '-size', '1280x640', f'xc:{DARK_BG}',
        str(emblem_dark), '-geometry', '440x440+420+40', '-composite',
        str(wm_dark), '-geometry', '760x100+260+490', '-composite',
        str(banner)
    ]
    subprocess.run(cmd, check=True)

def generate_icons():
    print("Generating Desktop & Web Icons...")
    # Generic 1024 master for any tool that auto-discovers build/icon.png.
    render_mark(1024, DESKTOP_CONTENT).save(APP_ICONS / "icon.png")
    # macOS: let electron-builder convert the 1024 PNG to .icns. The artwork
    # stays inside Apple's 824 px grid box; the transparent margin is part of
    # the icon, not padding electron-builder can add later.
    render_mark(1024, MAC_CONTENT).save(APP_ICONS / "icon-mac.png")

    # Windows: every target-size frame, so the shell never has to scale up.
    write_ico(APP_ICONS / "icon.ico", ICO_SIZES)

    # Linux: an explicit hicolor set, so 16 px and 512 px are both rendered
    # from the master instead of resampled by electron-builder from one PNG.
    icons_dir = APP_ICONS / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    expected = {f"{size}x{size}.png" for size in LINUX_SIZES}
    for stale in icons_dir.glob("*.png"):
        if stale.name not in expected:
            stale.unlink()
    for size in LINUX_SIZES:
        render_mark(size, DESKTOP_CONTENT).save(icons_dir / f"{size}x{size}.png")

    # Browser surfaces. apple-touch-icon must be opaque: iOS fills transparency
    # with black, so the dark plate is part of the asset.
    render_mark(32, DESKTOP_CONTENT).save(RENDERER_PUBLIC / "favicon.png")
    render_mark(180, 0.78, DARK_BG).save(RENDERER_PUBLIC / "apple-touch-icon.png")
    write_ico(RENDERER_PUBLIC / "favicon.ico", (16, 32, 48))

    # Docs site still shipped the retired hexagon favicon and marks.
    DOCS_IMG.mkdir(parents=True, exist_ok=True)
    render_mark(512, 0.82, DARK_BG).save(DOCS_IMG / "basalt-mark-dark.png")
    render_mark(512, 0.82, "#ffffff").save(DOCS_IMG / "basalt-mark-light.png")
    write_ico(DOCS_IMG / "favicon.ico", (16, 32, 48))
    banner = ASSETS_BRANDING / "basalt-banner.png"
    if banner.exists():
        subprocess.run(['cp', str(banner), str(DOCS_IMG / "basalt-banner.png")], check=True)

    # ICNS for macOS. Only emitted when a real ICNS encoder exists: ImageMagick
    # has no ICNS coder and silently writes PNG bytes under a .icns name, which
    # electron-builder then fails to read. Otherwise build/icon-mac.png is the
    # mac source — electron-builder converts it itself.
    icns_path = APP_ICONS / "icon.icns"
    if subprocess.run(['which', 'png2icns'], capture_output=True).returncode == 0:
        subprocess.run(['png2icns', str(icns_path), str(APP_ICONS / "icon-mac.png")], check=True)
    else:
        icns_path.unlink(missing_ok=True)

    # The retired flat hexagon never had a new-brand counterpart; keeping it
    # around meant the launcher reverted to the old logo at <=48 px.
    for stale in (
        ASSETS_BRANDING / "basalt-mark-small.svg",
        RENDERER_ASSETS / "basalt-mark-small.svg",
    ):
        stale.unlink(missing_ok=True)

def copy_to_surfaces():
    print("Copying key assets to app and branding directories...")
    for f in ASSETS_BRANDING.glob("*.*"):
        subprocess.run(['cp', str(f), str(RENDERER_ASSETS / f.name)], check=True)

def main():
    ensure_dirs()
    if "--icons" in sys.argv:
        generate_svgs()
        generate_icons()
        copy_to_surfaces()
        print("Icon assets generated successfully!")
        return

    emblem_trans, emblem_dark, emblem_light = process_emblem()
    wm_dark = ASSETS_BRANDING / "basalt-wordmark-dark.png"
    wm_light = ASSETS_BRANDING / "basalt-wordmark-light.png"
    if SOURCE_PATH.exists():
        print(f"Master source found: {SOURCE_PATH}")
        wm_dark, wm_light = process_wordmark()
    elif not (wm_dark.exists() and wm_light.exists()):
        print(f"Error: missing wordmark PNGs and source not found at {SOURCE_PATH}")
        sys.exit(1)
    else:
        print("Reusing committed wordmark PNGs for lockups and banner...")
    generate_svgs()
    generate_lockups(emblem_dark, wm_dark, emblem_light, wm_light)
    generate_icons()
    copy_to_surfaces()
    print("All branding assets generated successfully!")

if __name__ == "__main__":
    main()
