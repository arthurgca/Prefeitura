# Obras — Prefeitura Universitária (UFCG)

Mapa 3D interativo do **Campus Campina Grande (Sede)** da Universidade Federal de Campina Grande (**UFCG**), desenvolvido em JavaScript + Three.js, para acompanhamento visual de obras e intervenções nos blocos da instituição a partir de uma planilha no **Google Sheets** (ou arquivo local `.xlsx`).

---

## Funcionalidades

- **Mapa 3D do Campus Sede**: edificações, ruas, calçadas e áreas do OpenStreetMap integrados à nomenclatura oficial de setores e blocos da Prefeitura Universitária da UFCG.
- **Acompanhamento de obras por status**: destaque visual nos blocos e etiquetas flutuantes por prioridade (`Paralisada`, `Em andamento`, `Planejada`, `Concluída`), com filtro por status e percentual de execução.
- **Fotos direto na planilha**: suporte nativo a imagens inseridas diretamente nas células (ou sobre as células) do Google Sheets / Excel, exibidas nos detalhes do bloco e em galeria *lightbox* com suporte a *swipe*.
- **Interface *mobile-first***: barra de busca flutuante compacta, controles ergonômicos para o polegar e *bottom sheets* arrastáveis (meia-altura / tela cheia) em celulares, mantendo painéis laterais completos no desktop.
- **Navegação estilo mapa**: no computador, arrastar move, botão direito (ou `Ctrl`/`Shift` + arrastar) gira, a roda dá zoom no cursor e `WASD`/setas também movem; no celular, um dedo move, a pinça dá zoom (e gira ao torcer) e dois dedos lado a lado giram/inclinam.
- **Proxy seguro em Python**: evita erros de CORS do Google Sheets, filtra apenas as colunas públicas da aba configurada (sem expor o `.xlsx` bruto ou abas internas), bloqueia arquivos não-raster (como `.svg`) e aplica cabeçalhos de segurança (`CSP`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).

---

## Como rodar localmente (Docker)

### 1. Configurar o `.env`

Copie o arquivo de exemplo e preencha o link da sua planilha do Google Sheets:

```bash
cp .env.example .env
```

Exemplo de `.env`:

```env
APP_PORT=8080
GOOGLE_SHEETS_URL=https://docs.google.com/spreadsheets/d/SEU_ID_AQUI/edit?usp=sharing
OBRAS_SHEET_NAME=Obras
SHEETS_CACHE_SECONDS=60
```

> **Dica:** A planilha no Google Sheets precisa estar compartilhada como **"Qualquer pessoa com o link pode ver"** (ou publicada na web). Se `GOOGLE_SHEETS_URL` ficar vazio, o servidor utiliza automaticamente o arquivo local `dados/obras.xlsx`.

### 2. Subir o container

```bash
docker compose up -d --build
```

Acesse: **http://localhost:8080** (healthcheck em `http://localhost:8080/healthz`).

---

## Deploy no Portainer (via GitHub)

1. No Portainer, acesse **Stacks → + Add stack**.
2. Defina o nome (ex.: `obras-pu-ufcg`) e selecione **Build method: Repository**.
3. Preencha os dados do repositório:
   - **Repository URL**: `https://github.com/arthurgca/Prefeitura`
   - **Repository reference**: `refs/heads/main`
   - **Compose path**: `docker-compose.yml`
4. Em **Environment variables**, adicione:
   - `APP_PORT` (ex.: `8080`)
   - `GOOGLE_SHEETS_URL` (link da planilha no Google Sheets)
   - `OBRAS_SHEET_NAME` (padrão: `Obras`)
   - `SHEETS_CACHE_SECONDS` (ex.: `30` ou `60`)
   - `ALLOW_SAMPLE_FALLBACK` (recomendado `false` em produção para nunca exibir dados de exemplo caso `GOOGLE_SHEETS_URL` fique vazio)
5. Clique em **Deploy the stack**.

> A imagem é construída localmente a partir do `Dockerfile` (`pull_policy: build` no compose), então não existe imagem para baixar de um registry. Ao atualizar a stack, deixe **Re-pull image** desmarcado.

> Em produção, recomenda-se publicar o container atrás de um *reverse proxy* com HTTPS (Nginx Proxy Manager, Traefik ou Caddy).

---

## Como preencher a planilha de obras

Mantenha uma aba chamada **`Obras`** (ou ajuste `OBRAS_SHEET_NAME`) com os cabeçalhos abaixo:

| Coluna | Descrição |
|---|---|
| `ID` | Identificador único da obra (ex.: `OB-001`) |
| `Setor` | Setor no mapa oficial (`A`, `B`, `C` ou `E`) |
| `Nº no mapa` | Número do bloco no mapa oficial (ex.: `1` para `A01 - Reitoria`) |
| `Serviço` | Título curto da obra/intervenção |
| `Tipo` | Categoria (Pintura, Reforma, Cobertura, Elétrica, etc.) |
| `Status` | `Planejada`, `Em andamento`, `Paralisada` ou `Concluída` |
| `% concluído` | Percentual de `0%` a `100%` |
| `Início` | Data de início (`dd/mm/aaaa`) |
| `Previsão de término` | Data prevista de conclusão (`dd/mm/aaaa`) |
| `Conclusão` | Data real de conclusão (opcional) |
| `Responsável (fiscal)` | Fiscal responsável |
| `Empresa` | Empresa contratada ou equipe própria |
| `Contrato/Processo` | Número do contrato ou processo |
| `Valor (R$)` | Valor estimado/contratado |
| `Descrição` | Detalhamento do serviço |
| `Fotos` | Imagens inseridas na célula ou links `https://` separados por `;` |
| `Última atualização` | Data da última atualização |
| `Observações` | Notas complementares |

### Como adicionar fotos
- **Direto na planilha (recomendado):** use *Inserir → Imagem → Inserir imagem na célula* (ou *Sobre as células*) na linha da obra. Para várias fotos na mesma obra, crie colunas extras como `Foto 1`, `Foto 2`, `Foto 3` na mesma linha.
- **Via link:** também é possível colar URLs `https://` (incluindo links públicos do Google Drive) ou caminhos locais em `dados/fotos/` separados por `;` ou quebra de linha.
- **Privacidade:** apenas as colunas públicas listadas acima são enviadas ao navegador em `/api/obras.json`; outras abas ou colunas extras da planilha não são expostas.

---

## Rodar sem Docker (desenvolvimento)

Com Python 3.10+ instalado:

```bash
python server.py
```

O servidor lê automaticamente o `.env` da raiz (se existir) e sobe em `http://localhost:8080`.

Para gerar novamente a planilha e fotos de exemplo:

```bash
python ferramentas/gerar_planilha_exemplo.py
```

---

## Estrutura do projeto

```text
.
├── index.html             # Página principal (Three.js local via importmap)
├── style.css              # Layout responsivo mobile-first
├── app.js                 # Cena 3D, controles, busca e visualização de obras
├── server.py              # Servidor HTTP com gzip/cache, proxy Google Sheets, parser filtrado e extração de imagens
├── Dockerfile             # Imagem Alpine 3.21 + Python 3 (usuário não-root + healthcheck)
├── docker-compose.yml     # Orquestração endurecida (read-only, cap_drop, log rotation) para uso local e Portainer
├── .env.example           # Modelo de variáveis de ambiente
├── vendor/                # Bundle local do Three.js 0.170.0 (sem dependência de CDN externo)
├── dados/
│   ├── obras.xlsx         # Planilha de exemplo (fallback local)
│   └── fotos/             # Fotos locais de exemplo
├── mapas/
│   ├── oficiais/          # PDFs oficiais da PU-UFCG e nomes_oficiais.json
│   ├── osm/               # GeoJSON do Campus Campina Grande (OpenStreetMap)
│   └── texturas/          # Texturas PBR (ambientCG) e fachadas
└── ferramentas/           # Scripts auxiliares de preparação de mapas/fachadas
```

---

## Créditos e dados

- **Mapas oficiais e nomenclatura dos blocos:** Prefeitura Universitária da UFCG.
- **Geometria base do campus:** OpenStreetMap (ODbL).
- **Texturas PBR de vias e terreno:** ambientCG (CC0).
- **Fotos de fachada de referência:** Wikimedia Commons (CC BY-SA — créditos exibidos no cartão do bloco quando aplicável).
