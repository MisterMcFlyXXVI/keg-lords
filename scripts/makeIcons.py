"""Draws the Keg Lords app icons into public/ (run: npm run icons)."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public')

def keg_icon(size, pad_ratio=0.0):
    s = size
    img = Image.new('RGB', (s, s), (42, 28, 16))
    d = ImageDraw.Draw(img)
    # sea band
    d.rectangle([0, int(s * 0.72), s, s], fill=(31, 77, 92))
    for i in range(6):
        y = int(s * (0.76 + i * 0.04))
        d.line([(0, y), (s, y)], fill=(45, 104, 120), width=max(1, s // 128))
    p = pad_ratio * s
    cx, cy = s / 2, s * 0.46
    w, h = (s - 2 * p) * 0.36, (s - 2 * p) * 0.44
    # keg body
    d.ellipse([cx - w, cy - h, cx + w, cy + h], fill=(201, 144, 44), outline=(30, 20, 11), width=max(2, s // 48))
    # staves
    for k in (-0.5, 0, 0.5):
        d.line([(cx + k * w, cy - h * 0.92), (cx + k * w * 1.05, cy + h * 0.92)], fill=(150, 98, 30), width=max(1, s // 96))
    # iron hoops
    for f in (-0.55, 0.55):
        y = cy + f * h
        d.line([(cx - w * 0.86, y), (cx + w * 0.86, y)], fill=(40, 32, 26), width=max(3, s // 28))
    # crown
    cw = w * 0.9
    top = cy - h - s * 0.13
    d.polygon([(cx - cw, cy - h + s * 0.02), (cx - cw, top + s * 0.06), (cx - cw / 2, top + s * 0.11), (cx, top),
               (cx + cw / 2, top + s * 0.11), (cx + cw, top + s * 0.06), (cx + cw, cy - h + s * 0.02)],
              fill=(240, 196, 70), outline=(30, 20, 11))
    return img

os.makedirs(OUT, exist_ok=True)
keg_icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
keg_icon(192).save(os.path.join(OUT, 'pwa-192.png'))
keg_icon(512).save(os.path.join(OUT, 'pwa-512.png'))
keg_icon(512, pad_ratio=0.12).save(os.path.join(OUT, 'pwa-512-maskable.png'))
print('icons written')
