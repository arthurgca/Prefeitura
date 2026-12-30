# Obras — Prefeitura Universitária (UFCG)

Mapa 3D interativo dos campi da Universidade Federal de Campina Grande (**UFCG**), hoje com o **Campus Sede**, o **CCBS** e o campus de **Sousa** (Centro e BR-230), desenvolvido em JavaScript + Three.js, para acompanhamento visual de obras e intervenções nos blocos da instituição a partir de uma planilha no **Google Sheets** (ou arquivo local `.xlsx`).

---

## Funcionalidades

- **Tela inicial com os campi**: um cartão por campus, com endereço, número de blocos e resumo das obras. Cada campus tem o próprio link (`/?campus=sede`, `/?campus=ccbs`, `/?campus=sousa-centro`, `/?campus=sousa-br230`).
- **Mapa 3D de cada campus**: edificações, ruas, calçadas e áreas do OpenStreetMap integrados à nomenclatura oficial de setores e blocos da Prefeitura Universitária da UFCG.
- **Acompanhamento de obras por status**: destaque visual nos blocos e etiquetas flutuantes por prioridade (`Paralisada`, `Em andamento`, `Planejada`, `Concluída`), com filtro por status e percentual de execução.
- **Fotos direto na planilha**: suporte nativo a imagens inseridas diretamente nas células (ou sobre as células) do Google Sheets / Excel, exibidas nos detalhes do bloco e em galeria *lightbox* com suporte a *swipe*.
- **Padrão Digital de Governo (GovBR-DS)**: interface feita com os web components oficiais `br-*` (2.8.0), os tokens do `@govbr-ds/core` (3.7.0) e a fonte Rawline, servidos de `vendor/`, sem CDN nem etapa de build. Para atualizar, copie `dist/webcomponents/*.js` e `dist/core-tokens.min.css` dos pacotes npm para uma pasta com a nova versão e ajuste os caminhos no `index.html`.
- **Interface *mobile-first***: barra de busca flutuante compacta, controles ergonômicos para o polegar e *bottom sheets* arrastáveis (meia-altura / tela cheia) em celulares, mantendo painéis laterais completos no desktop.
- **Navegação estilo mapa**: no computador, arrastar move, botão direito (ou `Ctrl`/`Shift` + arrastar) gira, a roda dá zoom no cursor e `WASD`/setas também movem; no celular, um dedo move, a pinça dá zoom (e gira ao torcer) e dois dedos lado a lado giram/inclinam.
- **Snapshot validado em disco & privacidade**: o servidor em Python sincroniza a planilha em segundo plano, valida a existência da aba `Obras` e dos cabeçalhos obrigatórios, filtra apenas as colunas públicas e imagens raster seguras, e salva um snapshot atômico em disco (`SNAPSHOT_DIR`, persistido em volume mesmo com container `read_only`). O mapa 3D consome somente esse snapshot — nunca expõe a planilha, o link do Google Sheets nem abas internas (como `Rascunho`, `Instruções` e `Blocos`), e continua no ar mesmo se o Google Sheets oscilar ou houver erro temporário de edição.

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

## Como preencher a planilha de obras (fluxo `Rascunho` → `Obras`)

A planilha-modelo possui 4 abas:
- **`Obras`** *(produção)*: única aba lida pelo servidor para gerar o snapshot publicado no mapa 3D.
- **`Rascunho`**: cópia com a mesma estrutura e as mesmas listas de `Obras`, para cadastrar e revisar obras sem publicar antes da hora. Quando pronta, copie/mova a linha para `Obras`.
- **`Instruções`**: guia de uso para a equipe.
- **`Blocos`**: opções das listas de `Bloco` (coluna A) e `Tipo` (coluna C). Para mudar uma lista, edite esta aba, não a regra de validação.

> **Dica no Google Sheets:** proteja a aba `Obras` (*Dados → Proteger páginas e intervalos*) para que apenas responsáveis aprovados publiquem, mantendo a aba `Rascunho` aberta para a equipe.

Mantenha a aba **`Obras`** (ou ajuste `OBRAS_SHEET_NAME`) com os cabeçalhos abaixo:

| Coluna | Descrição |
|---|---|
| `ID` | Identificador único da obra (ex.: `OB-001`) |
| `Bloco` | Opção da lista, com campus, código e nome (ex.: `Sousa Centro · C02 · CENTRAL DE AULAS`). Obrigatória: linha sem bloco válido não aparece no mapa |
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

> Planilhas no formato antigo, com as colunas `Campus`, `Setor` e `Nº no mapa` no lugar de `Bloco`, continuam funcionando.

### Lista de blocos automática (Google Sheets)

Faça uma vez só: na aba `Blocos`, apague a coluna A inteira e cole em `A1`:

```text
=IMPORTDATA("https://raw.githubusercontent.com/arthurgca/Prefeitura/main/dados/blocos.csv")
```

A partir daí, blocos e campi publicados no branch `main` entram na lista sozinhos (o Google costuma atualizar em até cerca de uma hora), sem importar a planilha de novo. Se o repositório deixar de ser público, cole o conteúdo de `dados/blocos.csv` na coluna A.

### Como adicionar fotos
- **Direto na planilha (recomendado):** use *Inserir → Imagem → Inserir imagem na célula* (ou *Sobre as células*) na linha da obra. Para várias fotos na mesma obra, crie colunas extras como `Foto 1`, `Foto 2`, `Foto 3` na mesma linha.
- **Via link:** também é possível colar URLs `https://` (incluindo links públicos do Google Drive) ou caminhos locais em `dados/fotos/` separados por `;` ou quebra de linha.
- **Privacidade e resiliência:** apenas as colunas públicas da aba `Obras` são gravadas no snapshot servido em `/api/obras.json` e `/api/obras-media/`. O navegador nunca tem acesso ao `.xlsx` bruto, ao link da planilha no Google Drive nem às abas `Rascunho`, `Instruções` ou `Blocos`. Se a aba `Obras` perder cabeçalhos obrigatórios, for renomeada ou esvaziada acidentalmente, o servidor rejeita a atualização e mantém o último snapshot válido no ar.

---

## Rodar sem Docker (desenvolvimento)

Com Python 3.10+ instalado:

```bash
python server.py
```

O servidor lê automaticamente o `.env` da raiz (se existir) e sobe em `http://localhost:8080`.

Para gerar novamente a lista de blocos (`dados/blocos.csv`), a planilha-modelo e as fotos de exemplo:

```bash
python ferramentas/gerar_planilha_exemplo.py
```

---

## Como adicionar um campus

Resumo dos passos. O roteiro completo, com os scripts e a lista de testes, está em [docs/adicionar-campus.md](docs/adicionar-campus.md).

1. **Mapa:** salve o GeoJSON do OpenStreetMap da área em `mapas/osm/ufcg_<campus>.geojson`.
2. **Nomes:** crie `mapas/oficiais/nomes_<campus>.json`, ligando o `id` de cada prédio do OSM ao setor, número e nome do [mapa oficial](https://prefeitura.ufcg.edu.br/index.php/mapas).
3. **Ajustes:** crie `mapas/oficiais/ajustes_<campus>.json` com prédios a remover, alturas e o que falta no OSM (prédios, terrenos, caminhos).
4. **Cadastro:** acrescente a entrada em `CAMPUSES`, no início do `app.js`. O campo `planilha` é o nome do campus na lista de blocos. Se o campus tiver um setor novo, inclua-o em `SECTOR_LABEL`. Se uma via importante passar a mais de 45 m do limite, aumente a faixa com `faixaVias`.
5. **Lista de blocos:** inclua o campus em `BLOCOS`, em `ferramentas/gerar_planilha_exemplo.py`, rode o script e publique o `dados/blocos.csv`. A planilha em uso não precisa ser trocada.

> No CCBS, o OSM desenha os blocos D07, D09, D10, D11, D12 e D14 como um prédio só. A divisão em `ajustes_ccbs.json` segue o mapa oficial e é aproximada.
>
> Em Sousa - Centro, o OSM desenha quase todo o campus como um prédio só. A divisão em `ajustes_sousa_centro.json` segue o mapa oficial (que tem o sul para cima) e a imagem de satélite, e também é aproximada.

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
│   ├── blocos.csv         # Lista de blocos lida pela planilha do Google Sheets
│   ├── obras.xlsx         # Planilha-modelo (fallback local)
│   └── fotos/             # Fotos locais de exemplo
├── mapas/
│   ├── oficiais/          # PDFs oficiais da PU-UFCG, nomes e ajustes dos blocos por campus
│   ├── osm/               # GeoJSON de cada campus (OpenStreetMap)
│   └── texturas/          # Texturas PBR (ambientCG) e fachadas
└── ferramentas/           # Scripts auxiliares de preparação de mapas/fachadas
```

---

## Créditos e dados

- **Mapas oficiais e nomenclatura dos blocos:** Prefeitura Universitária da UFCG.
- **Geometria base do campus:** OpenStreetMap (ODbL).
- **Texturas PBR de vias e terreno:** ambientCG (CC0).
- **Fotos de fachada de referência:** Wikimedia Commons (CC BY-SA — créditos exibidos no cartão do bloco quando aplicável).
