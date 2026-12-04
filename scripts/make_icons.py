#!/usr/bin/env python3
"""
Generates the app icons from assets/source/toilet-paper.svg (Noto Emoji U+1F9FB, Apache License 2.0).

  python3 scripts/make_icons.py      # needs Inkscape (SVG rendering) and Pillow

Outputs:
  assets/icon.png                        1024 px, full-bleed pink square (store / iOS / generic icon)
  assets/android-icon-foreground.png     1024 px, transparent, roll inside the adaptive-icon safe zone
  assets/android-icon-background.png     1024 px, solid pink
  assets/android-icon-monochrome.png     1024 px, roll silhouette (Android 13+ themed icons)
  assets/favicon.png                     196 px, rounded pink square
  assets/tv/banner-xhdpi.png             320 x 180 px  Google TV launcher banner, "Pense-Bête" under the roll
  assets/tv/banner-xxxhdpi.png           640 x 360 px  same banner for 4K screens
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
SVG = os.path.join(ROOT, "assets", "source", "toilet-paper.svg")
PINK = (219, 39, 119, 255)  # brand pink (C.pink)
TITLE = "Pense-Bête"
FONTS = [  # first one available wins; any bold rounded/sans font works
    "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]


def out(*parts: str) -> str:
    path = os.path.join(ROOT, "assets", *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def render_roll(px: int) -> Image.Image:
    """Renders the SVG at px x px with Inkscape (sharp at any size)."""
    with tempfile.TemporaryDirectory() as tmp:
        png = os.path.join(tmp, "roll.png")
        subprocess.run(["inkscape", SVG, "--export-type=png", f"--export-filename={png}", "-w", str(px), "-h", str(px)],
                       check=True, capture_output=True)
        return Image.open(png).convert("RGBA")


def centered(canvas: Image.Image, img: Image.Image, top: int | None = None) -> None:
    x = (canvas.width - img.width) // 2
    y = (canvas.height - img.height) // 2 if top is None else top
    canvas.alpha_composite(img, (x, y))


def rounded(img: Image.Image, radius_ratio: float = 0.2) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius=int(img.width * radius_ratio), fill=255)
    res = Image.new("RGBA", img.size, (0, 0, 0, 0))
    res.paste(img, (0, 0), mask)
    return res


def font(size: int) -> ImageFont.FreeTypeFont:
    for f in FONTS:
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    sys.exit("No bold font found: add one to FONTS")


def banner(w: int, h: int) -> Image.Image:
    im = Image.new("RGBA", (w, h), PINK)
    roll_px = int(h * 0.6)
    centered(im, render_roll(roll_px), top=int(h * 0.06))
    f = font(int(h * 0.22))
    d = ImageDraw.Draw(im)
    tw = d.textlength(TITLE, font=f)
    d.text(((w - tw) / 2, h * 0.68), TITLE, font=f, fill="white")
    return im


def main() -> None:
    # Store / generic icon: opaque, full bleed (the platforms apply their own mask)
    icon = Image.new("RGBA", (1024, 1024), PINK)
    centered(icon, render_roll(660))
    icon.convert("RGB").save(out("icon.png"))

    # Android adaptive icon: 108 dp canvas, only the central 66 dp circle is always visible
    fg = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    centered(fg, render_roll(560))
    fg.save(out("android-icon-foreground.png"))
    Image.new("RGBA", (1024, 1024), PINK).save(out("android-icon-background.png"))
    mono = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    roll = render_roll(560)
    silhouette = Image.new("RGBA", roll.size, (0, 0, 0, 255))
    silhouette.putalpha(roll.getchannel("A"))
    centered(mono, silhouette)
    mono.save(out("android-icon-monochrome.png"))

    # Web favicon
    fav = Image.new("RGBA", (196, 196), PINK)
    centered(fav, render_roll(140))
    rounded(fav).save(out("favicon.png"))

    # Google TV launcher banner (320 x 180 at xhdpi)
    banner(320, 180).save(out("tv", "banner-xhdpi.png"))
    banner(640, 360).save(out("tv", "banner-xxxhdpi.png"))
    print("Icons written to assets/")


if __name__ == "__main__":
    main()
