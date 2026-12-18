"""Gera um módulo (vão) de fachada limpo a partir de uma fachada retificada com vãos repetidos.
Faz a mediana pixel a pixel entre N vãos alinhados, o que remove fios, galhos e pessoas
que aparecem só em alguns vãos.

Uso:
  python -I bay_median.py period entrada            -> estima o período (px) por autocorrelação
  python -I bay_median.py tile entrada saida x0 period n out_w out_h
"""
import sys
from PIL import Image


def column_profile(im):
    g = im.convert("L")
    w, h = g.size
    px = g.load()
    prof = [sum(px[x, y] for y in range(0, h, 2)) / (h / 2) for x in range(w)]
    mean = sum(prof) / w
    return [p - mean for p in prof]


def estimate_period(path, lo=120, hi=320):
    prof = column_profile(Image.open(path))
    w = len(prof)
    scores = []
    for lag in range(lo, min(hi, w // 2)):
        s = sum(prof[i] * prof[i + lag] for i in range(w - lag)) / (w - lag)
        scores.append((s, lag))
    scores.sort(reverse=True)
    return scores[:5]


def median_tile(path, out, x0, period, n, out_w, out_h):
    im = Image.open(path).convert("RGB")
    h = im.height
    pw = int(round(period))
    bays = [im.crop((int(round(x0 + i * period)), 0, int(round(x0 + i * period)) + pw, h)) for i in range(n)]
    # Normaliza o brilho médio de cada vão para o do primeiro
    def mean_l(b):
        g = b.convert("L"); d = g.getdata(); return sum(d) / len(d)
    ref = sum(mean_l(b) for b in bays) / n
    bays = [b.point(lambda v, k=ref / max(1, mean_l(b)): min(255, int(v * k))) for b in bays]
    data = [list(b.getdata()) for b in bays]
    res = []
    mid = n // 2
    for i in range(pw * h):
        px = [d[i] for d in data]
        chan = []
        for c in range(3):
            vals = sorted(p[c] for p in px)
            chan.append(vals[mid] if n % 2 else (vals[mid - 1] + vals[mid]) // 2)
        res.append(tuple(chan))
    t = Image.new("RGB", (pw, h))
    t.putdata(res)
    t = t.resize((out_w, out_h), Image.LANCZOS)
    t.save(out, quality=90)
    print(t.size)


if sys.argv[1] == "period":
    print(estimate_period(sys.argv[2]))
else:
    _, _, src, dst, x0, period, n, ow, oh = sys.argv
    median_tile(src, dst, float(x0), float(period), int(n), int(ow), int(oh))
