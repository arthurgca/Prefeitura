"""Associa os nomes do mapa oficial da UFCG aos prédios do OSM.

1. Recalcula as formas coloridas (prédios) do mapa oficial (render sem marcadores, meia resolução).
2. Usa a leitura manual dos marcadores (setor + número) e a legenda oficial.
3. Ajusta uma transformação afim mapa(px) -> metros locais usando prédios com o mesmo código
   nos dois mapas (ex.: 'AA'), com rejeição de pontos ruins.
4. Para cada prédio do OSM, leva o centróide para o mapa oficial e pega os nomes dos marcadores
   que apontam para a forma colorida onde ele cai.
Uso: python -I assemble.py base.png pins.json sede.geojson saida.json overlay.png
"""
import sys, json, math, re
from collections import deque, defaultdict
from PIL import Image, ImageDraw

base_p, pins_p, geo_p, out_p, overlay_p = sys.argv[1:6]

# ---------- legenda oficial (transcrita do PDF) ----------
LEG = {
 "A": ["AA - REITORIA", "AB - ADMINISTRATIVO", "AE - GINÁSIO DE ESPORTES", "AL - CENTRO DE EXTENSÃO",
       "AL 1 - CENTRO DE EVENTOS ROSA TÂNIA", "AC - RESTAURANTE UNIVERSITÁRIO", "AF - SMART CAMPUS",
       "AF 1 - CAIXA ECONÔMICA", "AG - ENGENHARIA (PU)", "AO - LICITAÇÃO", "AO 1 - CABINE DE MEDIÇÃO",
       "AI - BANCO DO BRASIL", "AH - POSTO MÉDICO", "AJ - PREFEITURA UNIVERSITÁRIA", "AJ 1 - APOIO",
       "AK - CREDUNI", "ARQUIVO SETORIAL", "SIASS", "AD - BIBLIOTECA CENTRAL"],
 "B": ["BA - CENTRAL DE LÍNGUAS", "BA - DART", "BA - CENTRO DE HUMANIDADES", "BC - CENTRAL DE AULAS",
       "BC 1 - AMBIENTE DE PROFESSOR CH", "BW - SINTESU UFCG", "BF 1 - UNIDADE ACADÊMICA DE MÚSICA",
       "BE - CRECHE PRÉ - ESCOLA", "MUSEU DO SEMIÁRIDO", "BF 2 - MINERALOGIA", "BB - CONTROLE ACADÊMICO",
       "BD - CENTRAL DE AULAS", "BV - SINTESP - PB", "BW 1 - LAM - ANÁLISE MINERAIS",
       "BF - CENTRO GEMOLÓGICO DO NORDESTE", "BG - CENTRAL DE AULAS", "BV 1 - AUDF-CG", "BZ - CENTRAL DE AULAS",
       "LABINF", "BP - ATECEL", "BK 1 - ENGENHARIA DE PRODUÇÃO", "BK - ESPAÇO DE ENSAIOS",
       "BJ - ENGENHARIA MECÂNICA", "BH - HISTÓRIA E GEOGRAFIA", "BQ - PRÓ REITORIAS", "BL - OFICINAS MECÂNICAS",
       "BM - ALMOXARIFADO", "BI - LABORATÓRIO DE SOLOS", "BX - LABORATÓRIO DE CRUSTÁCEOS",
       "BR - LABORATÓRIO DE MÁQUINAS/MOTORES", "BS - MINERALOGIA", "BN - ENGENHARIA ELÉTRICA", "APICULTURA",
       "BT - ECOLOGIA", "BO - UNIDADE ACADÊMICA DE DESIGN", "BU - HIDRÁULICA", "DESIGN (ANEXO)"],
 "C": ["CR - LABORATÓRIO DE HIDRÁULICA", "ESTUFA", "CQ - DIRETORIA DO CCT", "ESTUFA", "ESTUFA",
       "RESÍDUOS SÓLIDOS", "CK", "CAA - CENTRAL DE AULAS", "CA - CENTRAL DE AULAS", "CA 1 - PETRÓLEO", "CL",
       "CE - CENTRAL TELEFÔNICA", "CD - ESTATÍSTICA", "CD - CENTRAL DE AULAS", "PRAÇA DAS ENGENHARIAS",
       "CB - REENGE - CENTRAL DE AULAS", "ENGENHARIA DE PRODUÇÃO", "CM", "LABDES",
       "CS - LABORATÓRIO DE IRRIGAÇÃO E SALINIDADE", "CT - LABORATÓRIO DE ENGENHARIA CIVIL", "CN",
       "LABORATÓRIOS CEEI", "CEEI", "CF - GRUPOS DE SISTEMAS ELÉTRICOS", "CW 2 - QUÍMICA", "CW - ARQUITETURA",
       "CO - LSD", "FONTES RENOVÁVEIS", "CG - LABORATÓRIO DE ELÉTRICA", "SUBESTAÇÃO", "APOIO", "CV 2",
       "CV 1 - LABORATÓRIO DE CARACTERIZAÇÃO", "CV - LAB. DE SANEAMENTO", "CP - LAB. DE INFORMÁTICA / AGROAMBIENTAL",
       "CH 1 - LARCA", "CH - LABORATÓRIO DE ELÉTRICA", "CX 1 - MATEMÁTICA", "CX - LABORATÓRIO QUÍMICA",
       "IQUANTA", "LABPETRI", "SISTEMA DE POTÊNCIA", "EMBEDDED - NOKIA", "LABORATÓRIO DE ELÉTRICA",
       "CY 1 - FÍSICA", "CY - LABORATÓRIO FÍSICA", "MULTIUSUÁRIO", "IECOM", "LABORATÓRIO DE ELÉTRICA",
       "LABORATÓRIO DE CRIOGENIA",
       "CZ - ENGENHARIA AGRÍCOLA ARMAZENAMENTO E PROCESSAMENTO DE PRODUTOS AGRÍCOLAS",
       "AGROINDUSTRIAL", "CERNE", "METROLOGIA", "CJ 1 - METROLOGIA (ANEXO)",
       "CZ 1 - LAB. DE BENEFICIAMENTO DE SEMENTES", "ENGENHARIA DE ALIMENTOS"],
 "E": ["QUADRA DE AREIA", "QUADRA DE TENIS", "QUADRA DE AREIA", "CAMPO DE FUTEBOL", "CAMPO DE FUTEBOL"],
}
SECTOR_NAME = {"A": "Setor A", "B": "Setor B", "C": "Setor C", "E": "Setor Esportivo"}
NOT_BUILDING = {("C", 15)}  # Praça das Engenharias

# ---------- leitura dos marcadores (índice do pins.json -> setor+número) ----------
READ = {
 0: "C57", 1: "C54", 2: "C58", 3: "C55", 4: "C52", 5: "C51", 7: "C56", 8: "C53", 9: "C50", 10: "C49",
 11: "C48", 12: "C47", 14: "C46", 15: "C44", 16: "C45", 17: "C43", 18: "C41", 19: "C42", 20: "C40",
 21: "C39", 22: "C38", 23: "C37", 24: "C36", 25: "C34", 26: "C33", 27: "C35", 28: "C32", 29: "C29",
 30: "C30", 31: "C31", 32: "C26", 33: "C27", 34: "C28", 35: "C25", 36: "C24", 37: "C21", 38: "C22",
 39: "C23", 40: "C20", 41: "C19",
 43: "C18", 44: "C16", 45: "C17", 46: "C15", 47: "C14", 48: "C13", 50: "C11", 51: "C12", 52: "C08",
 53: "C09", 54: "C10", 55: "C07", 56: "C03", 57: "C01", 58: "C06", 60: "C02", 61: "C04", 62: "A19",
 63: "B36", 64: "B37", 65: "B35", 66: "B34", 67: "B33", 68: "A18", 69: "B31", 70: "B32", 71: "B29",
 72: "B27", 73: "A17", 74: "B30", 75: "B28", 76: "B24", 77: "B26", 78: "A16", 79: "B23", 80: "B25",
 81: "A12", 82: "B22", 83: "A15",
 84: "A14", 85: "A13", 86: "B21", 87: "B20", 88: "B19", 89: "A07", 90: "E05", 91: "B18", 92: "A08",
 93: "A11", 94: "B16", 95: "A10", 96: "A09", 97: "A06", 99: "B17", 100: "E04", 101: "B15", 102: "B14",
 103: "B13", 104: "B12", 105: "B11", 106: "A05", 107: "E02", 108: "A04", 109: "E03", 110: "B06",
 111: "E01", 112: "B05", 114: "B04", 116: "A02", 117: "A03", 118: "B08", 119: "B01", 120: "A01",
 121: "B03", 122: "B02",
}
# Marcadores grudados em vizinhos, localizados manualmente (ponta, em px de meia resolução)
MANUAL = {"C05": (1295, 813), "B07": (213, 1176), "B10": (108, 1192), "B09": (60, 1242)}

# ---------- formas coloridas do mapa oficial ----------
SCALE = 0.5
base = Image.open(base_p).convert("RGB")
W, H = int(base.width * SCALE), int(base.height * SCALE)
base = base.resize((W, H), Image.BOX)
bp = base.load()
MAP_MAX_X = int(W * 0.70)


def sector_of(c):
    r, g, b = c
    if b > 180 and r < 90 and 90 < g < 160: return "C"
    if r > 180 and g < 110 and b < 110: return "B"
    if r > 200 and 160 < g < 210 and b < 110: return "A"
    if r > 220 and 110 < g < 160 and b < 80: return "E"
    return None


label = [[-1] * W for _ in range(H)]
shapes = []
for y in range(H):
    for x in range(MAP_MAX_X):
        if label[y][x] != -1 or not sector_of(bp[x, y]):
            continue
        s = sector_of(bp[x, y]); sid = len(shapes)
        q = deque([(x, y)]); label[y][x] = sid; sx = sy = n = 0
        while q:
            cx, cy = q.popleft(); sx += cx; sy += cy; n += 1
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if 0 <= nx < MAP_MAX_X and 0 <= ny < H and label[ny][nx] == -1 and sector_of(bp[nx, ny]) == s:
                    label[ny][nx] = sid; q.append((nx, ny))
        shapes.append({"sector": s, "n": n, "cx": sx / n, "cy": sy / n})


def shape_at(x, y, radius=3, extra_down=0):
    x, y = int(round(x)), int(round(y))
    for r in range(radius + 1):
        for dy in range(-r, r + 1 + extra_down):
            for dx in range(-r, r + 1):
                X, Y = x + dx, y + dy
                if 0 <= X < MAP_MAX_X and 0 <= Y < H and label[Y][X] != -1:
                    return label[Y][X]
    return None


# ---------- marcadores -> entradas oficiais por forma ----------
pins = json.load(open(pins_p))["pins"]
entries = []
for p in pins:
    code = READ.get(p["idx"])
    if code:
        entries.append((code, p["tip"]))
for code, tip in MANUAL.items():
    entries.append((code, list(tip)))
assert len(entries) == 19 + 37 + 58 + 5, len(entries)

by_shape = defaultdict(list)
unplaced = []
for code, (tx, ty) in entries:
    sec, num = code[0], int(code[1:])
    name = LEG[sec][num - 1]
    if (sec, num) in NOT_BUILDING or sec == "E":
        continue
    sid = shape_at(tx, ty + 2, radius=8)
    if sid is None:
        unplaced.append(code); continue
    by_shape[sid].append({"setor": sec, "numero": num, "nome": name})

# ---------- OSM ----------
CENTER = {"lon": -35.9092, "lat": -7.2142}


def project(lon, lat):
    lat_rad = math.radians(CENTER["lat"])
    return (lon - CENTER["lon"]) * 111320 * math.cos(lat_rad), -(lat - CENTER["lat"]) * 110540


def centroid(ring):
    a = cx = cy = 0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        c = x0 * y1 - x1 * y0
        a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    if abs(a) < 1e-9:
        return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    return cx / (3 * a), cy / (3 * a)


geo = json.load(open(geo_p, encoding="utf-8"))
osm = []
for f in geo["features"]:
    pr = f.get("properties") or {}
    g = f.get("geometry") or {}
    if pr.get("building") and g.get("type") == "Polygon":
        ring = [project(*c) for c in g["coordinates"][0]]
        osm.append({"id": f["id"], "name": pr.get("name"), "ring": ring, "c": centroid(ring)})


def code_of(text):
    if not text: return None
    m = re.match(r"\s*(?:Bloco|Bloko)\s+([A-Z]{1,3})\s*(\d?)\b", text)
    if m: return m.group(1) + m.group(2)
    m = re.match(r"\s*([A-Z]{1,3})(?:\s(\d))?\s+-", text)
    if m: return m.group(1) + (m.group(2) or "")
    return None


# pares de controle: forma oficial com código X <-> prédio OSM com o mesmo código
osm_by_code = defaultdict(list)
for b in osm:
    c = code_of(b["name"])
    if c: osm_by_code[c].append(b)
pairs = []
for sid, lst in by_shape.items():
    for e in lst:
        c = code_of(e["nome"])
        if c and len(osm_by_code.get(c, [])) == 1:
            pairs.append((shapes[sid]["cx"], shapes[sid]["cy"], *osm_by_code[c][0]["c"], c))


def solve_affine(P):
    # [x y 1] * A = [X Z]  (mínimos quadrados, equações normais 3x3)
    import itertools
    M = [[0.0] * 3 for _ in range(3)]; bx = [0.0] * 3; bz = [0.0] * 3
    for x, y, X, Z, *_ in P:
        v = (x, y, 1.0)
        for i in range(3):
            for j in range(3):
                M[i][j] += v[i] * v[j]
            bx[i] += v[i] * X; bz[i] += v[i] * Z

    def solve3(A, b):
        A = [row[:] + [b[i]] for i, row in enumerate(A)]
        for c in range(3):
            p = max(range(c, 3), key=lambda r: abs(A[r][c])); A[c], A[p] = A[p], A[c]
            for r in range(3):
                if r != c:
                    f = A[r][c] / A[c][c]
                    for k in range(c, 4): A[r][k] -= f * A[c][k]
        return [A[i][3] / A[i][i] for i in range(3)]
    return solve3(M, bx), solve3(M, bz)


def apply(T, x, y):
    ax, az = T
    return ax[0] * x + ax[1] * y + ax[2], az[0] * x + az[1] * y + az[2]


P = pairs[:]
for it in range(6):
    T = solve_affine(P)
    res = [math.hypot(apply(T, x, y)[0] - X, apply(T, x, y)[1] - Z) for x, y, X, Z, _ in P]
    med = sorted(res)[len(res) // 2]
    keep = [p for p, r in zip(P, res) if r <= max(8.0, 2.5 * med)]
    if len(keep) == len(P): break
    P = keep
T = solve_affine(P)
res = [math.hypot(apply(T, x, y)[0] - X, apply(T, x, y)[1] - Z) for x, y, X, Z, _ in P]
print(f"pares de controle: {len(pairs)} -> usados {len(P)}; erro médio {sum(res)/len(res):.1f} m, máx {max(res):.1f} m")
rejected = sorted({p[4] for p in pairs} - {p[4] for p in P})
print("códigos descartados no ajuste (OSM provavelmente errado):", rejected)

# inversa (metros -> px)
(a, b, c), (d, e, f_) = T
det = a * e - b * d


def inv(X, Z):
    X -= c; Z -= f_
    return (e * X - b * Z) / det, (-d * X + a * Z) / det


# ---------- cada prédio OSM -> forma oficial -> nomes ----------
result = {}
claimed = defaultdict(list)
for bld in osm:
    px, py = inv(*bld["c"])
    sid = shape_at(px, py, radius=3)
    if sid is not None and sid in by_shape:
        claimed[sid].append(bld)
# 2ª passada: formas oficiais ainda sem prédio -> prédio OSM que contém o centro da forma,
# ou o mais próximo (até 10 m) que ainda não tenha nome oficial
def point_in(ring, X, Z):
    inside = False
    for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
        if (z0 > Z) != (z1 > Z) and X < (x1 - x0) * (Z - z0) / (z1 - z0) + x0:
            inside = not inside
    return inside


taken = {b["id"] for blds in claimed.values() for b in blds}
for sid in by_shape:
    if sid in claimed:
        continue
    X, Z = apply(T, shapes[sid]["cx"], shapes[sid]["cy"])
    cand = [b for b in osm if b["id"] not in taken and point_in(b["ring"], X, Z)]
    if not cand:
        near = sorted((math.hypot(b["c"][0] - X, b["c"][1] - Z), i) for i, b in enumerate(osm) if b["id"] not in taken)
        if near and near[0][0] <= 10:
            cand = [osm[near[0][1]]]
    if cand:
        claimed[sid].append(cand[0])
        taken.add(cand[0]["id"])

# Se vários prédios OSM caem na mesma forma, todos recebem os nomes daquela forma
for sid, blds in claimed.items():
    for bld in blds:
        result[bld["id"]] = by_shape[sid]

missing = [f"{e['setor']}{e['numero']:02d} {e['nome']}" for sid, lst in by_shape.items() if sid not in claimed for e in lst]
print("prédios OSM com nome oficial:", len(result))
print("entradas oficiais sem prédio OSM correspondente:", len(missing))
for m in missing: print("   -", m)
print("marcadores fora de qualquer prédio:", unplaced)

json.dump({"fonte": "mapas/oficiais/Campina_Grande_Horizontal.pdf (Prefeitura Universitária / UFCG)",
           "predios": result}, open(out_p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---------- imagem de conferência: contornos OSM sobre o mapa oficial ----------
ov = base.copy().convert("RGB")
dr = ImageDraw.Draw(ov)
for bld in osm:
    pts = [inv(X, Z) for X, Z in bld["ring"]]
    col = (0, 160, 0) if bld["id"] in result else (120, 0, 160)
    dr.line(pts, fill=col, width=2)
ov.crop((0, 0, MAP_MAX_X, H)).save(overlay_p)
