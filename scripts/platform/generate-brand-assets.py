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
WEB_PUBLIC = REPO_ROOT / "apps" / "web" / "public"
DOCS_IMG = REPO_ROOT / "apps" / "docs-web" / "public" / "_docs" / "img"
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
    for d in [ASSETS_BRANDING, APP_ICONS, RENDERER_PUBLIC, RENDERER_ASSETS, WEB_PUBLIC, DOCS_IMG, SCRATCH]:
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

def _hex_column_svg_parts(prefix, cx, cy, r, h, ky=0.58):
    """Return exact SVG polygon point strings for a flat-top 6-sided hexagonal
    basalt column (cap + 3 visible vertical faces: left, center, right).
    """
    import math
    ry = r * (math.sqrt(3) / 2.0) * ky
    pts = [
        (cx - r, cy),          # 0: left
        (cx - r * 0.5, cy - ry),  # 1: top-left
        (cx + r * 0.5, cy - ry),  # 2: top-right
        (cx + r, cy),          # 3: right
        (cx + r * 0.5, cy + ry),  # 4: bottom-right
        (cx - r * 0.5, cy + ry),  # 5: bottom-left
    ]
    def fmt(p):
        return f"{p[0]:.2f},{p[1]:.2f}"
    def poly(ps):
        return " ".join(fmt(p) for p in ps)
    def down(p):
        return (p[0], p[1] + h)

    return {
        "top": poly(pts),
        "left": poly([pts[0], pts[5], down(pts[5]), down(pts[0])]),
        "center": poly([pts[5], pts[4], down(pts[4]), down(pts[5])]),
        "right": poly([pts[4], pts[3], down(pts[3]), down(pts[4])]),
        "rim_top": poly([pts[0], pts[1], pts[2], pts[3]]),
        "rim_front": poly([pts[0], pts[5], pts[4], pts[3]]),
        "pts": pts,
    }


def desktop_icon_svg(label="Basalt"):
    """Free-floating vector SVG of the Stepped Basalt Monolith for Windows and
    Linux icons (no squircle background plate). Uses true 6-sided flat-top
    hexagonal basalt columns with studio-lit slate facets, subtle rim edges,
    and a recessed warm volcanic ember glow shining strictly from inside the
    central crevice so the silhouette pops on both #000 launchers and light
    taskbars.
    """
    # Tightly clustered 3-column hexagonal monolith matching icon-mac.png.
    # Back-center tall, front-left medium, front-right short.
    r = 5.45
    back = _hex_column_svg_parts("back", cx=16.0, cy=6.5, r=r, h=15.0, ky=0.60)
    left = _hex_column_svg_parts("left", cx=10.55, cy=14.1, r=r, h=11.4, ky=0.60)
    right = _hex_column_svg_parts("right", cx=21.45, cy=18.2, r=r, h=7.3, ky=0.60)

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" role="img" aria-label="{label}">
  <defs>
    <!-- Top hexagonal caps: bright machined cool-slate so the silhouette pops on #000 -->
    <linearGradient id="cap-back" x1="10.5" y1="3.4" x2="21.5" y2="9.6" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#c3cbd8"/>
      <stop offset="100%" stop-color="#7c8799"/>
    </linearGradient>
    <linearGradient id="cap-left" x1="5.1" y1="11.0" x2="16.0" y2="17.2" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#dde3ee"/>
      <stop offset="100%" stop-color="#929db0"/>
    </linearGradient>
    <linearGradient id="cap-right" x1="16.0" y1="15.1" x2="26.9" y2="21.3" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ccd3e0"/>
      <stop offset="100%" stop-color="#7e899c"/>
    </linearGradient>

    <!-- Back column vertical faces -->
    <linearGradient id="b-left" x1="10.5" y1="6.5" x2="13.3" y2="21.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#6e7788"/>
      <stop offset="100%" stop-color="#3c424f"/>
    </linearGradient>
    <linearGradient id="b-center" x1="13.3" y1="9.6" x2="18.7" y2="21.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#586171"/>
      <stop offset="100%" stop-color="#2c313b"/>
    </linearGradient>
    <linearGradient id="b-right" x1="18.7" y1="6.5" x2="21.5" y2="21.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3f4654"/>
      <stop offset="100%" stop-color="#232730"/>
    </linearGradient>

    <!-- Front-left column vertical faces -->
    <linearGradient id="l-left" x1="5.1" y1="14.1" x2="7.8" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#7c8698"/>
      <stop offset="100%" stop-color="#484f5d"/>
    </linearGradient>
    <linearGradient id="l-center" x1="7.8" y1="17.2" x2="13.3" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5f6878"/>
      <stop offset="100%" stop-color="#343a45"/>
    </linearGradient>
    <linearGradient id="l-right" x1="13.3" y1="14.1" x2="16.0" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#424957"/>
      <stop offset="100%" stop-color="#22262f"/>
    </linearGradient>

    <!-- Front-right column vertical faces -->
    <linearGradient id="r-left" x1="16.0" y1="18.2" x2="18.7" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#6b7485"/>
      <stop offset="100%" stop-color="#3e4452"/>
    </linearGradient>
    <linearGradient id="r-center" x1="18.7" y1="21.3" x2="24.2" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#505868"/>
      <stop offset="100%" stop-color="#2b303a"/>
    </linearGradient>
    <linearGradient id="r-right" x1="24.2" y1="18.2" x2="26.9" y2="25.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3a404d"/>
      <stop offset="100%" stop-color="#20242d"/>
    </linearGradient>

    <!-- Recessed volcanic ember glow shining softly out from inside the valley -->
    <radialGradient id="ember-bounce" cx="16.0" cy="18.6" r="4.8" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffaa55" stop-opacity="0.98"/>
      <stop offset="30%" stop-color="#ff641a" stop-opacity="0.82"/>
      <stop offset="68%" stop-color="#b83108" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#b83108" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ember-edge" cx="16.0" cy="18.2" r="2.6" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ff9a42" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#ff5a14" stop-opacity="0"/>
    </radialGradient>

    <clipPath id="clip-back-body">
      <polygon points="{back['left']}"/>
      <polygon points="{back['center']}"/>
      <polygon points="{back['right']}"/>
    </clipPath>
    <clipPath id="clip-left-right">
      <polygon points="{left['right']}"/>
    </clipPath>
    <clipPath id="clip-right-left">
      <polygon points="{right['left']}"/>
    </clipPath>
  </defs>

  <!-- 1. Back-center tall hexagonal column -->
  <g stroke="#14171e" stroke-opacity="0.24" stroke-width="0.22" stroke-linejoin="round">
    <polygon points="{back['left']}" fill="url(#b-left)"/>
    <polygon points="{back['center']}" fill="url(#b-center)"/>
    <polygon points="{back['right']}" fill="url(#b-right)"/>
    <polygon points="{back['top']}" fill="url(#cap-back)"/>
  </g>
  <!-- Ember bounce strictly on the back column's lower recessed faces -->
  <circle cx="16.0" cy="18.6" r="4.8" fill="url(#ember-bounce)" clip-path="url(#clip-back-body)"/>

  <!-- Subtle specular rim on back cap -->
  <polyline points="{back['rim_top']}" stroke="#f0f4fa" stroke-opacity="0.48" stroke-width="0.28" stroke-linejoin="round" fill="none"/>
  <polyline points="{back['rim_front']}" stroke="#f0f4fa" stroke-opacity="0.22" stroke-width="0.22" stroke-linejoin="round" fill="none"/>

  <!-- 2. Front-left medium hexagonal column -->
  <g stroke="#14171e" stroke-opacity="0.24" stroke-width="0.22" stroke-linejoin="round">
    <polygon points="{left['left']}" fill="url(#l-left)"/>
    <polygon points="{left['center']}" fill="url(#l-center)"/>
    <polygon points="{left['right']}" fill="url(#l-right)"/>
    <polygon points="{left['top']}" fill="url(#cap-left)"/>
  </g>
  <!-- Subtle warm bounce kissing the inside shadow face of front-left -->
  <circle cx="16.0" cy="18.2" r="2.6" fill="url(#ember-edge)" clip-path="url(#clip-left-right)"/>
  <polyline points="{left['rim_top']}" stroke="#f5f8fd" stroke-opacity="0.56" stroke-width="0.28" stroke-linejoin="round" fill="none"/>
  <polyline points="{left['rim_front']}" stroke="#f5f8fd" stroke-opacity="0.28" stroke-width="0.22" stroke-linejoin="round" fill="none"/>

  <!-- 3. Front-right short hexagonal column -->
  <g stroke="#14171e" stroke-opacity="0.24" stroke-width="0.22" stroke-linejoin="round">
    <polygon points="{right['left']}" fill="url(#r-left)"/>
    <polygon points="{right['center']}" fill="url(#r-center)"/>
    <polygon points="{right['right']}" fill="url(#r-right)"/>
    <polygon points="{right['top']}" fill="url(#cap-right)"/>
  </g>
  <!-- Subtle warm bounce kissing the inside left face of front-right -->
  <circle cx="16.0" cy="18.2" r="2.6" fill="url(#ember-edge)" clip-path="url(#clip-right-left)"/>
  <polyline points="{right['rim_top']}" stroke="#f2f6fc" stroke-opacity="0.50" stroke-width="0.28" stroke-linejoin="round" fill="none"/>
  <polyline points="{right['rim_front']}" stroke="#f2f6fc" stroke-opacity="0.24" stroke-width="0.22" stroke-linejoin="round" fill="none"/>
</svg>
"""


def render_desktop_vector(size, content_ratio=DESKTOP_CONTENT):
    """Rasterize the free-floating desktop vector SVG directly at `size` px
    via rsvg-convert so 16 px through 1024 px are all razor-sharp with zero
    background plate and zero downscaling blur.
    """
    svg_file = SCRATCH / "desktop-icon.svg"
    svg_file.write_text(desktop_icon_svg())
    box = max(1, min(size, round(size * content_ratio)))
    raw = SCRATCH / f"desktop_vec_{size}.png"
    subprocess.run(
        ["rsvg-convert", "-w", str(box), "-h", str(box), str(svg_file), "-o", str(raw)],
        check=True,
    )
    content = Image.open(raw).convert("RGBA")
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(content, ((size - content.width) // 2, (size - content.height) // 2), content)
    return canvas


def write_desktop_ico(path, sizes, content_ratio=DESKTOP_CONTENT):
    frames = []
    for size in sizes:
        frame = SCRATCH / f"desktop_icon_{size}.png"
        render_desktop_vector(size, content_ratio).save(frame)
        frames.append(str(frame))
    subprocess.run(['magick', *frames, str(path)], check=True)


def render_favicon(size, content_ratio=DESKTOP_CONTENT, background=None):
    """Rasterize the transparent monolith, trimmed to its visible bounds and
    fit to standard favicon proportions (no baked parent plate)."""
    svg_file = SCRATCH / "desktop-icon.svg"
    svg_file.write_text(desktop_icon_svg())
    render_size = max(size * 4, 256)
    raw = SCRATCH / f"favicon_vec_{size}.png"
    subprocess.run(
        ["rsvg-convert", "-w", str(render_size), "-h", str(render_size), str(svg_file), "-o", str(raw)],
        check=True,
    )
    art = Image.open(raw).convert("RGBA")
    bbox = art.getchannel("A").getbbox()
    if bbox is None:
        sys.exit("desktop icon SVG rendered empty")
    art = art.crop(bbox)
    target = max(1, min(size, round(size * content_ratio)))
    scale = target / max(art.width, art.height)
    content = resize_rgba(
        art,
        (max(1, round(art.width * scale)), max(1, round(art.height * scale))),
    )
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(content, ((size - content.width) // 2, (size - content.height) // 2))
    if background is None:
        return canvas
    flat = Image.new("RGBA", (size, size), background)
    return Image.alpha_composite(flat, canvas).convert("RGB")


def write_favicon_ico(path, sizes, content_ratio=DESKTOP_CONTENT):
    frames = []
    for size in sizes:
        frame = SCRATCH / f"favicon_{size}.png"
        render_favicon(size, content_ratio).save(frame)
        frames.append(str(frame))
    subprocess.run(['magick', *frames, str(path)], check=True)


def render_mark(size, content_ratio, background=None):
    """Render the squircle-framed master mark (macOS icon & opaque web plates)."""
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

def outline_mark_svg(
    label="Basalt Emblem",
    *,
    ink="currentColor",
    accent="var(--sat-accent-primary, #f0753a)",
    glow_color="var(--sat-accent-primary, #ff7a33)",
    glow_outer="var(--sat-accent-primary, #f05a1a)",
):
    """Pure transparent-background outline SVG of the Stepped Basalt Monolith:
    no rounded/squircle parent container, no opaque face fills — only crisp
    hexagonal column outlines plus the central accent seam. Every back-column
    edge is clipped cleanly against the front columns' exact mathematical
    junctions so 100% of the background shows through cleanly.
    """
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" role="img" aria-label="{label}">
  <defs>
    <radialGradient id="basalt-outline-ember-glow" cx="16.0" cy="16.15" r="3.2" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="{glow_color}" stop-opacity="0.65"/>
      <stop offset="55%" stop-color="{glow_outer}" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="{glow_outer}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="basalt-outline-crevice">
      <polygon points="16.0,14.1 18.73,9.33 18.73,15.37 16.0,18.2"/>
    </clipPath>
  </defs>

  <!-- Central warm accent glow strictly confined to the inner crevice -->
  <circle cx="16.0" cy="16.15" r="3.2" fill="url(#basalt-outline-ember-glow)" clip-path="url(#basalt-outline-crevice)"/>

  <!-- Central seam accent (inherits --sat-accent-primary when inlined) -->
  <line x1="16.00" y1="14.65" x2="16.00" y2="17.65" stroke="{accent}" stroke-width="1.25" stroke-linecap="round"/>

  <!-- Crisp hexagonal column outlines (100% transparent faces, no parent card) -->
  <g stroke="{ink}" stroke-width="1.05" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <!-- 1. Back-center tall column (visible unoccluded edges only) -->
    <polygon points="10.55,6.50 13.28,3.67 18.73,3.67 21.45,6.50 18.73,9.33 13.28,9.33"/>
    <line x1="10.55" y1="6.50" x2="10.55" y2="11.27"/>
    <line x1="13.28" y1="9.33" x2="13.28" y2="11.27"/>
    <line x1="18.73" y1="9.33" x2="18.73" y2="15.37"/>
    <line x1="21.45" y1="6.50" x2="21.45" y2="15.37"/>

    <!-- 2. Front-left medium column -->
    <polygon points="5.10,14.10 7.83,11.27 13.28,11.27 16.00,14.10 13.28,16.93 7.83,16.93"/>
    <polyline points="5.10,14.10 5.10,25.50 7.83,28.33 13.28,28.33 16.00,25.50"/>
    <line x1="7.83" y1="16.93" x2="7.83" y2="28.33"/>
    <line x1="13.28" y1="16.93" x2="13.28" y2="28.33"/>

    <!-- 3. Front-right short column -->
    <polygon points="16.00,18.20 18.72,15.37 24.18,15.37 26.90,18.20 24.18,21.03 18.72,21.03"/>
    <polyline points="16.00,18.20 16.00,25.50 18.72,28.33 24.18,28.33 26.90,25.50 26.90,18.20"/>
    <line x1="18.72" y1="21.03" x2="18.72" y2="28.33"/>
    <line x1="24.18" y1="21.03" x2="24.18" y2="28.33"/>
  </g>
</svg>
"""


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

    # 2. Emblem SVG, Transparent Outline SVG & Favicon SVG — true crisp
    #    geometric vectors of the Stepped Basalt Monolith (no embedded rasters).
    emblem_svg_content = monolith_svg("Basalt Emblem", favicon=False)
    outline_svg_content = outline_mark_svg("Basalt Emblem")
    favicon_mark = monolith_svg("Basalt Emblem", favicon=True)
    (ASSETS_BRANDING / "basalt-mark.svg").write_text(emblem_svg_content)
    (RENDERER_ASSETS / "basalt-mark.svg").write_text(emblem_svg_content)
    (ASSETS_BRANDING / "basalt-mark-outline.svg").write_text(outline_svg_content)
    (RENDERER_ASSETS / "basalt-mark-outline.svg").write_text(outline_svg_content)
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
    # Windows & Linux: free-floating transparent Stepped Basalt Monolith
    # rendered directly from vector SVG (no macOS squircle background plate).
    # Generic 1024 master for any tool that auto-discovers build/icon.png.
    render_desktop_vector(1024, DESKTOP_CONTENT).save(APP_ICONS / "icon.png")
    # macOS: Apple's 1024 grid expects a squircle tile inside the 824 px box
    # (100 px transparent margin all round); electron-builder converts it to .icns.
    render_mark(1024, MAC_CONTENT).save(APP_ICONS / "icon-mac.png")

    # Windows: every target-size frame, free-floating transparent silhouette.
    write_desktop_ico(APP_ICONS / "icon.ico", ICO_SIZES)

    # Linux: explicit hicolor set, free-floating transparent silhouette so it
    # sits natively beside Firefox, Docker, and Gemini in app launchers.
    icons_dir = APP_ICONS / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    expected = {f"{size}x{size}.png" for size in LINUX_SIZES}
    for stale in icons_dir.glob("*.png"):
        if stale.name not in expected:
            stale.unlink()
    for size in LINUX_SIZES:
        render_desktop_vector(size, DESKTOP_CONTENT).save(icons_dir / f"{size}x{size}.png")

    # Browser surfaces. favicons are free-floating transparent; apple-touch-icon
    # must stay opaque because iOS fills transparency with black.
    render_desktop_vector(32, DESKTOP_CONTENT).save(RENDERER_PUBLIC / "favicon.png")
    render_mark(180, 0.78, DARK_BG).save(RENDERER_PUBLIC / "apple-touch-icon.png")
    write_desktop_ico(RENDERER_PUBLIC / "favicon.ico", (16, 32, 48))

    # Web + docs browser icons: the same transparent monolith, trimmed to its
    # visible bounds so the mark fills standard tab-icon space at 16/32 px.
    for surface in (WEB_PUBLIC, DOCS_IMG):
        surface.mkdir(parents=True, exist_ok=True)
        (surface / "favicon.svg").write_text(desktop_icon_svg())
        render_favicon(180, 0.78, DARK_BG).save(surface / "apple-touch-icon.png")
        write_favicon_ico(surface / "favicon.ico", (16, 32, 48))
    (WEB_PUBLIC / "img" / "favicon.ico").unlink(missing_ok=True)

    # Docs site marks & favicon: transparent outline SVGs match Docusaurus's
    # manual light/dark toggle without baked square backgrounds.
    DOCS_IMG.mkdir(parents=True, exist_ok=True)
    (DOCS_IMG / "basalt-mark-outline-light.svg").write_text(
        outline_mark_svg(
            "Basalt logo",
            ink="#191b22",
            accent="#d95d24",
            glow_color="#f0753a",
            glow_outer="#d95d24",
        )
    )
    (DOCS_IMG / "basalt-mark-outline-dark.svg").write_text(
        outline_mark_svg(
            "Basalt logo",
            ink="#eceef3",
            accent="#f0753a",
            glow_color="#ff7a33",
            glow_outer="#f05a1a",
        )
    )
    for stale_doc_mark in (
        DOCS_IMG / "basalt-mark-dark.png",
        DOCS_IMG / "basalt-mark-light.png",
    ):
        stale_doc_mark.unlink(missing_ok=True)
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
