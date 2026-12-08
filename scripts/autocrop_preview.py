"""Preview automatic box crops (dev helper; writes into the given output dir)."""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()
ROT = {"6981": 180, "6970": 180, "6965": 180, "6991": 180, "6988": 180, "6954": 90, "6968": -90}


def load(src: str, num: str) -> Image.Image:
    for ext in ("HEIC", "JPG"):
        p = os.path.join(src, f"IMG_{num}.{ext}")
        if os.path.exists(p):
            im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
            if num in ROT:
                im = im.rotate(ROT[num], expand=True)
            return im
    raise FileNotFoundError(num)


def autobox(im: Image.Image) -> tuple[int, int, int, int]:
    sm = im.copy()
    sm.thumbnail((400, 400))
    w, h = sm.size
    px = sm.load()
    border = [px[x, y] for x in range(w) for y in (0, 1, h - 2, h - 1)] + [px[x, y] for y in range(h) for x in (0, 1, w - 2, w - 1)]
    border.sort(key=sum)
    bg = border[len(border) * 3 // 4]  # light background estimate
    mask = Image.new("L", (w, h))
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            d = abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2])
            sat = max(r, g, b) - min(r, g, b)
            mp[x, y] = 255 if (d > 90 or sat > 60) else 0
    mask = mask.filter(ImageFilter.MedianFilter(5))
    bb = mask.getbbox() or (0, 0, w, h)
    s = im.size[0] / w
    pad = int(0.025 * max(im.size))
    x0, y0, x1, y1 = (int(v * s) for v in bb)
    return max(0, x0 - pad), max(0, y0 - pad), min(im.size[0], x1 + pad), min(im.size[1], y1 + pad)


if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    nums = sys.argv[3:]
    tiles = []
    for n in nums:
        im = load(src, n)
        box = autobox(im)
        t = im.copy()
        t.thumbnail((500, 500))
        sc = t.size[0] / im.size[0]
        ImageDraw.Draw(t).rectangle([v * sc for v in box], outline="red", width=4)
        ImageDraw.Draw(t).text((5, 5), n, fill="red")
        tiles.append(t)
        print(n, box, im.size)
    sheet = Image.new("RGB", (500 * 5, 500 * ((len(tiles) + 4) // 5)), "white")
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 5) * 500, (i // 5) * 500))
    sheet.save(out, quality=80)
