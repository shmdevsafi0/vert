#!/usr/bin/env python3
"""
Génère l'identité image du portail الكشافة (vert et olive) à partir du logo de
section, sans dépendance npm ni service externe.

Sorties :
  public/assets/logos/kachafa.png           (normalisé, 1024 px max)
  public/favicon.ico                           (16 → 64 px)
  public/icons/icon-192.png / icon-512.png     (PWA / manifest)
  public/og-image.png                          (1200 × 630, partage social)
  android/app/src/main/res/mipmap-*/ic_launcher.png
  android/app/src/main/res/mipmap-*/ic_launcher_round.png
  android/app/src/main/res/mipmap-*/ic_launcher_foreground.png
  android/app/src/main/res/drawable-nodpi/splash_logo.png

Prérequis : Pillow (`pip install Pillow`). Aucun autre paquet.

Usage :
  python3 scripts/make_icons.py [logo.png]
"""

from __future__ import annotations

import io
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PRIMARY = (21, 128, 61)  # #15803D
PRIMARY_DARK = (20, 83, 45)  # #14532D
OLIVE = (77, 124, 15)  # #4D7C0F
LIME = (132, 204, 22)  # #84CC16

LOGO = os.path.join(ROOT, "public", "assets", "logos", "kachafa.png")

MIPMAPS = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
ARABIC_FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf",
]


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def arabic_font(size: int) -> ImageFont.FreeTypeFont:
    for path in ARABIC_FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return font(size)


def fit(im: Image.Image, box: int) -> Image.Image:
    """Redimensionne en conservant le ratio, côté le plus long = box."""
    copy = im.copy()
    copy.thumbnail((box, box), Image.LANCZOS)
    return copy


def gradient(size: tuple[int, int], start: tuple[int, int, int], end: tuple[int, int, int]) -> Image.Image:
    w, h = size
    base = Image.new("RGB", size, start)
    top = Image.new("RGB", size, end)
    mask = Image.new("L", size)
    md = ImageDraw.Draw(mask)
    for x in range(w):
        md.line([(x, 0), (x, h)], fill=int(255 * x / max(1, w - 1)))
    base.paste(top, (0, 0), mask)
    return base


def on_gradient(logo: Image.Image, size: int, ratio: float = 0.84) -> Image.Image:
    """Logo posé sur une carte blanche arrondie, elle-même sur le dégradé.

    Le logo de section peut porter une ombre douce intégrée : une carte blanche
    évite que cette ombre ne se voie comme un losange sur le dégradé.
    """
    bg = gradient((size, size), PRIMARY, OLIVE).convert("RGBA")
    card_size = int(size * ratio)
    pad = max(2, int(card_size * 0.07))
    card = Image.new("RGBA", (card_size, card_size), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle(
        [0, 0, card_size - 1, card_size - 1],
        radius=int(card_size * 0.2),
        fill=(255, 255, 255, 255),
    )
    inner = fit(logo, card_size - 2 * pad)
    card.alpha_composite(inner, ((card_size - inner.width) // 2, (card_size - inner.height) // 2))
    bg.alpha_composite(card, ((size - card_size) // 2, (size - card_size) // 2))
    return bg


def make_og_image(logo: Image.Image) -> Image.Image:
    W, H = 1200, 630
    img = gradient((W, H), PRIMARY, OLIVE).convert("RGBA")

    # Cercles décoratifs discrets.
    deco = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    dd.ellipse([780, -260, 1420, 380], fill=(255, 255, 255, 14))
    dd.ellipse([-180, 360, 420, 960], fill=(255, 255, 255, 10))
    img.alpha_composite(deco)

    # Carte blanche du logo.
    card_size = 356
    card = Image.new("RGBA", (card_size, card_size), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle([0, 0, card_size - 1, card_size - 1], radius=64, fill=(255, 255, 255, 255))
    inner = fit(logo, int(card_size * 0.84))
    card.alpha_composite(inner, ((card_size - inner.width) // 2, (card_size - inner.height) // 2))
    img.alpha_composite(card, (92, (H - card_size) // 2))

    d = ImageDraw.Draw(img)
    x = 504
    d.text((x, 150), "SHM KACHAFA", font=font(64), fill=(255, 255, 255, 255))
    d.text((x, 244), "Scoutisme Hassaniya Marocain", font=font(32), fill=(220, 252, 231, 255))

    d.rounded_rectangle([x + 2, 304, x + 140, 312], radius=4, fill=(*LIME, 255))

    d.text((x, 348), "Portail Kachafa", font=font(44), fill=(255, 255, 255, 255))
    d.text((x, 414), "Édition vert & olive", font=font(28), fill=(187, 247, 208, 255))
    d.text((x + 230, 406), "بوابة الكشافة", font=arabic_font(30), fill=(187, 247, 208, 255))

    # Bande basse de marque.
    d.rectangle([0, H - 12, W, H], fill=(*LIME, 255))
    return img.convert("RGB")


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else LOGO
    if not os.path.exists(src):
        print(f"Logo introuvable : {src}", file=sys.stderr)
        return 1

    logo = Image.open(src).convert("RGBA")
    logo = fit(logo, 1024)
    logo.save(LOGO)

    icons_dir = os.path.join(ROOT, "public", "icons")
    os.makedirs(icons_dir, exist_ok=True)

    on_gradient(logo, 192, 0.78).save(os.path.join(icons_dir, "icon-192.png"))
    on_gradient(logo, 512, 0.78).save(os.path.join(icons_dir, "icon-512.png"))

    # favicon multi-résolutions (16 → 64 px).
    fav_sizes = [16, 32, 48, 64]
    fav = on_gradient(logo, 64, 0.80)
    fav.save(
        os.path.join(ROOT, "public", "favicon.ico"),
        format="ICO",
        sizes=[(s, s) for s in fav_sizes],
        append_images=[on_gradient(logo, s, 0.80) for s in fav_sizes],
    )

    make_og_image(logo).save(os.path.join(ROOT, "public", "og-image.png"), optimize=True)

    # Android : icônes legacy + adaptive foreground + splash.
    for density, (legacy, fg) in MIPMAPS.items():
        out = os.path.join(ROOT, "android", "app", "src", "main", "res", f"mipmap-{density}")
        os.makedirs(out, exist_ok=True)
        on_gradient(logo, legacy, 0.80).save(os.path.join(out, "ic_launcher.png"))
        round_icon = on_gradient(logo, legacy, 0.80).convert("RGBA")
        mask = Image.new("L", (legacy, legacy), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, legacy - 1, legacy - 1], fill=255)
        round_icon.putalpha(mask)
        round_icon.save(os.path.join(out, "ic_launcher_round.png"))
        # Zone sûre adaptive : le logo occupe ~62 % du canevas.
        fg_img = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
        inner = fit(logo, int(fg * 0.62))
        fg_img.alpha_composite(inner, ((fg - inner.width) // 2, (fg - inner.height) // 2))
        fg_img.save(os.path.join(out, "ic_launcher_foreground.png"))

    splash = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    inner = fit(logo, 420)
    splash.alpha_composite(inner, ((512 - inner.width) // 2, (512 - inner.height) // 2))
    splash.save(os.path.join(ROOT, "android", "app", "src", "main", "res", "drawable-nodpi", "splash_logo.png"))

    print("Icônes, favicon, og-image et ressources Android régénérés.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
