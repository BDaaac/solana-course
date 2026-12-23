"""Готовит лёгкие портреты из catalog.json: public/cards/<id>.webp и <id>-s.webp.

Запуск из папки app: python tools/optimize_art.py
"""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter, ImageOps

OUT = Path("public/cards")
SIZES = {"": (900, 84), "-s": (440, 78)}
# Маленькие исходники: оставляем чистую часть (доли ширины и высоты) и увеличиваем.
# 103-107 вырезаны со старой страницы вместе с рваной рамкой и подписью.
# 108: портрета нет, вместо обрезанной обложки берём с неё дверь.
TRIM = {
    103: (0.2, 0.025, 0.853, 0.862),
    104: (0.22, 0.045, 0.915, 0.92),
    106: (0.25, 0.04, 0.853, 0.82),
    107: (0.067, 0.03, 0.76, 0.91),
    108: (0.376, 0.683, 0.656, 0.95),
}
# Героям без фона подкладываем размытую сцену их новеллы.
BACKDROPS = {}


def trim(img, card_id):
    x0, y0, x1, y1 = TRIM[card_id]
    w, h = img.size
    img = img.convert("RGB").crop((round(x0 * w), round(y0 * h), round(x1 * w), round(y1 * h)))
    img = img.resize((640, round(img.height * 640 / img.width)), Image.LANCZOS)
    if card_id != 108:
        # Сепию приводим к холодной серой гамме остальных портретов тома.
        img = ImageEnhance.Color(img).enhance(0.25)
        img = Image.merge("RGB", [c.point(lambda v, k=k: min(255, round(v * k))) for c, k in zip(img.split(), (1.25, 1.37, 1.48))])
    return img.filter(ImageFilter.UnsharpMask(4, 70, 2))


def with_backdrop(img, scene):
    bg = Image.open("public" + scene).convert("RGB")
    # Края сцены закруглены и темнее, берём середину.
    bg = bg.crop((round(bg.width * 0.3), round(bg.height * 0.08), round(bg.width * 0.92), round(bg.height * 0.9)))
    bg = ImageOps.fit(bg, img.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(img.width / 60))
    bg = ImageEnhance.Brightness(bg).enhance(0.62).convert("RGBA")
    return Image.alpha_composite(bg, img).convert("RGB")


def convert(card):
    src = Image.open("public" + card["image"])
    src = src.convert("RGBA" if "A" in src.getbands() else "RGB")
    if card["cardId"] in TRIM:
        src = trim(src, card["cardId"])
    if src.mode == "RGBA" and src.getchannel("A").getextrema()[0] < 250:
        src = with_backdrop(src, BACKDROPS[card["novelId"]])
    total = 0
    for suffix, (width, quality) in SIZES.items():
        img = src
        if img.width > width:
            img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
        dst = OUT / f"{card['cardId']}{suffix}.webp"
        img.save(dst, "WEBP", quality=quality, method=5)
        total += dst.stat().st_size
    return total


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    catalog = json.loads(Path("src/data/catalog.json").read_text(encoding="utf8"))
    cards = catalog["cards"]
    BACKDROPS.update((n["id"], n["scene"]) for n in catalog["novels"])
    with ThreadPoolExecutor(4) as pool:
        done = list(pool.map(convert, cards))
    print(f"{len(done)} портретов, {sum(done) / 1e6:.1f} МБ")
