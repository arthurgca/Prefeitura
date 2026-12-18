"""Localiza os marcadores numerados (cinza) do mapa oficial e o prédio colorido sob a ponta de cada um.

Entradas (mesma escala): base sem marcadores (render interrompido) e render completo.
Saídas: pins.json (marcadores + prédio sob a ponta) e buildings.json (formas coloridas com centróide).
Uso: python -I pins.py base.png full.png pasta_saida
"""
import sys, json, os
from collections import deque
from PIL import Image, ImageChops

base_p, full_p, outdir = sys.argv[1:4]
SCALE = 0.5                      # trabalha em meia resolução
base = Image.open(base_p).convert("RGB")
full = Image.open(full_p).convert("RGB")
W, H = int(base.width * SCALE), int(base.height * SCALE)
base = base.resize((W, H), Image.BOX)
full = full.resize((W, H), Image.BOX)
MAP_MAX_X = int(W * 0.70)        # legendas ficam à direita

bp = base.load()
fp = full.load()


def sector_of(c):
    r, g, b = c
    if b > 180 and r < 90 and 90 < g < 160:
        return "C"            # azul dos prédios do setor C
    if r > 180 and g < 110 and b < 110:
        return "B"            # vermelho
    if r > 200 and 160 < g < 210 and b < 110:
        return "A"            # amarelo
    if r > 220 and 110 < g < 160 and b < 80:
        return "E"            # laranja (esportivo)
    return None


# --- 1. Formas coloridas (prédios) no mapa base ---
label = [[-1] * W for _ in range(H)]
buildings = []
for y in range(H):
    for x in range(MAP_MAX_X):
        if label[y][x] != -1:
            continue
        s = sector_of(bp[x, y])
        if not s:
            continue
        bid = len(buildings)
        q = deque([(x, y)])
        label[y][x] = bid
        sx = sy = n = 0
        minx, miny, maxx, maxy = x, y, x, y
        while q:
            cx, cy = q.popleft()
            sx += cx; sy += cy; n += 1
            minx, maxx = min(minx, cx), max(maxx, cx)
            miny, maxy = min(miny, cy), max(maxy, cy)
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if 0 <= nx < MAP_MAX_X and 0 <= ny < H and label[ny][nx] == -1 and sector_of(bp[nx, ny]) == s:
                    label[ny][nx] = bid
                    q.append((nx, ny))
        buildings.append({"id": bid, "sector": s, "n": n, "cx": sx / n, "cy": sy / n, "bbox": [minx, miny, maxx, maxy]})

# --- 2. Marcadores: pixels novos (não estão na base) e acinzentados ---
diff = ImageChops.difference(base, full).convert("L").load()


def is_pin_px(x, y):
    if diff[x, y] < 40:
        return False
    r, g, b = fp[x, y]
    return abs(r - g) < 18 and abs(g - b) < 18 and 80 < r < 235   # corpo (217) e contorno (90) do marcador


seen = [[False] * W for _ in range(H)]
pins = []
for y in range(H):
    for x in range(MAP_MAX_X):
        if seen[y][x] or not is_pin_px(x, y):
            continue
        q = deque([(x, y)])
        seen[y][x] = True
        pts = []
        while q:
            cx, cy = q.popleft()
            pts.append((cx, cy))
            for nx in (cx - 1, cx, cx + 1):
                for ny in (cy - 1, cy, cy + 1):
                    if 0 <= nx < MAP_MAX_X and 0 <= ny < H and not seen[ny][nx] and is_pin_px(nx, ny):
                        seen[ny][nx] = True
                        q.append((nx, ny))
        if len(pts) < 40:
            continue
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        w, h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        if not (8 <= w <= 40 and 10 <= h <= 50):
            continue
        tip_y = max(ys)
        tip_x = sum(p[0] for p in pts if p[1] >= tip_y - 1) / max(1, sum(1 for p in pts if p[1] >= tip_y - 1))
        pins.append({"bbox": [min(xs), min(ys), max(xs), max(ys)], "tip": [tip_x, tip_y]})

# --- 3. Prédio sob a ponta de cada marcador ---
for p in pins:
    tx, ty = int(round(p["tip"][0])), int(round(p["tip"][1]))
    found = None
    for r in range(0, 9):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                x, y = tx + dx, ty + dy + 2
                if 0 <= x < MAP_MAX_X and 0 <= y < H and label[y][x] != -1:
                    found = label[y][x]
                    break
            if found is not None:
                break
        if found is not None:
            break
    p["building"] = found
    p["sector"] = buildings[found]["sector"] if found is not None else None

pins.sort(key=lambda p: (p["tip"][1], p["tip"][0]))
for i, p in enumerate(pins):
    p["idx"] = i
json.dump({"scale": SCALE, "W": W, "H": H, "pins": pins}, open(os.path.join(outdir, "pins.json"), "w"), indent=1)
json.dump(buildings, open(os.path.join(outdir, "buildings.json"), "w"))
print("prédios coloridos:", len(buildings), "| marcadores:", len(pins),
      "| sem prédio sob a ponta:", sum(1 for p in pins if p["building"] is None))
from collections import Counter
print(Counter(p["sector"] for p in pins))
