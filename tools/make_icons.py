"""產生彰化版外掛圖示：綠色圓底、白色公文、黃色鉛筆。用法：python tools/make_icons.py（需要 Pillow）

128 的圖案只畫 96×96，四周留 16 透明（Chrome 商店規定）；16、48 給工具列和擴充功能頁，畫滿。
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'changhua' / 'icons'
S = 1024  # 先畫大再縮小，邊緣才平滑


def art(lines: int) -> Image.Image:
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([0, 0, S - 1, S - 1], fill='#1f6b45')
    x0, y0, x1, y1, fold = 262, 196, 700, 800, 130
    d.polygon([(x0, y0), (x1 - fold, y0), (x1, y0 + fold), (x1, y1), (x0, y1)], fill='#ffffff')
    d.polygon([(x1 - fold, y0), (x1, y0 + fold), (x1 - fold, y0 + fold)], fill='#b9d8c6')
    gap = (y1 - 400) / (lines + .4)
    h = 46 if lines > 2 else 78
    for i in range(lines):
        y = 392 + i * gap
        d.rounded_rectangle([x0 + 70, y, x1 - (70 if i < lines - 1 else 210), y + h], radius=h / 2, fill='#1f6b45')
    # 鉛筆：先畫深綠外框，和紙張分開
    ang = math.radians(-45)
    ux, uy = math.cos(ang), math.sin(ang)
    vx, vy = -uy, ux
    tx, ty = 500, 800  # 筆尖

    def quad(a, b, w0, w1, color):
        d.polygon([(tx + ux * a + vx * w0, ty + uy * a + vy * w0), (tx + ux * b + vx * w1, ty + uy * b + vy * w1),
                   (tx + ux * b - vx * w1, ty + uy * b - vy * w1), (tx + ux * a - vx * w0, ty + uy * a - vy * w0)], fill=color)
    w = 74 if lines > 2 else 92
    quad(-52, 130, 0, w + 34, '#1f6b45')
    quad(130, 520, w + 34, w + 34, '#1f6b45')
    quad(0, 130, 0, w, '#fbe3b4')
    quad(0, 48, 0, w * .37, '#26332b')
    quad(130, 420, w, w, '#f5b81f')
    quad(420, 486, w, w, '#e2674a')
    return im


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    art(1).resize((16, 16), Image.LANCZOS).save(OUT / 'icon16.png')
    art(3).resize((48, 48), Image.LANCZOS).save(OUT / 'icon48.png')
    big = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    big.paste(art(3).resize((96, 96), Image.LANCZOS), (16, 16))
    big.save(OUT / 'icon128.png')
    print('✓ changhua/icons/icon16.png、icon48.png、icon128.png')


if __name__ == '__main__':
    main()
