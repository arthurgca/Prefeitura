"""Retifica (corrige perspectiva) um quadrilátero de uma foto para um retângulo.
Uso: python -I rectify.py entrada saida W H x_tl y_tl x_tr y_tr x_br y_br x_bl y_bl
"""
import sys
from PIL import Image


def solve(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                for k in range(c, n + 1):
                    m[r][k] -= f * m[c][k]
    return [m[i][n] / m[i][i] for i in range(n)]


def perspective_coeffs(dst_pts, src_pts):
    # Coeficientes que levam pontos da saída (dst) para a entrada (src), como o PIL espera.
    a, b = [], []
    for (x, y), (u, v) in zip(dst_pts, src_pts):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return solve(a, b)


src, dst = sys.argv[1], sys.argv[2]
W, H = int(sys.argv[3]), int(sys.argv[4])
q = list(map(float, sys.argv[5:13]))
src_pts = [(q[0], q[1]), (q[2], q[3]), (q[4], q[5]), (q[6], q[7])]
dst_pts = [(0, 0), (W, 0), (W, H), (0, H)]
im = Image.open(src).convert("RGB")
out = im.transform((W, H), Image.PERSPECTIVE, perspective_coeffs(dst_pts, src_pts), Image.BICUBIC)
out.save(dst, quality=90)
print(out.size)
