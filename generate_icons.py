"""Generate "Activity-Ring Aquarium" PWA & iOS icons (SVG + anti-aliased PNGs).

Dependencies:
    pip install pillow

Outputs (inside OUTPUT_DIR, default: ./assets/icons):
    - icon.svg
    - icon-512.png
    - icon-192.png
    - icon-maskable-512.png
    - apple-touch-icon-180.png
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Callable, List, Tuple

from PIL import Image, ImageDraw

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
OUTPUT_DIR = Path("assets/icons")
THEME = "dark"  # "dark" (deep ocean teal) or "light" (soft aqua)
RING_PROGRESS = (0.78, 0.86, 0.68)  # (calories_coral, water_aqua, steps_mint)
CANVAS = 512
SUPERSAMPLE = 4  # 4x rendering for razor-sharp anti-aliased PNG edges

Color = Tuple[int, int, int]
ColorA = Tuple[int, int, int, int]
Point = Tuple[float, float]

THEMES = {
    "dark": {
        "bg_top": (11, 43, 58),
        "bg_bottom": (15, 84, 106),
        "bg_glow": (42, 188, 212, 52),
        "track": (255, 255, 255, 26),
        "ring_calories": ((255, 102, 74), (255, 166, 84)),   # coral -> warm peach
        "ring_water": ((34, 211, 238), (6, 166, 212)),       # bright aqua -> cyan
        "ring_steps": ((52, 211, 153), (16, 178, 129)),      # mint -> emerald
        "water_top": (56, 189, 248),
        "water_bottom": (9, 72, 108),
        "water_rim": (255, 255, 255, 92),
        "sand_back": (14, 114, 138, 160),
        "sand_front": (235, 214, 178),
        "seaweed": (18, 142, 134, 175),
        "fish_top": (255, 182, 72),
        "fish_bottom": (248, 102, 42),
        "fin_color": (242, 104, 42),
        "pectoral_color": (255, 214, 136, 210),
        "eye_color": (12, 38, 52),
        "glass_shine": (255, 255, 255, 96),
        "bubble_stroke": (255, 255, 255, 210),
        "bubble_fill": (255, 255, 255, 48),
    },
    "light": {
        "bg_top": (238, 250, 252),
        "bg_bottom": (205, 238, 242),
        "bg_glow": (255, 255, 255, 125),
        "track": (14, 78, 94, 28),
        "ring_calories": ((248, 104, 76), (255, 156, 74)),
        "ring_water": ((6, 182, 212), (14, 116, 144)),
        "ring_steps": ((16, 185, 129), (5, 150, 105)),
        "water_top": (84, 206, 232),
        "water_bottom": (14, 112, 148),
        "water_rim": (255, 255, 255, 165),
        "sand_back": (20, 136, 158, 155),
        "sand_front": (240, 222, 188),
        "seaweed": (16, 148, 138, 175),
        "fish_top": (255, 182, 72),
        "fish_bottom": (246, 100, 40),
        "fin_color": (240, 102, 42),
        "pectoral_color": (255, 216, 138, 215),
        "eye_color": (12, 38, 52),
        "glass_shine": (255, 255, 255, 120),
        "bubble_stroke": (255, 255, 255, 225),
        "bubble_fill": (255, 255, 255, 68),
    },
}

# Concentric ring specs: (radius, stroke_width, color_key, progress_index)
# Outer edge = 192 + 12 = 204px (~10.2% clean margin on 512x512 canvas)
RINGS = [
    (192.0, 24.0, "ring_calories", 0),
    (160.0, 24.0, "ring_water", 1),
    (128.0, 24.0, "ring_steps", 2),
]
TANK_RADIUS = 100.0


# ---------------------------------------------------------------------------
# Color & geometry helpers
# ---------------------------------------------------------------------------
def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_rgb(c1: Color, c2: Color, t: float) -> Color:
    return (
        round(lerp(c1[0], c2[0], t)),
        round(lerp(c1[1], c2[1], t)),
        round(lerp(c1[2], c2[2], t)),
    )


def hex_rgb(c: Color) -> str:
    return f"#{c[0]:02x}{c[1]:02x}{c[2]:02x}"


def rgba_css(c: ColorA) -> str:
    return f"rgba({c[0]},{c[1]},{c[2]},{c[3] / 255:.3f})"


def cubic_bezier(p0: Point, p1: Point, p2: Point, p3: Point, steps: int = 36) -> List[Point]:
    pts: List[Point] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (mt**3) * p0[0] + 3 * (mt**2) * t * p1[0] + 3 * mt * (t**2) * p2[0] + (t**3) * p3[0]
        y = (mt**3) * p0[1] + 3 * (mt**2) * t * p1[1] + 3 * mt * (t**2) * p2[1] + (t**3) * p3[1]
        pts.append((x, y))
    return pts


def transform_pts(pts: List[Point], cx: float, cy: float, scale: float) -> List[Point]:
    return [((x - 256.0) * scale + cx, (y - 256.0) * scale + cy) for x, y in pts]


def arc_point(cx: float, cy: float, r: float, deg: float) -> Point:
    rad = math.radians(deg)
    return (cx + r * math.cos(rad), cy + r * math.sin(rad))


def composite_layer(base: Image.Image, draw_fn: Callable[[ImageDraw.ImageDraw], None]) -> Image.Image:
    """Draw onto a transparent layer and properly alpha-composite over base."""
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer))
    return Image.alpha_composite(base, layer)


def vertical_gradient(w: int, h: int, top: Color, bottom: Color) -> Image.Image:
    grad = Image.new("RGBA", (w, h))
    px = ImageDraw.Draw(grad)
    for y in range(h):
        t = y / max(h - 1, 1)
        px.line([(0, y), (w, y)], fill=(*lerp_rgb(top, bottom, t), 255))
    return grad


def radial_glow(size: int, center: Point, radius: float, color_a: ColorA) -> Image.Image:
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    steps = 48
    for i in range(steps, 0, -1):
        frac = i / steps
        r = radius * frac
        alpha = round(color_a[3] * ((1.0 - frac) ** 1.8))
        if alpha <= 0:
            continue
        draw.ellipse(
            [center[0] - r, center[1] - r, center[0] + r, center[1] + r],
            fill=(color_a[0], color_a[1], color_a[2], alpha),
        )
    return layer


# ---------------------------------------------------------------------------
# Fish & aquarium vector paths (single source of truth for SVG + PNG)
# ---------------------------------------------------------------------------
def fish_body_poly() -> List[Point]:
    # Rounded, sleek goldfish body (soft snout, full mid-section)
    upper = cubic_bezier((309, 256), (309, 232), (262, 210), (226, 253))
    lower = cubic_bezier((226, 253), (262, 298), (309, 279), (309, 256))
    return upper + lower[1:]


def fish_tail_poly() -> List[Point]:
    p1 = cubic_bezier((233, 248), (216, 227), (195, 222), (189, 236))
    p2 = cubic_bezier((189, 236), (187, 245), (199, 253), (206, 256))
    p3 = cubic_bezier((206, 256), (199, 259), (187, 268), (190, 277))
    p4 = cubic_bezier((190, 277), (196, 290), (218, 282), (233, 263))
    return p1 + p2[1:] + p3[1:] + p4[1:]


def fish_dorsal_poly() -> List[Point]:
    p1 = cubic_bezier((276, 233), (268, 209), (247, 210), (239, 224))
    p2 = cubic_bezier((239, 224), (246, 230), (252, 238), (255, 243))
    return p1 + p2[1:]


def fish_ventral_poly() -> List[Point]:
    p1 = cubic_bezier((263, 278), (254, 298), (241, 296), (238, 286))
    p2 = cubic_bezier((238, 286), (242, 279), (250, 275), (256, 274))
    return p1 + p2[1:]


def fish_pectoral_poly() -> List[Point]:
    p1 = cubic_bezier((268, 262), (251, 265), (246, 278), (254, 282))
    p2 = cubic_bezier((254, 282), (265, 284), (274, 273), (272, 264))
    return p1 + p2[1:]


def seaweed_left_poly() -> List[Point]:
    p1 = cubic_bezier((185, 342), (177, 318), (191, 296), (184, 274))
    p2 = cubic_bezier((184, 274), (192, 276), (200, 298), (194, 342))
    return p1 + p2[1:]


def seaweed_right_poly() -> List[Point]:
    p1 = cubic_bezier((202, 344), (198, 326), (212, 311), (208, 296))
    p2 = cubic_bezier((208, 296), (214, 299), (218, 316), (211, 344))
    return p1 + p2[1:]


def sand_back_poly() -> List[Point]:
    curve = cubic_bezier((146, 312), (206, 296), (300, 326), (366, 306))
    return curve + [(366, 372), (146, 372)]


def sand_front_poly() -> List[Point]:
    curve = cubic_bezier((146, 324), (214, 340), (292, 310), (366, 324))
    return curve + [(366, 372), (146, 372)]


BUBBLES = [
    (318.0, 222.0, 8.0),
    (328.0, 202.0, 5.2),
    (308.0, 198.0, 3.5),
]


# ---------------------------------------------------------------------------
# PNG renderer (4x supersampled Pillow with proper layer alpha-compositing)
# ---------------------------------------------------------------------------
def draw_thick_arc(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    radius: float,
    width: float,
    start_deg: float,
    sweep_deg: float,
    c_start: Color,
    c_end: Color,
    alpha: int = 255,
) -> None:
    steps = max(240, round(abs(sweep_deg) * 2.5))
    half = width / 2.0
    for i in range(steps + 1):
        t = i / steps
        ang = start_deg + sweep_deg * t
        px, py = arc_point(cx, cy, radius, ang)
        col = (*lerp_rgb(c_start, c_end, t), alpha)
        draw.ellipse([px - half, py - half, px + half, py + half], fill=col)


def render_png(size: int, content_scale: float = 1.0, theme_name: str = THEME) -> Image.Image:
    palette = THEMES[theme_name]
    s = size * SUPERSAMPLE
    u = s / CANVAS
    cx = s / 2.0
    cy = s / 2.0
    sc = content_scale * u

    # 1. Full-bleed opaque background gradient + soft center glow
    img = vertical_gradient(s, s, palette["bg_top"], palette["bg_bottom"])
    glow = radial_glow(s, (cx, cy - 28 * u), 300 * u, palette["bg_glow"])
    img = Image.alpha_composite(img, glow)

    # 2. Concentric Activity Rings (track + gradient active arc on separate layers)
    for radius, stroke, col_key, p_idx in RINGS:
        r_px = radius * sc
        w_px = stroke * sc
        img = composite_layer(
            img,
            lambda d, r=r_px, w=w_px: d.ellipse(
                [cx - r - w / 2, cy - r - w / 2, cx + r + w / 2, cy + r + w / 2],
                outline=palette["track"],
                width=max(1, round(w)),
            ),
        )
        sweep = 360.0 * RING_PROGRESS[p_idx]
        c1, c2 = palette[col_key]
        img = composite_layer(
            img,
            lambda d, r=r_px, w=w_px, sw=sweep, a=c1, b=c2: draw_thick_arc(
                d, cx, cy, r, w, -90.0, sw, a, b
            ),
        )

    # 3. Inner Aquarium Circle (clipped composite)
    tank_r = TANK_RADIUS * sc
    tank_mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(tank_mask).ellipse(
        [cx - tank_r, cy - tank_r, cx + tank_r, cy + tank_r], fill=255
    )

    tank_content = vertical_gradient(s, s, palette["water_top"], palette["water_bottom"])
    top_glow = radial_glow(s, (cx - 18 * sc, cy - 60 * sc), 98 * sc, (255, 255, 255, 78))
    tank_content = Image.alpha_composite(tank_content, top_glow)

    # Translucent back sand dune & seaweed (composited properly)
    tank_content = composite_layer(
        tank_content,
        lambda d: d.polygon(transform_pts(sand_back_poly(), cx, cy, sc), fill=palette["sand_back"]),
    )
    tank_content = composite_layer(
        tank_content,
        lambda d: d.polygon(transform_pts(seaweed_left_poly(), cx, cy, sc), fill=palette["seaweed"]),
    )
    tank_content = composite_layer(
        tank_content,
        lambda d: d.polygon(transform_pts(seaweed_right_poly(), cx, cy, sc), fill=palette["seaweed"]),
    )

    # Opaque foreground sand bed + back fins
    td = ImageDraw.Draw(tank_content)
    td.polygon(transform_pts(sand_front_poly(), cx, cy, sc), fill=(*palette["sand_front"], 255))
    fin_rgba = (*palette["fin_color"], 255)
    td.polygon(transform_pts(fish_tail_poly(), cx, cy, sc), fill=fin_rgba)
    td.polygon(transform_pts(fish_dorsal_poly(), cx, cy, sc), fill=fin_rgba)
    td.polygon(transform_pts(fish_ventral_poly(), cx, cy, sc), fill=fin_rgba)

    # Fish body with warm vertical gradient clipped to body polygon
    body_pts = transform_pts(fish_body_poly(), cx, cy, sc)
    body_mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(body_mask).polygon(body_pts, fill=255)
    fish_grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ys = [p[1] for p in body_pts]
    y_min, y_max = max(0, int(min(ys))), min(s - 1, int(max(ys)))
    fg_draw = ImageDraw.Draw(fish_grad)
    for y in range(y_min, y_max + 1):
        t = (y - y_min) / max(y_max - y_min, 1)
        fg_draw.line([(0, y), (s, y)], fill=(*lerp_rgb(palette["fish_top"], palette["fish_bottom"], t), 255))
    tank_content.paste(fish_grad, (0, 0), body_mask)

    # Translucent pectoral fin overlapping lower body
    tank_content = composite_layer(
        tank_content,
        lambda d: d.polygon(transform_pts(fish_pectoral_poly(), cx, cy, sc), fill=palette["pectoral_color"]),
    )

    # Clean dark eye + crisp white specular dot
    td = ImageDraw.Draw(tank_content)
    ex = (291.0 - 256.0) * sc + cx
    ey = (249.0 - 256.0) * sc + cy
    er = 6.5 * sc
    td.ellipse([ex - er, ey - er, ex + er, ey + er], fill=(*palette["eye_color"], 255))
    hr = 2.3 * sc
    hx, hy = ex + 2.2 * sc, ey - 2.2 * sc
    td.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=(255, 255, 255, 255))

    # Crisp translucent rising bubbles (separate layers so fill & highlight blend cleanly)
    for bx_svg, by_svg, br_svg in BUBBLES:
        bx = (bx_svg - 256.0) * sc + cx
        by = (by_svg - 256.0) * sc + cy
        br = br_svg * sc
        bw = max(1, round(1.8 * sc))
        tank_content = composite_layer(
            tank_content,
            lambda d, x=bx, y=by, r=br, w=bw: d.ellipse(
                [x - r, y - r, x + r, y + r],
                fill=palette["bubble_fill"],
                outline=palette["bubble_stroke"],
                width=w,
            ),
        )
        shr = br * 0.28
        shx, shy = bx - br * 0.32, by - br * 0.32
        tank_content = composite_layer(
            tank_content,
            lambda d, x=shx, y=shy, r=shr: d.ellipse(
                [x - r, y - r, x + r, y + r],
                fill=(255, 255, 255, 215),
            ),
        )

    # Rounded-cap glass highlight arc
    shine_layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    shine_c = palette["glass_shine"]
    draw_thick_arc(
        ImageDraw.Draw(shine_layer),
        cx,
        cy,
        tank_r - 10.5 * sc,
        6.2 * sc,
        204.0,
        44.0,
        shine_c[:3],
        shine_c[:3],
        alpha=255,
    )
    r_ch, g_ch, b_ch, a_ch = shine_layer.split()
    a_ch = a_ch.point(lambda v: round(v * (shine_c[3] / 255.0)))
    tank_content = Image.alpha_composite(tank_content, Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch)))

    # Composite circular aquarium window into full-bleed background
    img.paste(tank_content, (0, 0), tank_mask)

    # Delicate translucent glass rim around the aquarium window
    rim_w = max(1, round(2.6 * sc))
    img = composite_layer(
        img,
        lambda d: d.ellipse(
            [cx - tank_r, cy - tank_r, cx + tank_r, cy + tank_r],
            outline=palette["water_rim"],
            width=rim_w,
        ),
    )

    # Convert to RGB (opaque full-bleed, recommended for iOS apple-touch-icon)
    return img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)


# ---------------------------------------------------------------------------
# SVG exporter (matching geometry & colors)
# ---------------------------------------------------------------------------
def arc_svg_path(cx: float, cy: float, r: float, start_deg: float, sweep_deg: float) -> str:
    sx, sy = arc_point(cx, cy, r, start_deg)
    ex, ey = arc_point(cx, cy, r, start_deg + sweep_deg)
    large_arc = 1 if abs(sweep_deg) > 180.0 else 0
    return f"M {sx:.2f} {sy:.2f} A {r:.2f} {r:.2f} 0 {large_arc} 1 {ex:.2f} {ey:.2f}"


def build_svg(theme_name: str = THEME) -> str:
    p = THEMES[theme_name]
    shine_r = TANK_RADIUS - 10.5

    def poly_d(pts: List[Point]) -> str:
        first = f"M {pts[0][0]:.2f} {pts[0][1]:.2f}"
        rest = " ".join(f"L {x:.2f} {y:.2f}" for x, y in pts[1:])
        return f"{first} {rest} Z"

    ring_defs = []
    ring_els = []
    for idx, (radius, stroke, col_key, p_idx) in enumerate(RINGS):
        c1, c2 = p[col_key]
        sweep = 360.0 * RING_PROGRESS[p_idx]
        ring_defs.append(
            f'    <linearGradient id="ringGrad{idx}" x1="0%" y1="0%" x2="100%" y2="100%">\n'
            f'      <stop offset="0%" stop-color="{hex_rgb(c1)}" />\n'
            f'      <stop offset="100%" stop-color="{hex_rgb(c2)}" />\n'
            f'    </linearGradient>'
        )
        ring_els.append(
            f'  <circle cx="256" cy="256" r="{radius:.1f}" fill="none" '
            f'stroke="{rgba_css(p["track"])}" stroke-width="{stroke:.1f}" />\n'
            f'  <path d="{arc_svg_path(256, 256, radius, -90.0, sweep)}" fill="none" '
            f'stroke="url(#ringGrad{idx})" stroke-width="{stroke:.1f}" stroke-linecap="round" />'
        )

    bubble_els = []
    for bx, by, br in BUBBLES:
        shr = br * 0.28
        bubble_els.append(
            f'    <circle cx="{bx:.1f}" cy="{by:.1f}" r="{br:.1f}" fill="{rgba_css(p["bubble_fill"])}" '
            f'stroke="{rgba_css(p["bubble_stroke"])}" stroke-width="1.8" />\n'
            f'    <circle cx="{bx - br * 0.32:.2f}" cy="{by - br * 0.32:.2f}" r="{shr:.2f}" '
            f'fill="rgba(255,255,255,0.84)" />'
        )

    shine_path = arc_svg_path(256, 256, shine_r, 204.0, 44.0)

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="{hex_rgb(p['bg_top'])}" />
      <stop offset="100%" stop-color="{hex_rgb(p['bg_bottom'])}" />
    </linearGradient>
    <radialGradient id="bgGlow" cx="50%" cy="44%" r="58%">
      <stop offset="0%" stop-color="{rgba_css(p['bg_glow'])}" />
      <stop offset="100%" stop-color="rgba(0,0,0,0)" />
    </radialGradient>
    <linearGradient id="waterGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="{hex_rgb(p['water_top'])}" />
      <stop offset="100%" stop-color="{hex_rgb(p['water_bottom'])}" />
    </linearGradient>
    <radialGradient id="topGlow" cx="44%" cy="32%" r="36%">
      <stop offset="0%" stop-color="rgba(255,255,255,0.30)" />
      <stop offset="100%" stop-color="rgba(255,255,255,0)" />
    </radialGradient>
    <linearGradient id="fishGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="{hex_rgb(p['fish_top'])}" />
      <stop offset="100%" stop-color="{hex_rgb(p['fish_bottom'])}" />
    </linearGradient>
{chr(10).join(ring_defs)}
    <clipPath id="tankClip">
      <circle cx="256" cy="256" r="{TANK_RADIUS:.1f}" />
    </clipPath>
  </defs>

  <!-- Full-bleed background (iOS/Android apply corner masks automatically) -->
  <rect width="512" height="512" fill="url(#bgGrad)" />
  <rect width="512" height="512" fill="url(#bgGlow)" />

  <!-- Concentric Activity Rings: Calories (Coral), Water (Aqua), Steps (Mint) -->
{chr(10).join(ring_els)}

  <!-- Central Aquarium -->
  <g clip-path="url(#tankClip)">
    <rect x="152" y="152" width="208" height="208" fill="url(#waterGrad)" />
    <rect x="152" y="152" width="208" height="208" fill="url(#topGlow)" />
    <path d="{poly_d(sand_back_poly())}" fill="{rgba_css(p['sand_back'])}" />
    <path d="{poly_d(seaweed_left_poly())}" fill="{rgba_css(p['seaweed'])}" />
    <path d="{poly_d(seaweed_right_poly())}" fill="{rgba_css(p['seaweed'])}" />
    <path d="{poly_d(sand_front_poly())}" fill="{hex_rgb(p['sand_front'])}" />

    <!-- Fish fins -->
    <path d="{poly_d(fish_tail_poly())}" fill="{hex_rgb(p['fin_color'])}" />
    <path d="{poly_d(fish_dorsal_poly())}" fill="{hex_rgb(p['fin_color'])}" />
    <path d="{poly_d(fish_ventral_poly())}" fill="{hex_rgb(p['fin_color'])}" />

    <!-- Fish body -->
    <path d="{poly_d(fish_body_poly())}" fill="url(#fishGrad)" />
    <path d="{poly_d(fish_pectoral_poly())}" fill="{rgba_css(p['pectoral_color'])}" />

    <!-- Eye -->
    <circle cx="291" cy="249" r="6.5" fill="{hex_rgb(p['eye_color'])}" />
    <circle cx="293.2" cy="246.8" r="2.3" fill="#ffffff" />

    <!-- Bubbles -->
{chr(10).join(bubble_els)}

    <!-- Glass highlight -->
    <path d="{shine_path}" fill="none" stroke="{rgba_css(p['glass_shine'])}" stroke-width="6.2" stroke-linecap="round" />
  </g>
  <circle cx="256" cy="256" r="{TANK_RADIUS:.1f}" fill="none" stroke="{rgba_css(p['water_rim'])}" stroke-width="2.6" />
</svg>
"""


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    svg_path = OUTPUT_DIR / "icon.svg"
    svg_path.write_text(build_svg(THEME), encoding="utf-8")

    # Standard icons (full-bleed) + safe-zone scaled maskable icon for Android
    targets = [
        ("apple-touch-icon-180.png", 180, 1.0),
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.78),
    ]

    for filename, size, scale in targets:
        out_path = OUTPUT_DIR / filename
        render_png(size, content_scale=scale, theme_name=THEME).save(out_path, "PNG", optimize=True)
        print(f"Saved {out_path} ({size}x{size}, scale={scale})")

    print(f"Saved {svg_path}")


if __name__ == "__main__":
    main()
