# Como adicionar um campus

Roteiro usado no CCBS, em Sousa - Centro e em Sousa - BR-230. Serve para uma pessoa ou para um agente de IA. O resultado é um campus novo na tela inicial, com mapa 3D, blocos oficiais e opções na planilha.

**Regra principal:** o mapa oficial da Prefeitura manda nos **nomes e códigos**; o OpenStreetMap (OSM) e o satélite mandam na **posição e na forma**. O que for deduzido ou estimado precisa ser anotado e conferido pela prefeitura do campus.

## Visão geral

| Etapa | Resultado |
|---|---|
| 1. Mapa oficial | PDFs em `mapas/oficiais/` e lista de blocos transcrita |
| 2. OpenStreetMap | `mapas/osm/ufcg_<campus>.geojson` |
| 3. Satélite | Conferência visual com grade em metros |
| 4. Nomes e ajustes | `nomes_<campus>.json` e `ajustes_<campus>.json` em `mapas/oficiais/` |
| 5. Cadastro | Entrada em `CAMPUSES`, no `app.js` |
| 6. Lista de blocos | `dados/blocos.csv` e planilha-modelo |
| 7. Testes | Campus novo funcionando e os antigos iguais |
| 8. Publicação | Commit, Portainer e conferência |

Situação dos mapas oficiais em 30/12/2026, na [página da Prefeitura](https://prefeitura.ufcg.edu.br/index.php/mapas):

- **Já no app:** Sede, CCBS, Sousa - Centro e Sousa - BR-230.
- **Com PDF, ainda fora do app:** Cuité, Pombal, Cajazeiras e Patos (Patos só na versão vertical).
- **Sem PDF na página:** Sumé.

## Antes de começar

- **Um campus ou dois?** Cada terreno distante, com mapa oficial próprio, vira uma entrada separada (caso de Sousa). Terrenos vizinhos, separados só por uma rua, ficam na mesma entrada, com dois limites (caso do CCBS).
- **Escolha os três nomes:**
  - `<campus>`, para arquivos: `sousa_centro`;
  - chave do link, no `app.js`: `sousa-centro`;
  - nome na lista de blocos (`planilha`): `Sousa Centro`. Não pode ter vírgula, `·` nem `|`.
- **Pasta de trabalho:** use uma pasta temporária **fora do projeto** para os scripts do anexo e os arquivos intermediários. Abaixo ela se chama `TMP`.
- **Coordenadas:** tudo é medido em metros a partir do centro do campus (`lon0`, `lat0`). `x` cresce para o **leste** e `z` cresce para o **sul**.

## 1. Mapa oficial

1. Baixe os PDFs (horizontal e vertical) para `mapas/oficiais/`, com o nome original.
2. Para ver o PDF com zoom, copie `ferramentas/mapa_oficial/render.html` e o PDF para `TMP`, sirva a pasta e abra no navegador (`s` é a escala):

   ```bash
   python -m http.server 8197 --bind 127.0.0.1 --directory TMP
   # http://127.0.0.1:8197/render.html?s=0.5&f=Cuite_Horizontal.pdf
   ```

3. Transcreva setor, número e nome de **todos** os blocos da legenda.
4. Anote o que não bate entre a legenda e o desenho: número repetido, marcador sem legenda, obra sem número.
5. **Descubra a orientação do desenho.** O norte nem sempre está para cima: em Sousa - Centro o mapa está girado 180°. Confirme com pontos fáceis de reconhecer, como quadra, rua de entrada, estacionamento e portaria.

## 2. OpenStreetMap

1. Ache o campus no [openstreetmap.org](https://www.openstreetmap.org) e anote o centro e o `id` do polígono `amenity=university` (ex.: `way/244635239`). Ele é o limite do terreno.
2. Baixe a área com folga de 100 a 200 m em volta, usando o script do [anexo A](#anexo-a-baixar-o-openstreetmap):

   ```bash
   python TMP/osm.py OESTE SUL LESTE NORTE mapas/osm/ufcg_<campus>.geojson
   ```

3. Avalie a qualidade do mapeamento, porque é ela que define o trabalho da etapa 4:
   - **Prédios separados e no lugar certo** (BR-230): quase só ligar nomes.
   - **Vários blocos num contorno só** (CCBS e Sousa - Centro): será preciso separar.
   - **Prédios faltando:** desenhar pelo satélite.
   - **Terreno sem polígono:** desenhar o limite.

> O script ignora relações do OSM (prédios com pátio interno, por exemplo). Se um prédio visível no site do OSM não aparecer, desenhe-o como extra.

## 3. Satélite

Gere uma página com a imagem de satélite, os contornos do OSM e a grade em metros, usando o script do [anexo B](#anexo-b-satélite-com-grade-em-metros):

```bash
# zoom 2 para campus grande; 4 a 9 para campus pequeno. Limites da vista em metros: x0 x1 z0 z1
python TMP/satelite.py TMP/sat.html mapas/osm/ufcg_<campus>.geojson LON0 LAT0 4 -120 120 -100 100
```

- Leia as coordenadas dos cantos dos prédios direto na grade.
- Compare forma e posição com o mapa oficial para ligar cada bloco ao seu prédio.
- **Imagem com nuvem ou desatualizada:** informe uma versão do [Esri Wayback](https://livingatlas.arcgis.com/wayback/) com `--versao` (no CCBS foi usada a `27982`, de 2025). A imagem vai até o nível 18; acima disso só amplia.
- O contorno do OSM e a imagem podem ter 1 a 3 m de diferença entre si. É normal.
- A imagem serve só de referência. Não a inclua no projeto.

## 4. Nomes e ajustes

Escreva um script de dados a partir do modelo do [anexo C](#anexo-c-gerar-nomes-e-ajustes). É mais fácil corrigir o script e gerar de novo do que editar coordenadas à mão no JSON.

### `nomes_<campus>.json`

Liga o `id` de cada prédio ao código e ao nome oficial:

```json
{"fonte": "Mapa oficial de ... (arquivo.pdf)",
 "predios": {"way/174196897": [{"setor": "A", "numero": 2, "nome": "BIBLIOTECA"}]}}
```

- Um prédio pode ter vários blocos na lista, e um bloco pode aparecer em mais de um prédio.
- **Nomes repetidos no mesmo campus** levam o código no fim: `CENTRAL DE AULAS (C02)`. Sem isso, a busca e a lista de obras ficam ambíguas. A lista de blocos da planilha tira o código repetido sozinha.
- Não invente número para o que não tem (quadra, portaria, obra sem código).

### `ajustes_<campus>.json`

| Campo | Uso |
|---|---|
| `remover` | `id` do OSM e o motivo. Vale para prédio, área e via |
| `nomes` | Correções manuais; têm prioridade sobre o arquivo de nomes |
| `alturas` | Altura em metros por `id` |
| `extras` | Itens GeoJSON que faltam no OSM, com `id` começando em `extra/<campus>-` |

- **Alturas:** defina para todos os blocos. Sem isso, o app deduz pelo nome (uma "Central de Aulas" vira 12 m). Referência usada: térreo 3,5 a 4,2 m; dois pavimentos 7 m; ginásio 10 m.
- **Contorno único:** remova-o e desenhe cada bloco como extra, seguindo a divisão do mapa oficial.
- **Limite do terreno:** se ele avançar sobre a rua, remova o do OSM e desenhe outro, recuado até o muro. A grade do campus segue essa linha e abre sozinha onde uma via cruza.

### Entorno

Preencha o terreno e a vizinhança desde o início; área vazia chama atenção. Propriedades que o app entende:

| Propriedade | Aparece como | Árvores |
|---|---|---|
| `natural=wood` | Mata | Muitas |
| `landuse=grass` | Gramado | Esparsas |
| `landuse=meadow` | Gramado | Nenhuma |
| `natural=grassland` | Solo seco, igual ao do campus | Nenhuma |
| `natural=scrub` | Vegetação rasteira | Só arbustos |
| `natural=bare_ground` | Terra, caminhos e pátios | Nenhuma |
| `leisure=pitch` (+ `surface`) | Quadra ou campo | Nenhuma |
| `amenity=parking` | Estacionamento | Nenhuma |
| `area:highway=footway` + `surface=concrete` | Calçada ou pátio cimentado | Nenhuma |
| `natural=tree` (ponto) | Uma árvore naquele lugar | - |
| `highway=footway` (linha) | Calçada | - |
| `highway=service` + `service=driveway` (linha) | Acesso de veículos | - |

- **Não sobreponha áreas da mesma altura**, porque elas piscam na tela. Faça os polígonos se encostarem.
- Prédios de fora do limite não são desenhados. Preencha os quarteirões vizinhos com gramado e avise que é uma simplificação.
- Em cidade, desenhe as calçadas. Em região seca, prefira `natural=grassland` ao gramado verde.

## 5. Cadastro no `app.js`

Acrescente a entrada em `CAMPUSES`:

```js
'sousa-br230': {                 // chave do link: ?campus=sousa-br230
  planilha: 'Sousa BR-230',      // nome na lista de blocos
  nome: 'Sousa - BR-230',
  descricao: 'Centro de Ciências Jurídicas e Sociais, unidade às margens da BR-230.',
  cidade: 'Sousa - PB',
  endereco: 'Rua Dr. Elias Douétts, BR-230',
  blocos: 16,                    // blocos numerados no mapa oficial
  file: './mapas/osm/ufcg_sousa_br230.geojson',
  nomes: './mapas/oficiais/nomes_sousa_br230.json',
  ajustes: './mapas/oficiais/ajustes_sousa_br230.json',
  center: { lon: -38.2593, lat: -6.78473 }, // o mesmo centro usado nos scripts
  limites: ['way/244635239'],    // um ou mais terrenos (OSM ou extra)
  faixaVias: 110,                // opcional: vias de fora até esta distância (padrão: 45 m)
  portaria: null                 // pórtico 3D, só existe na Sede
}
```

- **Endereço:** confirme em fonte oficial (mapa ou documento da UFCG).
- **Setor novo:** se a letra não estiver em `SECTOR_LABEL`, acrescente. A tabela vale para todos os campi.
- **`faixaVias`:** aumente se uma via importante aparecer cortada.

## 6. Lista de blocos

1. Em `ferramentas/gerar_planilha_exemplo.py`, acrescente `("<nome na planilha>", "nomes_<campus>.json")` à lista que monta `BLOCOS`.
2. Acrescente 2 ou 3 obras fictícias **no fim** de `ROWS`, para não mudar os IDs `EX-` existentes.
3. Feche o `dados/obras.xlsx` (Excel ou LibreOffice travam o arquivo) e rode:

   ```bash
   python -I ferramentas/gerar_planilha_exemplo.py
   ```

O script atualiza `dados/blocos.csv`, a planilha-modelo e as fotos de exemplo. **A planilha em uso não precisa ser trocada:** ela lê o `blocos.csv` do GitHub com `IMPORTDATA`.

Atualize também o `README.md` (lista de campi e links).

## 7. Testes

Suba o servidor com os dados de exemplo, sem usar a planilha real:

```bash
PORT=8199 HOST=127.0.0.1 GOOGLE_SHEETS_URL= SNAPSHOT_DIR=TMP/snap python server.py
```

- [ ] `node --check app.js` sem erros.
- [ ] A quantidade de blocos em `nomes_<campus>.json` é igual à da legenda e ao campo `blocos`.
- [ ] Tela inicial: cartão novo com endereço, blocos e obras certos.
- [ ] Mapa: blocos no lugar, nomes legíveis, vias inteiras, sem áreas vazias nem piscando.
- [ ] Grade: não passa por cima de rua nem de prédio, e abre nas entradas.
- [ ] Busca: encontra os blocos e não mostra nomes iguais.
- [ ] Clique no bloco: cartão com setor e número certos.
- [ ] Obras de exemplo no bloco certo, com a cor do status.
- [ ] "Trocar campus" e o botão voltar do navegador.
- [ ] Larguras de 320 e 360 px, sem rolagem horizontal.
- [ ] Console do navegador sem erros.
- [ ] **Os outros campi continuam iguais.**

## 8. Publicação

1. Revise com `git status` e `git diff`. Commit e push só com autorização, e sem nome de ferramenta de IA.
2. Atualize a stack no Portainer.
3. Em até cerca de uma hora, os blocos novos aparecem na lista da planilha do Google.
4. Confira o número de obras de cada campus na tela inicial.
5. Envie à prefeitura do campus a lista do que precisa ser conferido:
   - divisões de blocos feitas à mão;
   - ligações entre nome e prédio que ficaram em dúvida;
   - alturas estimadas;
   - diferenças entre a legenda e o desenho do mapa oficial;
   - o que ficou de fora.

## O que aconteceu nos campi anteriores

| Campus | Dificuldade | Solução |
|---|---|---|
| CCBS | Seis blocos num contorno só no OSM | Separados pelo mapa oficial |
| CCBS | Terreno ao norte da avenida sem polígono | Limite extra, seguindo o muro |
| CCBS | Pedaços soltos de rua (garagem do vizinho) | `remover` |
| CCBS | Satélite atual com nuvem | Versão de 2025 do Esri Wayback |
| Sousa - Centro | Mapa oficial de cabeça para baixo | Orientação confirmada pela quadra e pela via |
| Sousa - Centro | Quase todo o campus num contorno só | 22 dos 23 blocos redesenhados |
| Sousa - Centro | Legenda com dois nº 05 no Setor C | Usado o nº 06 do desenho |
| Sousa - Centro | Grade em cima da rua | Limite recuado até o muro |
| Sousa - BR-230 | Rodovia cortada | `faixaVias: 110` |
| Sousa - BR-230 | Um bloco faltando no OSM | Desenhado pelo satélite |

---

## Anexo A: baixar o OpenStreetMap

Salve como `TMP/osm.py`. A API do OSM aceita áreas pequenas (até 50 mil pontos), o que basta para um campus.

```python
# uso: python osm.py OESTE SUL LESTE NORTE saida.geojson
import json, sys, urllib.request

oeste, sul, leste, norte = map(float, sys.argv[1:5])
url = f"https://api.openstreetmap.org/api/0.6/map.json?bbox={oeste},{sul},{leste},{norte}"
req = urllib.request.Request(url, headers={"User-Agent": "campus-map-prep/1.0"})
dados = json.load(urllib.request.urlopen(req, timeout=60))["elements"]

UTEIS = ("building", "highway", "amenity", "landuse", "leisure", "natural", "sport", "water", "waterway")
LINHAS = ("highway", "barrier", "waterway", "railway")
nos = {e["id"]: [e["lon"], e["lat"]] for e in dados if e["type"] == "node"}
feats = []
for e in dados:
    t = e.get("tags") or {}
    if not any(k in t for k in UTEIS):
        continue
    if e["type"] == "node":
        if t.get("natural") != "tree":
            continue
        geo = {"type": "Point", "coordinates": nos[e["id"]]}
    elif e["type"] == "way":
        c = [nos[n] for n in e["nodes"] if n in nos]
        if len(c) < 2:
            continue
        fechado = e["nodes"][0] == e["nodes"][-1] and len(c) > 3
        area = fechado and (t.get("area") == "yes" or "area:highway" in t or not any(k in t for k in LINHAS))
        geo = {"type": "Polygon", "coordinates": [c]} if area else {"type": "LineString", "coordinates": c}
    else:
        continue  # relações não são tratadas
    feats.append({"type": "Feature", "id": f"{e['type']}/{e['id']}", "properties": t, "geometry": geo})

with open(sys.argv[5], "w", encoding="utf-8", newline="\n") as fh:
    json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False)
print(len(feats), "itens |", sum("building" in f["properties"] for f in feats), "prédios")
for f in feats:
    if f["properties"].get("amenity") == "university":
        print("possível limite:", f["id"], f["properties"].get("name", "(sem nome)"))
```

## Anexo B: satélite com grade em metros

Salve como `TMP/satelite.py` e abra a página gerada no navegador. Prédios em amarelo, limite em laranja, vias em vermelho e extras em rosa (prédios) ou azul (áreas e linhas).

```python
# uso: python satelite.py saida.html mapa.geojson LON0 LAT0 ZOOM x0 x1 z0 z1
#      [--ajustes ajustes.json] [--versao 27982] [--passo 10] [--limpo]
import argparse, json, math

ap = argparse.ArgumentParser()
for nome in ("saida", "mapa"):
    ap.add_argument(nome)
for nome in ("lon0", "lat0", "zoom", "x0", "x1", "z0", "z1"):
    ap.add_argument(nome, type=float)
ap.add_argument("--ajustes")
ap.add_argument("--versao")
ap.add_argument("--passo", type=int, default=10)
ap.add_argument("--limpo", action="store_true", help="só a imagem e a grade, sem contornos")
a = ap.parse_args()

Z, KX = 18, 111320 * math.cos(math.radians(a.lat0))
N = 2 ** Z * 256
def mundo(lon, lat):
    return (lon + 180) / 360 * N, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N
def lonlat(x, z):
    return a.lon0 + x / KX, a.lat0 - z / 110540
X0, Y0 = mundo(*lonlat(a.x0, a.z0))
X1, Y1 = mundo(*lonlat(a.x1, a.z1))
W, H = (X1 - X0) * a.zoom, (Y1 - Y0) * a.zoom
def px(p):
    x, y = mundo(*p)
    return (x - X0) * a.zoom, (y - Y0) * a.zoom
def pontos(c):
    return " ".join("%.1f,%.1f" % px(p) for p in c)

base = "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile"
if a.versao:
    base = ("https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/"
            f"default028mm/MapServer/tile/{a.versao}")
h = f'<meta charset="utf-8"><body style="margin:0;background:#000"><div style="position:relative;width:{W}px;height:{H}px;overflow:hidden">'
for x in range(int(X0 // 256), int(X1 // 256) + 1):
    for y in range(int(Y0 // 256), int(Y1 // 256) + 1):
        h += (f'<img src="{base}/{Z}/{y}/{x}" style="position:absolute;left:{(x * 256 - X0) * a.zoom}px;'
              f'top:{(y * 256 - Y0) * a.zoom}px;width:{256 * a.zoom + .5}px">')
h += f'<svg style="position:absolute;inset:0;font:11px sans-serif" width="{W}" height="{H}">'

feats = [] if a.limpo else json.load(open(a.mapa, encoding="utf-8"))["features"]
if a.ajustes and not a.limpo:
    adj = json.load(open(a.ajustes, encoding="utf-8"))
    feats = [f for f in feats if f["id"] not in adj["remover"]] + adj["extras"]
for f in feats:
    p, tipo, c = f["properties"], f["geometry"]["type"], f["geometry"]["coordinates"]
    extra, predio = f["id"].startswith("extra/"), "building" in p
    if tipo == "Polygon":
        cor = ("#f0f" if predio else "#0ff") if extra else "yellow" if predio else "orange" if p.get("amenity") == "university" else "lime"
        h += f'<polygon fill="none" stroke="{cor}" stroke-width="1.5" points="{pontos(c[0])}"/>'
        if predio:
            x, y = px([sum(q[i] for q in c[0][:-1]) / (len(c[0]) - 1) for i in (0, 1)])
            h += (f'<text x="{x}" y="{y}" fill="yellow" text-anchor="middle" '
                  f'style="paint-order:stroke;stroke:#000;stroke-width:3px">{f["id"].split("/")[1]}</text>')
    elif tipo == "LineString":
        h += f'<polyline fill="none" stroke="{"#0ff" if extra else "red"}" stroke-width="1.3" points="{pontos(c)}"/>'
    else:
        x, y = px(c)
        h += f'<circle cx="{x}" cy="{y}" r="3" fill="lime"/>'
for gx in range(int(a.x0 // a.passo * a.passo), int(a.x1) + 1, a.passo):
    x = px(lonlat(gx, a.z0))[0]
    h += f'<line x1="{x}" x2="{x}" y1="0" y2="{H}" stroke="#fff4"/><text x="{x}" y="12" fill="white">{gx}</text>'
for gz in range(int(a.z0 // a.passo * a.passo), int(a.z1) + 1, a.passo):
    y = px(lonlat(a.x0, gz))[1]
    h += f'<line y1="{y}" y2="{y}" x1="0" x2="{W}" stroke="#fff4"/><text x="2" y="{y}" fill="white">{gz}</text>'
with open(a.saida, "w", encoding="utf-8") as fh:
    fh.write(h + "</svg></div>")
print(a.saida, round(W), "x", round(H), "px")
```

## Anexo C: gerar nomes e ajustes

Salve como `TMP/dados.py`, troque os dados de exemplo e rode **na raiz do projeto**. Depois confira com `satelite.py ... --ajustes mapas/oficiais/ajustes_<campus>.json`.

```python
import json, math

CAMPUS = "exemplo"                    # nome usado nos arquivos
LON0, LAT0 = -38.22815, -6.76300      # o mesmo `center` do app.js
FONTE = "Mapa oficial de ... (mapas/oficiais/ARQUIVO.pdf, Prefeitura Universitária)."
DESCRICAO = "Ajustes sobre o OSM em .... Divisões e alturas são aproximadas, a conferir pela Prefeitura do campus."
KX = 111320 * math.cos(math.radians(LAT0))
extras, predios, alturas = [], {}, {}

def ll(x, z):
    return [round(LON0 + x / KX, 7), round(LAT0 - z / 110540, 7)]
def add(nome, props, tipo, coords):
    fid = f"extra/{CAMPUS.replace('_', '-')}-{nome}"
    extras.append({"type": "Feature", "id": fid, "properties": props, "geometry": {"type": tipo, "coordinates": coords}})
    return fid
def poly(nome, props, pts):           # polígono pelos cantos (x, z), em metros
    c = [ll(*p) for p in pts]
    return add(nome, props, "Polygon", [c + [c[0]]])
def box(nome, props, x0, z0, x1, z1):  # retângulo alinhado aos eixos
    return poly(nome, props, [(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
def line(nome, props, pts):
    return add(nome, props, "LineString", [ll(*p) for p in pts])
def trees(nome, pts):
    for i, p in enumerate(pts, 1):
        add(f"{nome}-{i}", {"natural": "tree"}, "Point", ll(*p))
def bloco(fid, setor, numero, nome, altura):
    predios.setdefault(fid, []).append({"setor": setor, "numero": numero, "nome": nome})
    alturas[fid] = altura

PREDIO = {"building": "university"}
GRAMADO, MATA, TERRA = {"landuse": "grass"}, {"natural": "wood"}, {"natural": "bare_ground"}
CIMENTO = {"area:highway": "footway", "surface": "concrete"}

# ---- troque daqui para baixo ----
remover = {"way/0": "Contorno único de vários blocos (substituído pelos extras)"}
bloco("way/1", "A", 1, "ADMINISTRAÇÃO", 4)                          # prédio que já está no OSM
bloco(box("a02", PREDIO, 10, -20, 30, -5), "A", 2, "BIBLIOTECA", 4)   # prédio desenhado
poly("jardim", MATA, [(-20, -20), (5, -20), (5, 10), (-20, 10)])
line("acesso", {"highway": "footway"}, [(-40, 0), (-20, 0)])
trees("arvore", [(-25, 5), (-25, 12)])
# ---- fim dos dados ----

def salvar(caminho, topo, grupos):    # um item por linha, para o diff do Git ficar legível
    partes = [f" {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in topo.items()]
    for k, v in grupos.items():
        lista = isinstance(v, list)
        itens = [json.dumps(i, ensure_ascii=False) for i in v] if lista else [
            f"{json.dumps(a)}: {json.dumps(b, ensure_ascii=False)}" for a, b in v.items()]
        corpo = "\n  " + ",\n  ".join(itens) + "\n " if itens else ""
        partes.append(f" {json.dumps(k)}: " + ("[" if lista else "{") + corpo + ("]" if lista else "}"))
    with open(caminho, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("{\n" + ",\n".join(partes) + "\n}\n")

codigos = [(e["setor"], e["numero"]) for lista in predios.values() for e in lista]
ids = [e["id"] for e in extras]
assert len(ids) == len(set(ids)), "há extras com id repetido"
salvar(f"mapas/oficiais/nomes_{CAMPUS}.json", {"fonte": FONTE}, {"predios": predios})
salvar(f"mapas/oficiais/ajustes_{CAMPUS}.json", {"descricao": DESCRICAO},
       {"remover": remover, "nomes": {}, "alturas": alturas, "extras": extras})
print(len(set(codigos)), "blocos |", len(extras), "extras")
```
