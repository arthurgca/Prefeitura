"""Gera a lista de blocos dados/blocos.csv e a planilha-modelo dados/obras.xlsx (com fotos de exemplo em dados/fotos/).

A planilha em uso no Google Sheets lê dados/blocos.csv do GitHub (IMPORTDATA): para incluir um campus nela,
basta gerar e publicar o CSV, sem importar a planilha-modelo de novo.
Uso: python -I ferramentas/gerar_planilha_exemplo.py [saida.xlsx]   (a partir da pasta do projeto)
"""
import ast
import csv
import json
import os
import sys
from datetime import date

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "dados", "obras.xlsx")
CSV_BLOCOS = os.path.join(ROOT, "dados", "blocos.csv")
CSV_URL = "https://raw.githubusercontent.com/arthurgca/Prefeitura/main/dados/blocos.csv"
ULTIMA_LINHA = 1000  # linhas já formatadas e com listas nas abas Obras e Rascunho
FOTOS = os.path.join(ROOT, "dados", "fotos")

# Legenda oficial (mesma transcrição usada em ferramentas/mapa_oficial/assemble.py)
src = open(os.path.join(ROOT, "ferramentas", "mapa_oficial", "assemble.py"), encoding="utf-8").read()
LEG = ast.literal_eval(src.split("LEG = ", 1)[1].split("\nSECTOR_NAME", 1)[0])

# Blocos de cada campus: (campus, setor, nº, nome). O campus é o valor `planilha` de CAMPUSES no app.js.
BLOCOS = [("Sede", sec, i, n) for sec, names in LEG.items() for i, n in enumerate(names, start=1)]
for campus, arquivo in (("CCBS", "nomes_ccbs.json"), ("Sousa Centro", "nomes_sousa_centro.json"),
                        ("Sousa BR-230", "nomes_sousa_br230.json")):
    with open(os.path.join(ROOT, "mapas", "oficiais", arquivo), encoding="utf-8") as fh:
        BLOCOS += sorted({(campus, e["setor"], e["numero"], e["nome"])
                          for entries in json.load(fh)["predios"].values() for e in entries})


def rotulo_bloco(campus, setor, num, nome):
    """Opção da lista de blocos, ex.: "Sousa Centro · C02 · CENTRAL DE AULAS". O server.py lê o campus e o código daqui."""
    ref = f"{setor}{num:02d}"
    return f"{campus} · {ref} · {nome.removesuffix(f' ({ref})')}"


ROTULOS = {b[:3]: rotulo_bloco(*b) for b in BLOCOS}

STATUS = ["Planejada", "Em andamento", "Paralisada", "Concluída"]
TIPOS = ["Pintura", "Reforma", "Cobertura", "Elétrica", "Hidráulica", "Climatização", "Acessibilidade",
         "Impermeabilização", "Esquadrias", "Piso", "Outro"]

HEADERS = [
    ("ID", 12, "Identificador único da obra. Exemplos usam o prefixo EX-."),
    ("Bloco", 48, "Escolha na lista. Digite parte do nome ou do código para filtrar (ex.: reitoria, C02)."),
    ("Serviço", 30, "Título curto do serviço (aparece no marcador do mapa)."),
    ("Tipo", 16, "Categoria do serviço (lista)."),
    ("Status", 14, "Planejada, Em andamento, Paralisada ou Concluída (lista)."),
    ("% concluído", 12, "Percentual executado, de 0% a 100%."),
    ("Início", 12, "Data de início (ou prevista)."),
    ("Previsão de término", 14, "Data prevista para conclusão."),
    ("Conclusão", 12, "Data real de conclusão (só quando concluída)."),
    ("Responsável (fiscal)", 22, "Servidor responsável pela fiscalização."),
    ("Empresa", 24, "Empresa contratada ou 'Equipe própria (PU)'."),
    ("Contrato/Processo", 18, "Número do contrato ou processo."),
    ("Valor (R$)", 14, "Valor da obra em reais."),
    ("Descrição", 46, "Descrição do serviço."),
    ("Fotos", 46, "Caminhos ou links das fotos, separados por ponto e vírgula (;). Ex.: dados/fotos/EX-001-1.jpg"),
    ("Última atualização", 14, "Data em que esta linha foi atualizada."),
    ("Observações", 34, "Observações livres."),
]

# Linhas de EXEMPLO (fictícias), por campus: setor, nº, serviço, tipo, status, %, início, previsão, conclusão,
# fiscal, empresa, contrato, valor, descrição, nº de fotos, atualização, observações
ROWS_SEDE = [
    ("A", 1, "Pintura externa da fachada", "Pintura", "Em andamento", 0.65, date(2026, 10, 5), date(2027, 1, 30), None,
     "Fiscal Exemplo 1", "Construtora Exemplo Ltda.", "CT 000/2026", 185000,
     "Lixamento, tratamento de fissuras e pintura acrílica das quatro fachadas, incluindo o letreiro.", 3,
     date(2026, 12, 15), "Fachada sul concluída; iniciando a norte."),
    ("A", 1, "Troca de esquadrias do térreo", "Esquadrias", "Planejada", 0, date(2027, 2, 10), date(2027, 5, 30), None,
     "Fiscal Exemplo 1", "", "PROC 0000/2026", 96000,
     "Substituição das janelas de ferro do térreo por alumínio com vidro laminado.", 0,
     date(2026, 12, 10), "Aguardando licitação."),
    ("A", 1, "Rampa de acesso da entrada principal", "Acessibilidade", "Concluída", 1, date(2026, 4, 6), date(2026, 5, 29), date(2026, 5, 22),
     "Fiscal Exemplo 4", "Equipe própria (PU)", "OS 0002/2026", 18500,
     "Rampa com corrimão duplo e piso tátil na entrada principal da Reitoria.", 1,
     date(2026, 5, 22), ""),
    ("A", 19, "Substituição da cobertura", "Cobertura", "Em andamento", 0.30, date(2026, 11, 3), date(2027, 3, 15), None,
     "Fiscal Exemplo 2", "Coberturas Exemplo S.A.", "CT 001/2026", 420000,
     "Troca das telhas de fibrocimento por telha termoacústica e revisão das calhas.", 2,
     date(2026, 12, 12), "Acervo da ala leste protegido com lonas."),
    ("A", 19, "Climatização da sala de leitura", "Climatização", "Planejada", 0, date(2027, 4, 1), date(2027, 6, 30), None,
     "Fiscal Exemplo 3", "", "PROC 0002/2026", 135000,
     "Instalação de sistema de ar-condicionado na sala de leitura do térreo.", 0,
     date(2026, 12, 8), "Depende da conclusão da cobertura."),
    ("A", 19, "Pintura interna do acervo", "Pintura", "Concluída", 1, date(2026, 3, 9), date(2026, 5, 15), date(2026, 5, 8),
     "Fiscal Exemplo 2", "Equipe própria (PU)", "OS 0003/2026", 22000,
     "Pintura das paredes e tetos das salas do acervo.", 1,
     date(2026, 5, 8), ""),
    ("A", 2, "Revisão das instalações elétricas", "Elétrica", "Em andamento", 0.80, date(2026, 8, 18), date(2026, 12, 20), None,
     "Fiscal Exemplo 3", "Equipe própria (PU)", "OS 0000/2026", 38000,
     "Troca de quadros de distribuição, disjuntores e cabeamento do 1º pavimento.", 2,
     date(2026, 12, 16), ""),
    ("A", 6, "Impermeabilização da laje", "Impermeabilização", "Concluída", 1, date(2026, 6, 2), date(2026, 8, 31), date(2026, 8, 25),
     "Fiscal Exemplo 2", "Impermeabilizações Exemplo ME", "CT 002/2026", 74500,
     "Manta asfáltica sobre a laje da cozinha e do refeitório.", 2,
     date(2026, 8, 25), "Teste de estanqueidade aprovado."),
    ("B", 4, "Adequação de banheiros (acessibilidade)", "Acessibilidade", "Planejada", 0, date(2027, 3, 1), date(2027, 7, 31), None,
     "Fiscal Exemplo 4", "", "PROC 0001/2026", 152000,
     "Banheiros acessíveis no térreo e rampas nas entradas laterais.", 0,
     date(2026, 12, 1), "Projeto executivo em revisão."),
    ("C", 8, "Climatização das salas de aula", "Climatização", "Paralisada", 0.45, date(2026, 7, 14), date(2026, 11, 30), None,
     "Fiscal Exemplo 3", "Climatização Exemplo Ltda.", "CT 003/2026", 210000,
     "Instalação de aparelhos split e adequação da rede elétrica das salas.", 1,
     date(2026, 12, 5), "Paralisada aguardando aumento de carga da subestação."),
    ("C", 8, "Troca do forro das salas", "Reforma", "Em andamento", 0.50, date(2026, 10, 19), date(2027, 1, 29), None,
     "Fiscal Exemplo 4", "Construtora Exemplo Ltda.", "CT 004/2026", 64000,
     "Substituição do forro de gesso danificado por forro mineral nas salas do 1º pavimento.", 2,
     date(2026, 12, 11), ""),
    ("C", 16, "Recuperação do piso dos corredores", "Piso", "Em andamento", 0.15, date(2026, 12, 1), date(2027, 2, 28), None,
     "Fiscal Exemplo 4", "Equipe própria (PU)", "OS 0001/2026", 27000,
     "Substituição do piso cerâmico danificado nos corredores do térreo.", 1,
     date(2026, 12, 14), ""),
]
ROWS_CCBS = [
    ("D", 6, "Pintura interna da biblioteca", "Pintura", "Em andamento", 0.40, date(2026, 11, 16), date(2027, 1, 22), None,
     "Fiscal Exemplo 5", "Equipe própria (PU)", "OS 0004/2026", 16500,
     "Pintura das paredes e do teto do salão de leitura e do acervo.", 1,
     date(2026, 12, 14), ""),
    ("D", 12, "Revisão da cobertura", "Cobertura", "Planejada", 0, date(2027, 3, 8), date(2027, 5, 28), None,
     "Fiscal Exemplo 5", "", "PROC 0003/2026", 88000,
     "Troca de telhas danificadas e limpeza das calhas do Núcleo de Apoio ao Ensino.", 0,
     date(2026, 12, 9), "Aguardando licitação."),
    ("D", 1, "Rampas e piso tátil nos acessos", "Acessibilidade", "Concluída", 1, date(2026, 8, 3), date(2026, 9, 30), date(2026, 9, 25),
     "Fiscal Exemplo 6", "Construtora Exemplo Ltda.", "CT 005/2026", 47000,
     "Rampas com corrimão e piso tátil nas entradas da Central de Aulas I.", 1,
     date(2026, 9, 25), ""),
]
ROWS_SOUSA_CENTRO = [
    ("A", 2, "Climatização do auditório", "Climatização", "Em andamento", 0.55, date(2026, 10, 26), date(2027, 1, 15), None,
     "Fiscal Exemplo 7", "Climatização Exemplo Ltda.", "CT 006/2026", 98000,
     "Troca dos aparelhos de ar-condicionado e revisão da rede elétrica do auditório.", 1,
     date(2026, 12, 16), ""),
    ("C", 1, "Pintura externa", "Pintura", "Planejada", 0, date(2027, 2, 15), date(2027, 4, 9), None,
     "Fiscal Exemplo 7", "", "PROC 0004/2026", 41000,
     "Tratamento de fissuras e pintura das fachadas do Bloco Administrativo.", 0,
     date(2026, 12, 10), "Aguardando licitação."),
]
ROWS_SOUSA_BR230 = [
    ("B", 1, "Revisão das instalações hidráulicas", "Hidráulica", "Paralisada", 0.35, date(2026, 9, 14), date(2026, 12, 11), None,
     "Fiscal Exemplo 8", "Construtora Exemplo Ltda.", "CT 007/2026", 57000,
     "Troca de tubulações e registros dos banheiros da residência.", 1,
     date(2026, 12, 7), "Paralisada aguardando entrega de material."),
    ("A", 8, "Troca do piso da quadra", "Piso", "Concluída", 1, date(2026, 5, 11), date(2026, 7, 31), date(2026, 7, 24),
     "Fiscal Exemplo 8", "Equipe própria (PU)", "OS 0005/2026", 63000,
     "Recuperação do contrapiso e pintura das marcações da quadra do ginásio.", 1,
     date(2026, 7, 24), ""),
]
ROWS = [(campus, *r) for campus, rows in (("Sede", ROWS_SEDE), ("CCBS", ROWS_CCBS), ("Sousa Centro", ROWS_SOUSA_CENTRO),
                                          ("Sousa BR-230", ROWS_SOUSA_BR230)) for r in rows]

STATUS_COLORS = {"Planejada": "#3b82f6", "Em andamento": "#f59e0b", "Paralisada": "#ef4444", "Concluída": "#22c55e"}


def foto_exemplo(path, obra_id, servico, idx, total, status):
    """Imagem neutra marcada como FOTO DE EXEMPLO (não é foto real)."""
    W, H = 960, 640
    img = Image.new("RGB", (W, H), "#e5e7eb")
    d = ImageDraw.Draw(img)
    for i in range(0, W + H, 40):  # listras diagonais discretas
        d.line([(i, 0), (i - H, H)], fill="#d6d9de", width=14)
    d.rectangle([0, 0, W, 90], fill=STATUS_COLORS.get(status, "#64748b"))
    try:
        f_big = ImageFont.truetype("arialbd.ttf", 54)
        f_mid = ImageFont.truetype("arial.ttf", 34)
    except OSError:
        f_big = f_mid = ImageFont.load_default()
    d.text((30, 18), "FOTO DE EXEMPLO", fill="white", font=f_big)
    d.text((30, 250), f"{obra_id} — {servico}", fill="#111827", font=f_mid)
    d.text((30, 310), f"Foto {idx} de {total} · substitua pela foto real da obra", fill="#374151", font=f_mid)
    img.save(path, quality=85)


COL = {h: j for j, (h, _, _) in enumerate(HEADERS, start=1)}
L = {h: get_column_letter(j) for h, j in COL.items()}


def _configurar_aba_obras(ws, rows_data, *, head_fill, input_fill, arial, bold_white, border, tab_color):
    """Configura uma aba com estrutura padrão de obras (usada em 'Obras' e 'Rascunho')."""
    ws.sheet_properties.tabColor = tab_color
    ws.append([h for h, _, _ in HEADERS])
    for j, (h, w, note) in enumerate(HEADERS, start=1):
        c = ws.cell(row=1, column=j)
        c.font = bold_white
        c.fill = head_fill
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.comment = Comment(note, "Prefeitura Universitária")
        ws.column_dimensions[get_column_letter(j)].width = w
    ws.row_dimensions[1].height = 32

    for k, r in enumerate(rows_data, start=1):
        (campus, sec, num, serv, tipo, status, pct, ini, prev, concl, fiscal, emp, contrato, valor, desc, nfotos, atual, obs) = r
        obra_id = f"EX-{k:03d}"
        fotos = []
        for i in range(1, nfotos + 1):
            rel = f"dados/fotos/{obra_id}-{i}.jpg"
            foto_exemplo(os.path.join(ROOT, rel), obra_id, serv, i, nfotos, status)
            fotos.append(rel)
        ws.append([obra_id, ROTULOS[campus, sec, num], serv, tipo, status, pct, ini, prev, concl, fiscal, emp, contrato,
                   valor, desc, "; ".join(fotos), atual, obs])

    n_last = ws.max_row
    end = ULTIMA_LINHA
    cols_texto = {COL[h] for h in ("Bloco", "Serviço", "Descrição", "Fotos", "Observações")}
    for row in ws.iter_rows(min_row=2, max_row=end, max_col=len(HEADERS)):
        for c in row:
            c.font = arial
            c.border = border
            c.alignment = Alignment(vertical="top", wrap_text=c.column in cols_texto)
            c.fill = input_fill
    for r in range(2, end + 1):
        ws.cell(row=r, column=COL["% concluído"]).number_format = "0%"
        for h in ("Início", "Previsão de término", "Conclusão", "Última atualização"):
            ws.cell(row=r, column=COL[h]).number_format = "DD/MM/YYYY"
        ws.cell(row=r, column=COL["Valor (R$)"]).number_format = '"R$" #,##0.00'
    # As opções de Bloco e Tipo vêm da aba Blocos: para mudar a lista, edite a aba, não a regra
    dv_bloco = DataValidation(type="list", formula1="Blocos!$A$2:$A$2000", allow_blank=True,
                              error="Escolha um bloco da lista.", showErrorMessage=True)
    dv_status = DataValidation(type="list", formula1='"' + ",".join(STATUS) + '"', allow_blank=True)
    dv_tipo = DataValidation(type="list", formula1="Blocos!$C$2:$C$200", allow_blank=True)
    dv_pct = DataValidation(type="decimal", operator="between", formula1="0", formula2="1", allow_blank=True,
                            error="Use um percentual entre 0% e 100%.", showErrorMessage=True)
    for dv, h in ((dv_bloco, "Bloco"), (dv_status, "Status"), (dv_tipo, "Tipo"),
                  (dv_pct, "% concluído")):
        col = L[h]
        ws.add_data_validation(dv)
        dv.add(f"{col}2:{col}{end}")
    ws.freeze_panes = "B2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(HEADERS))}{max(n_last, 2)}"


def main():
    os.makedirs(FOTOS, exist_ok=True)
    with open(CSV_BLOCOS, "w", encoding="utf-8", newline="") as fh:
        csv.writer(fh, lineterminator="\n").writerows([["Bloco"], *([r] for r in ROTULOS.values())])
    wb = Workbook()
    arial = Font(name="Arial", size=10)
    bold_white = Font(name="Arial", size=10, bold=True, color="FFFFFF")
    head_fill = PatternFill("solid", fgColor="1F3A5F")
    draft_head_fill = PatternFill("solid", fgColor="475569")
    input_fill = PatternFill("solid", fgColor="FFF9DB")
    thin = Side(style="thin", color="D0D7DE")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    # ---------- Aba Blocos (referência oficial) ----------
    wsB = wb.create_sheet("Blocos")
    wsB.sheet_properties.tabColor = "64748B"
    wsB["A1"], wsB["C1"], wsB["E1"] = "Bloco", "Tipos de serviço", "Atualização automática (Google Sheets)"
    for i, rotulo in enumerate(ROTULOS.values(), start=2):
        wsB.cell(row=i, column=1, value=rotulo)
    for i, tipo in enumerate(TIPOS, start=2):
        wsB.cell(row=i, column=3, value=tipo)
    for i, texto in enumerate((
        "Faça uma vez só: apague a coluna A inteira, dê dois cliques na célula abaixo, copie o texto dela e cole em A1.",
        f'=IMPORTDATA("{CSV_URL}")',
        "Depois disso, blocos e campi novos entram na lista sozinhos.",
    ), start=2):
        c = wsB.cell(row=i, column=5, value=texto)
        c.data_type = "s"  # a fórmula aqui é só um texto para copiar
        c.quotePrefix = True
    for row in wsB.iter_rows():
        for c in row:
            c.font = arial
    for ref in ("A1", "C1", "E1"):
        wsB[ref].font = bold_white
        wsB[ref].fill = head_fill
    for col, w in zip("ABCDE", (80, 3, 22, 3, 100)):
        wsB.column_dimensions[col].width = w
    wsB.freeze_panes = "A2"

    # ---------- Aba Obras (produção — lida pelo mapa) ----------
    ws = wb.active
    ws.title = "Obras"
    _configurar_aba_obras(
        ws, ROWS,
        head_fill=head_fill, input_fill=input_fill, arial=arial,
        bold_white=bold_white, border=border,
        tab_color="16A34A",
    )

    # ---------- Aba Rascunho (área de edição — ignorada pelo mapa) ----------
    wsR = wb.create_sheet("Rascunho", 1)
    _configurar_aba_obras(
        wsR, [],
        head_fill=draft_head_fill, input_fill=input_fill, arial=arial,
        bold_white=bold_white, border=border,
        tab_color="F59E0B",
    )

    # ---------- Aba Instruções ----------
    wsI = wb.create_sheet("Instruções", 2)
    wsI.sheet_properties.tabColor = "1F3A5F"
    lines = [
        ("Planilha de obras — Mapa 3D UFCG", True),
        ("", False),
        ("ATENÇÃO: as linhas com ID começando em EX- são FICTÍCIAS, apenas para demonstrar o formato.", True),
        ("Apague-as ao começar a usar a planilha com dados reais.", False),
        ("", False),
        ("Fluxo recomendado (Rascunho -> Obras):", True),
        ("• Aba 'Rascunho': use para cadastrar novas obras, preencher aos poucos e revisar informações.", False),
        ("  O mapa 3D NUNCA lê a aba 'Rascunho', nem as abas 'Instruções' e 'Blocos'.", False),
        ("• Aba 'Obras': é a única aba lida pelo servidor para gerar o snapshot publicado no mapa 3D.", False),
        ("  Quando uma obra em 'Rascunho' estiver revisada e pronta, copie/mova a linha para a aba 'Obras'.", False),
        ("• Dica no Google Sheets: proteja a aba 'Obras' (Dados -> Proteger páginas e intervalos) para que apenas", False),
        ("  responsáveis aprovados publiquem, mantendo a aba 'Rascunho' liberada para toda a equipe.", False),
        ("", False),
        ("Como preencher (uma linha por obra):", True),
        ("• Bloco: escolha na lista. Digite parte do nome ou do código para filtrar (ex.: reitoria, C02).", False),
        ("  A opção já traz o campus, o código do mapa oficial e o nome. Não digite o bloco à mão.", False),
        ("• A lista de blocos vem da coluna A da aba 'Blocos'. Para atualizá-la sozinha no Google Sheets, siga a instrução daquela aba.", False),
        ("• Tipo: para incluir um tipo de serviço, escreva-o no fim da coluna C da aba 'Blocos'.", False),
        ("• Um bloco pode ter várias obras: use uma linha para cada, repetindo o mesmo bloco.", False),
        ("  Nos exemplos: Reitoria (A01) e Biblioteca Central (A19) têm 3 obras cada; CAA (C08) tem 2.", False),
        ("  No mapa, o bloco fica com a cor da obra mais urgente (Paralisada > Em andamento > Planejada > Concluída)", False),
        ("  e o cartão do bloco lista todas as obras.", False),
        ("• Status: Planejada, Em andamento, Paralisada ou Concluída. A cor do bloco no mapa segue o status.", False),
        ("• % concluído: de 0% a 100%.", False),
        ("• Fotos: insira imagens direto na célula (Inserir -> Imagem -> Inserir imagem na célula) ou cole links públicos", False),
        ("  separados por ponto e vírgula (;). Ao copiar uma linha de 'Rascunho' para 'Obras', as fotos na célula vão juntas.", False),
        ("• Não renomeie a aba 'Obras' nem os cabeçalhos da linha 1: o servidor valida ambos antes de atualizar o snapshot.", False),
        ("", False),
        ("O servidor sincroniza automaticamente a aba 'Obras' em um snapshot validado no disco; se houver erro", False),
        ("temporário na planilha ou na rede, o mapa continua exibindo o último snapshot válido.", False),
    ]
    for i, (t, b) in enumerate(lines, start=1):
        c = wsI.cell(row=i, column=1, value=t)
        c.font = Font(name="Arial", size=12 if i == 1 else 10, bold=b)
    wsI.column_dimensions["A"].width = 120

    wb.save(OUT)
    print("salvo:", OUT, "| abas:", wb.sheetnames, "| obras de exemplo:", len(ROWS), "| blocos na lista:", len(ROTULOS))


if __name__ == "__main__":
    main()
