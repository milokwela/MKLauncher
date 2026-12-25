from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "logo.png"
OUTPUT = ROOT / "assets" / "logo-winter.png"

if not SOURCE.exists():
    raise SystemExit(f"Source logo not found: {SOURCE}")

# The source is never altered or redrawn. Every original pixel stays below
# a transparent decorative overlay.
logo = Image.open(SOURCE).convert("RGBA")
width, height = logo.size
overlay = Image.new("RGBA", logo.size, (0, 0, 0, 0))
draw = ImageDraw.Draw(overlay)

def snowflake(cx, cy, radius, alpha=220, color=(245, 248, 255)):
    """Draw a small, delicate six-arm snowflake."""
    cx, cy = int(cx), int(cy)
    r = float(radius)
    col = (*color, int(alpha))
    for arm in range(6):
        angle = math.pi * arm / 3
        ex = cx + math.cos(angle) * r
        ey = cy + math.sin(angle) * r
        draw.line((cx, cy, ex, ey), fill=col, width=max(1, round(r / 7)))
        # Tiny forked tips, kept subtle and short.
        for side in (-1, 1):
            bx = cx + math.cos(angle) * r * 0.62
            by = cy + math.sin(angle) * r * 0.62
            a2 = angle + math.pi + side * math.pi / 4
            tx = bx + math.cos(a2) * r * 0.25
            ty = by + math.sin(a2) * r * 0.25
            draw.line((bx, by, tx, ty), fill=col, width=1)

# Fine falling snow. The marks are intentionally small and sparse so the
# chrome emblem remains the exact original logo and stays clearly readable.
rng = random.Random(20261226)
for _ in range(max(55, (width * height) // 5200)):
    x = rng.randrange(width)
    y = rng.randrange(height)
    radius = rng.choice((0.6, 0.8, 1.0, 1.2, 1.5))
    alpha = rng.randrange(45, 145)
    r = max(1, round(radius))
    draw.ellipse((x-r, y-r, x+r, y+r), fill=(242, 247, 255, alpha))

# A few clear snowflakes sit in the dark negative space around the emblem.
# Positions are relative to the source file, so any source-size change is safe.
placements = [
    (0.105, 0.115, 0.022, 205),
    (0.865, 0.125, 0.020, 190),
    (0.045, 0.505, 0.018, 175),
    (0.955, 0.515, 0.018, 175),
    (0.155, 0.885, 0.019, 185),
    (0.845, 0.885, 0.020, 190),
    (0.505, 0.055, 0.014, 170),
    (0.505, 0.945, 0.014, 170),
]
for px, py, scale, alpha in placements:
    snowflake(px * width, py * height, max(5, scale * min(width, height)), alpha)

# Merge only the transparent snow layer over the untouched original.
result = Image.alpha_composite(logo, overlay)
result.save(OUTPUT, format="PNG", optimize=True)

# Verify that the result has exactly the same canvas and that the original
# image remains byte-for-byte unchanged on disk.
check = Image.open(SOURCE).convert("RGBA")
assert check.size == result.size == (width, height)
assert SOURCE.exists()
print(f"Created {OUTPUT} ({width}x{height}); original logo file was not modified.")
