"""Monta as texturas da Reitoria (Bloco AA) a partir de Reitoria_UFCG.jpg (Commons, 1280x960).

Escala estimada pela altura de pavimento (~3,6 m = ~148 px): ~40,6 px/m.
- reitoria_modulo.jpg : um vão (~4,6 m) limpo, sem letreiro, para as alas e a face norte
- reitoria_sul.jpg    : fachada sul inteira (91,5 m) = alas com módulos + bloco central da foto no meio

Uso: python -I reitoria.py foto pasta_saida
"""
import sys
from PIL import Image, ImageOps

src, outdir = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")

PX_M = 40.6
TOP, BOTTOM = 240, 607            # topo da faixa do letreiro .. base da fachada
H = BOTTOM - TOP                  # 367 px ~= 9,0 m
FACHADA_M = 91.5                  # comprimento do Bloco AA no OSM

# Bloco central (letreiro + entrada), quase frontal na foto
center = im.crop((315, TOP, 905, BOTTOM))

# Faixa superior lisa: cor mediana do fundo do letreiro
band_src = im.crop((330, 245, 900, 312)).convert("RGB")
px = sorted(band_src.getdata(), key=lambda p: sum(p))
band_color = px[len(px) // 2]

# Módulo: pavimento superior do vão 530-715 (sem árvores) + térreo do vão 715-808 espelhado (sem carro)
BAY_W = 185
HALF = (BAY_W + 1) // 2
UPPER_TOP = 317                   # abaixo do "REITORIA"


def mirrored(x0, y0, y1, right_half=False):
    """Vão simétrico a partir de meio vão (evita árvores/pessoas na outra metade)."""
    half = im.crop((x0, y0, x0 + HALF, y1))
    out = Image.new("RGB", (BAY_W, y1 - y0))
    if right_half:
        out.paste(ImageOps.mirror(half), (0, 0))
        out.paste(half, (BAY_W - HALF, 0))
    else:
        out.paste(half, (0, 0))
        out.paste(ImageOps.mirror(half), (BAY_W - HALF, 0))
    return out


upper = mirrored(715 - HALF, UPPER_TOP, 460, right_half=True)   # metade direita do vão 530-715
lower = mirrored(726, 460, BOTTOM)                              # metade esquerda do vão 715-905
module = Image.new("RGB", (BAY_W, H), band_color)
module.paste(upper, (0, UPPER_TOP - TOP))
module.paste(lower, (0, 460 - TOP))
module.save(f"{outdir}/reitoria_modulo.jpg", quality=90)
print("modulo", module.size, "largura m =", round(BAY_W / PX_M, 2), "altura m =", round(H / PX_M, 2), "faixa", band_color)

# Fachada sul completa, bloco central centralizado
total_w = round(FACHADA_M * PX_M)
south = Image.new("RGB", (total_w, H), band_color)
cx0 = (total_w - center.width) // 2
x = cx0
while x > 0:                      # ala oeste (da direita para a esquerda)
    x -= BAY_W
    south.paste(module, (x, 0))
x = cx0 + center.width
while x < total_w:                # ala leste
    south.paste(module, (x, 0))
    x += BAY_W
south.paste(center, (cx0, 0))
scale = 0.75
south = south.resize((round(total_w * scale), round(H * scale)), Image.LANCZOS)
south.save(f"{outdir}/reitoria_sul.jpg", quality=88)
print("sul", south.size)
