from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
SOURCE = ASSETS / "logo.png"
OUTPUT = ASSETS / "logo-winter.png"
ICON = ASSETS / "icon.ico"
ICON_WINTER = ASSETS / "icon-winter.ico"

if not SOURCE.exists():
    raise SystemExit(f"Source logo not found: {SOURCE}")

# Keep the real logo untouched. We only composite a transparent snow layer.
logo = Image.open(SOURCE).convert("RGBA")
width, height = logo.size
overlay = Image.new("RGBA", logo.size, (0, 0, 0, 0))
draw = ImageDraw.Draw(overlay)

def snowflake(cx, cy, radius, alpha=220, color=(245, 248, 255)):
    """Draw a small, detailed six-arm snowflake."""
    cx, cy = int(cx), int(cy)
    r = float(radius)
    col = (*color, int(alpha))
    for arm in range(6):
        angle = math.pi * arm / 3
        ex = cx + math.cos(angle) * r
        ey = cy + math.sin(angle) * r
        draw.line((cx, cy, ex, ey), fill=col, width=max(1, round(r / 7)))
        for side in (-1, 1):
            bx = cx + math.cos(angle) * r * 0.62
            by = cy + math.sin(angle) * r * 0.62
            a2 = angle + math.pi + side * math.pi / 4
            tx = bx + math.cos(a2) * r * 0.25
            ty = by + math.sin(a2) * r * 0.25
            draw.line((bx, by, tx, ty), fill=col, width=1)

rng = random.Random(20261226)

# About five times more fine snow than the first winter version.
dot_count = max(300, (width * height) // 850)
for _ in range(dot_count):
    x = rng.randrange(width)
    y = rng.randrange(height)
    radius = rng.choice((0.6, 0.8, 1.0, 1.2, 1.5, 1.8))
    alpha = rng.randrange(55, 175)
    r = max(1, round(radius))
    draw.ellipse((x-r, y-r, x+r, y+r), fill=(242, 247, 255, alpha))

# A few more clearly visible flakes, kept out of the center of the emblem.
placements = [
    (0.075, 0.105, 0.021, 220), (0.925, 0.105, 0.021, 220),
    (0.045, 0.305, 0.016, 190), (0.955, 0.315, 0.016, 190),
    (0.035, 0.535, 0.018, 205), (0.965, 0.545, 0.018, 205),
    (0.105, 0.835, 0.020, 215), (0.895, 0.835, 0.020, 215),
    (0.285, 0.055, 0.012, 175), (0.715, 0.055, 0.012, 175),
    (0.285, 0.945, 0.012, 175), (0.715, 0.945, 0.012, 175),
]
for px, py, scale, alpha in placements:
    snowflake(px * width, py * height, max(5, scale * min(width, height)), alpha)

winter = Image.alpha_composite(logo, overlay)
winter.save(OUTPUT, format="PNG", optimize=True)

# Build the Windows shortcut/app icon from the exact winter logo overlay.
# Fit inside a transparent square; no cropping or redrawing of the emblem.
icon_side = 256
canvas = Image.new("RGBA", (icon_side, icon_side), (0, 0, 0, 0))
thumb = ImageOps.contain(winter, (224, 224), method=Image.Resampling.LANCZOS)
canvas.alpha_composite(thumb, ((icon_side - thumb.width) // 2, (icon_side - thumb.height) // 2))
canvas.save(ICON, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
canvas.save(ICON_WINTER, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

assert Image.open(SOURCE).size == winter.size == (width, height)
print(f"Created {OUTPUT}, {ICON}, and {ICON_WINTER}; original logo remains unchanged.")
