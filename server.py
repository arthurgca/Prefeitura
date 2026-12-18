"""Servidor HTTP para Obras - Prefeitura Universitária - UFCG com proxy para Google Sheets.

Lê o link da planilha a partir da variável de ambiente GOOGLE_SHEETS_URL (via .env),
evita problemas de CORS no navegador, extrai imagens embutidas diretamente nas células
ou sobre as células do .xlsx (Google Sheets / Excel) e faz fallback para dados/obras.xlsx
quando a variável não está configurada.
"""

from __future__ import annotations

import hashlib
import io
import json
import mimetypes
import os
import posixpath
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
LOCAL_OBRAS_FILE = BASE_DIR / "dados" / "obras.xlsx"

# Caminhos bloqueados no servidor estático (arquivos internos/sensíveis)
BLOCKED_PREFIXES = (
    "/.git",
    "/.env",
    "/.dockerignore",
    "/.gitignore",
    "/dockerfile",
    "/docker-compose",
    "/server.py",
    "/ferramentas",
    "/__pycache__",
)

NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
CELL_REF_RE = re.compile(r"^([A-Za-z]+)(\d+)$")
IMAGE_FORMULA_RE = re.compile(r'IMAGE\(\s*"([^"]+)"', re.IGNORECASE)
DISPIMG_FORMULA_RE = re.compile(r'DISPIMG\(\s*"([^"]+)"', re.IGNORECASE)


def load_dotenv(path: Path) -> None:
    """Carrega um arquivo .env simples sem sobrescrever variáveis já definidas."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


load_dotenv(BASE_DIR / ".env")

PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")
GOOGLE_SHEETS_URL = os.environ.get("GOOGLE_SHEETS_URL", "").strip()
OBRAS_SHEET_NAME = os.environ.get("OBRAS_SHEET_NAME", "Obras").strip() or "Obras"
SHEETS_CACHE_SECONDS = max(0, int(os.environ.get("SHEETS_CACHE_SECONDS", "60")))
SHEETS_TIMEOUT_SECONDS = max(5, int(os.environ.get("SHEETS_TIMEOUT_SECONDS", "20")))


def normalize_google_sheets_url(raw_url: str) -> str:
    """Converte links comuns do Google Sheets para URL de download em .xlsx (ou mantém .csv)."""
    url = raw_url.strip()
    if not url:
        return ""

    parsed = urllib.parse.urlparse(url)
    host = parsed.netloc.lower()
    if "docs.google.com" not in host or "/spreadsheets/" not in parsed.path:
        return url

    qs = urllib.parse.parse_qs(parsed.query)

    # Link publicado na web: /spreadsheets/d/e/<PUB_ID>/pubhtml ou /pub
    pub_match = re.match(r"^(/spreadsheets/d/e/[^/]+)/(pubhtml|pub)/?$", parsed.path)
    if pub_match:
        base_path = pub_match.group(1)
        output = qs.get("output", ["xlsx"])[0].lower()
        if output not in ("xlsx", "csv", "ods"):
            output = "xlsx"
        new_qs = {"output": output}
        if output == "csv" and "gid" in qs:
            new_qs["gid"] = qs["gid"][0]
            new_qs["single"] = "true"
        return f"https://docs.google.com{base_path}/pub?{urllib.parse.urlencode(new_qs)}"

    # Link padrão da planilha: /spreadsheets/d/<ID>/edit, /view, /export, etc.
    id_match = re.match(r"^/spreadsheets/d/([^/]+)", parsed.path)
    if id_match:
        sheet_id = id_match.group(1)
        if parsed.path.rstrip("/").endswith("/export") and "format" in qs:
            return url
        fmt = qs.get("format", ["xlsx"])[0].lower()
        if fmt not in ("xlsx", "csv", "ods"):
            fmt = "xlsx"
        new_qs = {"format": fmt}
        if fmt == "csv" and "gid" in qs:
            new_qs["gid"] = qs["gid"][0]
        return f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?{urllib.parse.urlencode(new_qs)}"

    return url


def _local_tag(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def _col_to_num(col_letters: str) -> int:
    num = 0
    for ch in col_letters.upper():
        num = num * 26 + (ord(ch) - ord("A") + 1)
    return num


def _resolve_zip_path(base_file: str, target: str) -> str:
    if target.startswith("/"):
        return target.lstrip("/")
    base_dir = posixpath.dirname(base_file)
    return posixpath.normpath(posixpath.join(base_dir, target)).lstrip("/")


def _parse_rels(zf: zipfile.ZipFile, rels_path: str) -> dict[str, tuple[str, str]]:
    """Retorna {rId: (type, target_normalizado)} para um arquivo .rels dentro do .xlsx."""
    if rels_path not in zf.namelist():
        return {}
    # O base_file de um .rels é o arquivo pai fora da pasta _rels/
    rels_dir = posixpath.dirname(rels_path)
    parent_dir = posixpath.dirname(rels_dir) if posixpath.basename(rels_dir) == "_rels" else rels_dir
    dummy_base = posixpath.join(parent_dir, "x") if parent_dir else "x"

    root = ET.fromstring(zf.read(rels_path))
    rels: dict[str, tuple[str, str]] = {}
    for el in root:
        if _local_tag(el.tag) != "Relationship":
            continue
        rid = el.attrib.get("Id", "")
        rtype = el.attrib.get("Type", "")
        target = el.attrib.get("Target", "")
        if not rid or not target:
            continue
        if el.attrib.get("TargetMode", "").lower() == "external":
            rels[rid] = (rtype, target)
        else:
            rels[rid] = (rtype, _resolve_zip_path(dummy_base, target))
    return rels


def _guess_image_type(path: str, raw: bytes) -> tuple[str, str]:
    """Retorna (extensão_com_ponto, content_type) para bytes de imagem."""
    ext = posixpath.splitext(path)[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg"):
        if raw.startswith(b"\x89PNG\r\n\x1a\n"):
            ext = ".png"
        elif raw.startswith(b"\xff\xd8\xff"):
            ext = ".jpg"
        elif raw.startswith((b"GIF87a", b"GIF89a")):
            ext = ".gif"
        elif raw.startswith(b"RIFF") and raw[8:12] == b"WEBP":
            ext = ".webp"
        else:
            ext = ".png"
    ctype = mimetypes.types_map.get(ext, "image/png")
    if ext == ".webp":
        ctype = "image/webp"
    return ext, ctype


def extract_xlsx_images(
    xlsx_bytes: bytes, sheet_name: str
) -> tuple[dict[str, list[str]], dict[str, tuple[bytes, str]]]:
    """Extrai imagens embutidas da aba alvo de um .xlsx.

    Suporta:
      1) Imagens inseridas NA CÉLULA (Google Sheets / Excel 365 via xl/richData + xl/metadata.xml)
      2) Imagens inseridas SOBRE AS CÉLULAS (drawings via xl/drawings/drawing*.xml)
      3) Imagens via xl/cellimages.xml (DISPIMG)
      4) Fórmulas =IMAGE("https://...")

    Retorna:
      - by_row: {"<linha_1_based>": ["./api/obras-media/<hash>.ext", ...]}
      - media_files: {"<hash>.ext": (bytes, content_type)}
    """
    by_row_raw: dict[int, list[tuple[int, str]]] = {}
    media_files: dict[str, tuple[bytes, str]] = {}

    if not zipfile.is_zipfile(io.BytesIO(xlsx_bytes)):
        return {}, {}

    try:
        with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
            names = set(zf.namelist())
            if "xl/workbook.xml" not in names:
                return {}, {}

            def register_media(zip_media_path: str) -> str | None:
                if zip_media_path not in names:
                    return None
                raw = zf.read(zip_media_path)
                if not raw:
                    return None
                ext, ctype = _guess_image_type(zip_media_path, raw)
                fname = hashlib.sha256(raw).hexdigest()[:16] + ext
                media_files[fname] = (raw, ctype)
                return f"./api/obras-media/{fname}"

            # 1. Localiza o XML da aba alvo
            wb_rels = _parse_rels(zf, "xl/_rels/workbook.xml.rels")
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            sheets: list[tuple[str, str]] = []
            for el in wb_root.iter():
                if _local_tag(el.tag) == "sheet":
                    sname = el.attrib.get("name", "")
                    rid = el.attrib.get(f"{{{NS_REL}}}id", "")
                    if rid in wb_rels:
                        sheets.append((sname, wb_rels[rid][1]))
            if not sheets:
                return {}, {}

            target_sheet_path = sheets[0][1]
            for sname, spath in sheets:
                if sname == sheet_name:
                    target_sheet_path = spath
                    break
            else:
                for sname, spath in sheets:
                    if sname.strip().lower() == sheet_name.strip().lower():
                        target_sheet_path = spath
                        break

            if target_sheet_path not in names:
                return {}, {}

            # 2. Mapeamento Rich Data (Google Sheets / Excel "Inserir imagem na célula")
            # vm (1-based) -> rv_index (0-based) -> rel_index (0-based) -> xl/media/...
            vm_to_media: dict[int, str] = {}
            if "xl/metadata.xml" in names and "xl/richData/rdrichvalue.xml" in names:
                try:
                    # Descobre em qual posição de <rv> fica LocalImageIdentifier por estrutura <s>
                    struct_rel_pos: dict[int, int] = {}
                    if "xl/richData/rdrichvaluestructure.xml" in names:
                        st_root = ET.fromstring(zf.read("xl/richData/rdrichvaluestructure.xml"))
                        s_idx = 0
                        for el in st_root:
                            if _local_tag(el.tag) != "s":
                                continue
                            k_idx = 0
                            for child in el:
                                if _local_tag(child.tag) != "k":
                                    continue
                                kname = child.attrib.get("n", "")
                                if "LocalImageIdentifier" in kname or kname.startswith("_rvRel:"):
                                    struct_rel_pos[s_idx] = k_idx
                                    break
                                k_idx += 1
                            s_idx += 1

                    # Relação rel_index (0-based) -> caminho xl/media/...
                    rel_idx_to_media: list[str] = []
                    if "xl/richData/richValueRel.xml" in names:
                        rv_rels = _parse_rels(zf, "xl/richData/_rels/richValueRel.xml.rels")
                        rv_rel_root = ET.fromstring(zf.read("xl/richData/richValueRel.xml"))
                        for el in rv_rel_root:
                            if _local_tag(el.tag) != "rel":
                                continue
                            rid = el.attrib.get(f"{{{NS_REL}}}id", "")
                            rel_idx_to_media.append(rv_rels[rid][1] if rid in rv_rels else "")

                    # Lista de <rv> -> caminho xl/media/...
                    rv_to_media: list[str] = []
                    rv_root = ET.fromstring(zf.read("xl/richData/rdrichvalue.xml"))
                    for el in rv_root:
                        if _local_tag(el.tag) != "rv":
                            continue
                        s_attr = int(el.attrib.get("s", "0"))
                        vals = [c.text for c in el if _local_tag(c.tag) == "v"]
                        pos = struct_rel_pos.get(s_attr, 0)
                        media_path = ""
                        if 0 <= pos < len(vals) and vals[pos] is not None:
                            try:
                                r_idx = int(vals[pos])
                                if 0 <= r_idx < len(rel_idx_to_media):
                                    media_path = rel_idx_to_media[r_idx]
                            except ValueError:
                                pass
                        rv_to_media.append(media_path)

                    # xl/metadata.xml: qual tipo (1-based) é XLRICHVALUE e quais <bk> em <valueMetadata>
                    meta_root = ET.fromstring(zf.read("xl/metadata.xml"))
                    rich_type_idx: int | None = None
                    for mt_parent in meta_root:
                        if _local_tag(mt_parent.tag) == "metadataTypes":
                            t_i = 0
                            for mt in mt_parent:
                                if _local_tag(mt.tag) == "metadataType":
                                    t_i += 1
                                    if mt.attrib.get("name") == "XLRICHVALUE":
                                        rich_type_idx = t_i
                    for vm_parent in meta_root:
                        if _local_tag(vm_parent.tag) != "valueMetadata":
                            continue
                        bk_i = 0
                        for bk in vm_parent:
                            if _local_tag(bk.tag) != "bk":
                                continue
                            bk_i += 1
                            chosen_v = None
                            for rc in bk:
                                if _local_tag(rc.tag) != "rc":
                                    continue
                                t_val = int(rc.attrib.get("t", "0"))
                                v_val = int(rc.attrib.get("v", "-1"))
                                if rich_type_idx is None or t_val == rich_type_idx:
                                    chosen_v = v_val
                                    break
                                if chosen_v is None:
                                    chosen_v = v_val
                            if chosen_v is not None and 0 <= chosen_v < len(rv_to_media) and rv_to_media[chosen_v]:
                                vm_to_media[bk_i] = rv_to_media[chosen_v]
                except Exception:
                    pass

            # 3. Mapeamento opcional xl/cellimages.xml (DISPIMG)
            dispimg_to_media: dict[str, str] = {}
            if "xl/cellimages.xml" in names:
                try:
                    ci_rels = _parse_rels(zf, "xl/_rels/cellimages.xml.rels")
                    ci_root = ET.fromstring(zf.read("xl/cellimages.xml"))
                    for cell_img in ci_root:
                        img_id = ""
                        rid = ""
                        for sub in cell_img.iter():
                            lt = _local_tag(sub.tag)
                            if lt == "cNvPr" and sub.attrib.get("name"):
                                img_id = sub.attrib["name"]
                            elif lt == "blip":
                                rid = sub.attrib.get(f"{{{NS_REL}}}embed", "")
                        if img_id and rid in ci_rels:
                            dispimg_to_media[img_id] = ci_rels[rid][1]
                except Exception:
                    pass

            # 4. Percorre células da aba (Rich Data vm, DISPIMG e =IMAGE("url"))
            sheet_root = ET.fromstring(zf.read(target_sheet_path))
            for cell in sheet_root.iter():
                if _local_tag(cell.tag) != "c":
                    continue
                ref = cell.attrib.get("r", "")
                m = CELL_REF_RE.match(ref)
                if not m:
                    continue
                col_num = _col_to_num(m.group(1))
                row_num = int(m.group(2))

                vm_attr = cell.attrib.get("vm")
                if vm_attr:
                    try:
                        vm_idx = int(vm_attr)
                    except ValueError:
                        vm_idx = -1
                    if vm_idx in vm_to_media:
                        url = register_media(vm_to_media[vm_idx])
                        if url:
                            by_row_raw.setdefault(row_num, []).append((col_num, url))

                for child in cell:
                    if _local_tag(child.tag) == "f" and child.text:
                        fm_img = IMAGE_FORMULA_RE.search(child.text)
                        if fm_img:
                            by_row_raw.setdefault(row_num, []).append((col_num, fm_img.group(1).strip()))
                        fm_disp = DISPIMG_FORMULA_RE.search(child.text)
                        if fm_disp and fm_disp.group(1) in dispimg_to_media:
                            url = register_media(dispimg_to_media[fm_disp.group(1)])
                            if url:
                                by_row_raw.setdefault(row_num, []).append((col_num, url))

            # 5. Imagens ancoradas SOBRE AS CÉLULAS (xl/drawings/drawing*.xml)
            sheet_dir = posixpath.dirname(target_sheet_path)
            sheet_file = posixpath.basename(target_sheet_path)
            sheet_rels_path = posixpath.join(sheet_dir, "_rels", f"{sheet_file}.rels")
            sheet_rels = _parse_rels(zf, sheet_rels_path)
            for _rid, (rtype, target) in sheet_rels.items():
                if not (rtype.endswith("/drawing") or "/drawings/" in target):
                    continue
                if target not in names:
                    continue
                dr_dir = posixpath.dirname(target)
                dr_file = posixpath.basename(target)
                dr_rels = _parse_rels(zf, posixpath.join(dr_dir, "_rels", f"{dr_file}.rels"))
                dr_root = ET.fromstring(zf.read(target))
                for anchor in dr_root:
                    if _local_tag(anchor.tag) not in ("twoCellAnchor", "oneCellAnchor"):
                        continue
                    from_col = None
                    from_row = None
                    embed_rid = None
                    for sub in anchor.iter():
                        lt = _local_tag(sub.tag)
                        if lt == "from":
                            for fc in sub:
                                flt = _local_tag(fc.tag)
                                if flt == "col" and fc.text is not None:
                                    from_col = int(fc.text) + 1
                                elif flt == "row" and fc.text is not None:
                                    from_row = int(fc.text) + 1
                        elif lt == "blip":
                            embed_rid = sub.attrib.get(f"{{{NS_REL}}}embed")
                    if from_row is not None and embed_rid and embed_rid in dr_rels:
                        url = register_media(dr_rels[embed_rid][1])
                        if url:
                            by_row_raw.setdefault(from_row, []).append((from_col or 0, url))
    except Exception as exc:
        print(f"[Obras PU-UFCG] Aviso ao extrair imagens da planilha: {exc}", flush=True)
        return {}, {}

    # Ordena por coluna e remove duplicatas preservando a ordem
    by_row: dict[str, list[str]] = {}
    for row_num, items in by_row_raw.items():
        items.sort(key=lambda pair: pair[0])
        seen: set[str] = set()
        urls: list[str] = []
        for _col, url in items:
            if url not in seen:
                seen.add(url)
                urls.append(url)
        if urls:
            by_row[str(row_num)] = urls

    return by_row, media_files


RESOLVED_SHEETS_URL = normalize_google_sheets_url(GOOGLE_SHEETS_URL)

_cache_lock = threading.Lock()
_cache: dict[str, object] = {
    "data": None,
    "content_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "expires_at": 0.0,
    "local_mtime": -1.0,
    "images_by_row": {},
    "media_files": {},
}


def _update_extracted_images(data: bytes) -> tuple[dict[str, list[str]], dict[str, tuple[bytes, str]]]:
    by_row, media_files = extract_xlsx_images(data, OBRAS_SHEET_NAME)
    if media_files:
        print(f"[Obras PU-UFCG] Extraídas {len(media_files)} imagem(ns) embutida(s) da planilha.", flush=True)
    return by_row, media_files


def get_obras_payload(force_refresh: bool = False) -> tuple[bytes, str, dict[str, list[str]]]:
    """Obtém os bytes da planilha (Google Sheets ou local) e o índice de imagens embutidas."""
    if RESOLVED_SHEETS_URL:
        now = time.monotonic()
        with _cache_lock:
            if (
                not force_refresh
                and _cache["data"] is not None
                and now < float(_cache["expires_at"])
            ):
                return (
                    _cache["data"],
                    str(_cache["content_type"]),
                    dict(_cache["images_by_row"]),
                )

        req = urllib.request.Request(
            RESOLVED_SHEETS_URL,
            headers={
                "User-Agent": "UFCG-Mapa3D/1.0",
                "Accept": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv, */*",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=SHEETS_TIMEOUT_SECONDS) as resp:
                data = resp.read()
                ctype = resp.headers.get(
                    "Content-Type",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
        except urllib.error.HTTPError as exc:
            if exc.code in (401, 403):
                raise RuntimeError(
                    f"Acesso negado pelo Google Sheets (HTTP {exc.code}). "
                    "Compartilhe a planilha como 'Qualquer pessoa com o link pode ver' ou publique na web."
                ) from exc
            raise RuntimeError(f"Erro HTTP {exc.code} ao baixar a planilha do Google Sheets.") from exc
        except Exception as exc:
            with _cache_lock:
                if _cache["data"] is not None:
                    return (
                        _cache["data"],
                        str(_cache["content_type"]),
                        dict(_cache["images_by_row"]),
                    )
            raise RuntimeError(f"Falha ao conectar ao Google Sheets: {exc}") from exc

        # O Google redireciona para página HTML de login se a planilha for privada
        lower_ct = ctype.lower()
        head_bytes = data[:256].lstrip().lower()
        if "text/html" in lower_ct or head_bytes.startswith((b"<!doctype html", b"<html")):
            raise RuntimeError(
                "O Google Sheets retornou uma página HTML em vez da planilha. "
                "Verifique se o link está correto e compartilhado como público ('Qualquer pessoa com o link')."
            )

        by_row, media_files = _update_extracted_images(data)
        with _cache_lock:
            _cache["data"] = data
            _cache["content_type"] = ctype
            _cache["expires_at"] = time.monotonic() + SHEETS_CACHE_SECONDS
            _cache["images_by_row"] = by_row
            _cache["media_files"] = media_files
        return data, ctype, by_row

    # Fallback local: dados/obras.xlsx
    if not LOCAL_OBRAS_FILE.is_file():
        raise FileNotFoundError("GOOGLE_SHEETS_URL não definido e dados/obras.xlsx não encontrado.")

    mtime = LOCAL_OBRAS_FILE.stat().st_mtime
    with _cache_lock:
        if not force_refresh and _cache["data"] is not None and float(_cache["local_mtime"]) == mtime:
            return (
                _cache["data"],
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                dict(_cache["images_by_row"]),
            )

    data = LOCAL_OBRAS_FILE.read_bytes()
    by_row, media_files = _update_extracted_images(data)
    ctype = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    with _cache_lock:
        _cache["data"] = data
        _cache["content_type"] = ctype
        _cache["local_mtime"] = mtime
        _cache["images_by_row"] = by_row
        _cache["media_files"] = media_files
    return data, ctype, by_row


class MapServerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_blocked_path(self, path: str) -> bool:
        norm = urllib.parse.unquote(path).lower()
        if ".." in norm:
            return True
        return any(norm == p or norm.startswith(p + "/") or norm.startswith(p + ".") for p in BLOCKED_PREFIXES)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path

        if path == "/healthz":
            self._send_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "source": "google_sheets" if RESOLVED_SHEETS_URL else "local_file",
                },
            )
            return

        if path == "/api/config.json":
            self._send_json(
                HTTPStatus.OK,
                {
                    "obrasUrl": "./api/obras",
                    "obrasImagesUrl": "./api/obras-images.json",
                    "sheetName": OBRAS_SHEET_NAME,
                    "source": "Google Sheets (.env)" if RESOLVED_SHEETS_URL else "dados/obras.xlsx",
                    "usingGoogleSheets": bool(RESOLVED_SHEETS_URL),
                },
            )
            return

        if path in ("/api/obras", "/api/obras.xlsx"):
            qs = urllib.parse.parse_qs(parsed.query)
            force_refresh = qs.get("refresh", ["0"])[0] in ("1", "true", "yes")
            try:
                data, ctype, _ = get_obras_payload(force_refresh=force_refresh)
            except FileNotFoundError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            except RuntimeError as exc:
                self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
                return

            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if path == "/api/obras-images.json":
            try:
                _, _, by_row = get_obras_payload(force_refresh=False)
            except FileNotFoundError:
                by_row = {}
            except RuntimeError as exc:
                self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
                return

            self._send_json(
                HTTPStatus.OK,
                {
                    "sheet": OBRAS_SHEET_NAME,
                    "byRow": by_row,
                },
            )
            return

        if path.startswith("/api/obras-media/"):
            fname = path[len("/api/obras-media/"):]
            if not re.fullmatch(r"[0-9a-f]{16}\.[a-z0-9]+", fname):
                self.send_error(HTTPStatus.NOT_FOUND, "Not found")
                return
            with _cache_lock:
                media_entry = _cache["media_files"].get(fname)
            if media_entry is None:
                # Garante que a planilha foi carregada ao menos uma vez após restart
                try:
                    get_obras_payload(force_refresh=False)
                except Exception:
                    pass
                with _cache_lock:
                    media_entry = _cache["media_files"].get(fname)
            if media_entry is None:
                self.send_error(HTTPStatus.NOT_FOUND, "Image not found")
                return
            img_bytes, ctype = media_entry
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "public, max-age=3600")
            self.send_header("Content-Length", str(len(img_bytes)))
            self.end_headers()
            self.wfile.write(img_bytes)
            return

        if self._is_blocked_path(path):
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")
            return

        super().do_GET()

    def list_directory(self, path):  # Desativa listagem de diretórios
        self.send_error(HTTPStatus.FORBIDDEN, "Directory listing disabled")
        return None


def main() -> None:
    source_desc = RESOLVED_SHEETS_URL if RESOLVED_SHEETS_URL else f"arquivo local ({LOCAL_OBRAS_FILE.name})"
    print(f"[Obras PU-UFCG] Servidor iniciando em http://{HOST}:{PORT}", flush=True)
    print(f"[Obras PU-UFCG] Fonte das obras: {source_desc} (aba: {OBRAS_SHEET_NAME})", flush=True)
    server = ThreadingHTTPServer((HOST, PORT), MapServerHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
