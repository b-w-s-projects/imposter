"""Generate app icons: a white question mark on a violet field. Run: python3 tools/make_icons.py"""
from PIL import Image, ImageDraw, ImageFont
import os

SS = 8
BG = (124, 92, 255, 255)
OUT = os.path.join(os.path.dirname(__file__), "..", "icons")
FONTS = ("/System/Library/Fonts/SFNSRounded.ttf", "/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/HelveticaNeue.ttc")


def icon(size):
    px = size * SS
    img = Image.new("RGBA", (px, px), BG)
    d = ImageDraw.Draw(img)
    font = None
    for f in FONTS:
        try:
            font = ImageFont.truetype(f, int(px * 0.66))
            try:
                font.set_variation_by_name("Bold")
            except Exception:
                pass
            break
        except OSError:
            continue
    if font is None:
        raise SystemExit("no usable system font found")
    box = d.textbbox((0, 0), "?", font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((px - w) / 2 - box[0], (px - h) / 2 - box[1]), "?", font=font, fill=(255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for s in (180, 192, 512):
        p = os.path.join(OUT, f"icon-{s}.png")
        icon(s).save(p, "PNG", optimize=True)
        print("wrote", os.path.basename(p))
