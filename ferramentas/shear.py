"""Aplica cisalhamento horizontal (corrige verticais inclinadas): x_entrada = x_saida + k*y
Uso: python -I shear.py entrada saida k
"""
import sys
from PIL import Image

src, dst, k = sys.argv[1], sys.argv[2], float(sys.argv[3])
im = Image.open(src).convert("RGB")
out = im.transform(im.size, Image.AFFINE, (1, k, 0, 0, 1, 0), Image.BICUBIC)
out.save(dst, quality=92)
print(out.size)
