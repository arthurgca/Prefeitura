"""Folhas de contato com o recorte de cada marcador (índice + setor detectado) para leitura dos números."""
import json, sys
from PIL import Image, ImageDraw

full = Image.open(sys.argv[1]).convert("RGB")
data = json.load(open(sys.argv[2]))
outprefix = sys.argv[3]
k = 1 / data["scale"]
pins = data["pins"]
PER, COLS, CW, CH = 42, 7, 150, 150
for sheet in range(0, len(pins), PER):
    chunk = pins[sheet:sheet + PER]
    rows = (len(chunk) + COLS - 1) // COLS
    img = Image.new("RGB", (COLS * CW, rows * CH), "white")
    d = ImageDraw.Draw(img)
    for i, p in enumerate(chunk):
        x0, y0, x1, y1 = [v * k for v in p["bbox"]]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        crop = full.crop((int(cx - 45), int(cy - 45), int(cx + 45), int(cy + 45))).resize((120, 120), Image.LANCZOS)
        gx, gy = (i % COLS) * CW, (i // COLS) * CH
        img.paste(crop, (gx + 15, gy + 2))
        d.rectangle([gx, gy + 124, gx + CW - 2, gy + CH - 2], fill=(255, 255, 210))
        d.text((gx + 4, gy + 128), f"#{p['idx']}  setor {p['sector']}", fill="black")
    img.save(f"{outprefix}_{sheet // PER}.png")
    print(f"{outprefix}_{sheet // PER}.png", len(chunk))
