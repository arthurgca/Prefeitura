"""Servidor HTTP para Obras - Prefeitura Universitária - UFCG com proxy para Google Sheets.

Lê o link da planilha a partir da variável de ambiente GOOGLE_SHEETS_URL (via .env),
evita problemas de CORS no navegador, extrai apenas os campos públicos da aba de obras
e imagens raster embutidas (.xlsx / Google Sheets), e faz fallback para dados/obras.xlsx
quando a variável não está configurada.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import mimetypes
import os
import posixpath
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from email.utils import formatdate
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
LOCAL_OBRAS_FILE = BASE_DIR / "dados" / "obras.xlsx"

# Allowlist estrita de caminhos estáticos públicos (substitui blacklist frágil)
ALLOWED_EXACT_PATHS = frozenset({
    "/",
    "/index.html",
    "/style.css",
    "/app.js",
})
ALLOWED_PREFIXES = (
    "/mapas/",
    "/dados/fotos/",
    "/vendor/",
)

# Extensões elegíveis para compressão gzip transparente
COMPRESSIBLE_EXTS = frozenset({
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".geojson",
    ".svg",
    ".txt",
})
GZIP_MIN_BYTES = 1024
MAX_STATIC_GZIP_BYTES = 4 * 1024 * 1024  # 4 MB por arquivo estático comprimido em cache

# Limites defensivos contra arquivos excessivos / zip bombs
MAX_XLSX_BYTES = 25 * 1024 * 1024          # 25 MB para a planilha inteira
MAX_XML_ENTRY_BYTES = 10 * 1024 * 1024     # 10 MB por XML interno no .xlsx
MAX_IMAGE_BYTES = 10 * 1024 * 1024         # 10 MB por imagem embutida
MAX_TOTAL_MEDIA_BYTES = 50 * 1024 * 1024   # 50 MB total de mídias em memória
MAX_ZIP_ENTRIES = 600

# Apenas colunas públicas permitidas são enviadas ao navegador (evita vazar colunas/abas internas)
PUBLIC_COLUMNS = (
    "ID",
    "Setor",
    "Nº no mapa",
    "Serviço",
    "Tipo",
    "Status",
    "% concluído",
    "Início",
    "Previsão de término",
    "Conclusão",
    "Responsável (fiscal)",
    "Empresa",
    "Contrato/Processo",
    "Valor (R$)",
    "Descrição",
    "Fotos",
    "Última atualização",
    "Observações",
)
PUBLIC_COLUMNS_LOOKUP = {col.strip().lower(): col for col in PUBLIC_COLUMNS}
EXTRA_PHOTO_COL_RE = re.compile(r"^fotos?(?:\s*\d+)?$", re.IGNORECASE)

NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
CELL_REF_RE = re.compile(r"^([A-Za-z]+)(\d+)$")
IMAGE_FORMULA_RE = re.compile(r'IMAGE\(\s*"([^"]+)"', re.IGNORECASE)
DISPIMG_FORMULA_RE = re.compile(r'DISPIMG\(\s*"([^"]+)"', re.IGNORECASE)

DEFAULT_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' https: data: blob:; "
    "connect-src 'self'; "
    "font-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'self'"
)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off")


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
ALLOW_SAMPLE_FALLBACK = _env_bool("ALLOW_SAMPLE_FALLBACK", True)
SOCKET_TIMEOUT_SECONDS = max(5, int(os.environ.get("SOCKET_TIMEOUT_SECONDS", "15")))


def normalize_google_sheets_url(raw_url: str) -> str:
    """Converte links comuns do Google Sheets para URL HTTPS de download em .xlsx (ou mantém .csv)."""
    url = raw_url.strip()
    if not url:
        return ""

    parsed = urllib.parse.urlparse(url)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise ValueError("GOOGLE_SHEETS_URL deve usar exclusivamente o protocolo https:// com um host válido.")
    host = parsed.netloc.lower()
    if "docs.google.com" not in host or "/spreadsheets/" not in parsed.path:
        return url

    qs = urllib.parse.parse_qs(parsed.query)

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


def sanitize_external_photo_url(raw: str) -> str | None:
    """Aceita apenas URLs https:// válidas ou caminhos relativos seguros em dados/fotos/."""
    s = raw.strip()
    if not s or re.fullmatch(r"#[A-Z0-9/!?]+", s, re.IGNORECASE):
        return None
    if s.startswith(("https://", "HTTPS://")):
        parsed = urllib.parse.urlparse(s)
        if parsed.scheme.lower() == "https" and parsed.netloc:
            return s
        return None
    # Caminho relativo local permitido (ex: dados/fotos/EX-001-1.jpg)
    clean_rel = s.replace("\\", "/").lstrip("./")
    if ".." in clean_rel.split("/") or "\x00" in clean_rel:
        return None
    if clean_rel.startswith("dados/fotos/"):
        return clean_rel
    return None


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


def _read_zip_limited(zf: zipfile.ZipFile, name: str, max_bytes: int) -> bytes:
    """Lê uma entrada do ZIP impondo limite de tamanho descompactado."""
    info = zf.getinfo(name)
    if info.file_size > max_bytes:
        raise ValueError(f"Entrada ZIP '{name}' excede o limite de {max_bytes} bytes.")
    with zf.open(info, "r") as fh:
        data = fh.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError(f"Entrada ZIP '{name}' excedeu o limite real de {max_bytes} bytes.")
    return data


def _parse_rels(zf: zipfile.ZipFile, rels_path: str) -> dict[str, tuple[str, str]]:
    if rels_path not in zf.namelist():
        return {}
    rels_dir = posixpath.dirname(rels_path)
    parent_dir = posixpath.dirname(rels_dir) if posixpath.basename(rels_dir) == "_rels" else rels_dir
    dummy_base = posixpath.join(parent_dir, "x") if parent_dir else "x"

    root = ET.fromstring(_read_zip_limited(zf, rels_path, MAX_XML_ENTRY_BYTES))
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


def _detect_raster_image(raw: bytes) -> tuple[str, str] | None:
    """Valida magic bytes e aceita SOMENTE imagens raster seguras (bloqueia SVG/HTML/scripts)."""
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if raw.startswith((b"GIF87a", b"GIF89a")):
        return ".gif", "image/gif"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


def _parse_shared_strings(zf: zipfile.ZipFile, names: set[str]) -> list[str]:
    if "xl/sharedStrings.xml" not in names:
        return []
    root = ET.fromstring(_read_zip_limited(zf, "xl/sharedStrings.xml", MAX_XML_ENTRY_BYTES))
    strings: list[str] = []
    for si in root:
        if _local_tag(si.tag) != "si":
            continue
        parts: list[str] = []
        for sub in si.iter():
            if _local_tag(sub.tag) == "t" and sub.text is not None:
                parts.append(sub.text)
        strings.append("".join(parts))
    return strings


def _extract_cell_value(cell: ET.Element, shared_strings: list[str]) -> object:
    ctype = cell.attrib.get("t", "")
    if ctype == "inlineStr":
        parts = [sub.text for sub in cell.iter() if _local_tag(sub.tag) == "t" and sub.text is not None]
        return "".join(parts)
    v_el = next((c for c in cell if _local_tag(c.tag) == "v"), None)
    if v_el is None or v_el.text is None:
        return None
    raw_v = v_el.text
    if ctype == "s":
        try:
            idx = int(raw_v)
            return shared_strings[idx] if 0 <= idx < len(shared_strings) else None
        except ValueError:
            return None
    if ctype == "e":
        # Erro do Excel/Sheets (como #VALUE! em célula com imagem Rich Data)
        return None
    if ctype == "b":
        return raw_v == "1"
    if ctype == "str":
        return raw_v
    # Valor numérico (inclui datas seriais do Excel, percentuais e valores monetários)
    try:
        num = float(raw_v)
        return int(num) if num.is_integer() else num
    except ValueError:
        return raw_v


def _filter_public_row(raw_row: dict[str, object], embedded_urls: list[str]) -> dict[str, object] | None:
    """Mantém SOMENTE as colunas públicas da allowlist e mescla fotos embutidas da linha."""
    out: dict[str, object] = {}
    extra_photos: list[str] = list(embedded_urls)

    for k, val in raw_row.items():
        if val is None or val == "":
            continue
        k_clean = k.strip()
        k_lower = k_clean.lower()
        if k_lower in PUBLIC_COLUMNS_LOOKUP:
            canon = PUBLIC_COLUMNS_LOOKUP[k_lower]
            if canon == "Fotos":
                for part in re.split(r"[;\r\n]+", str(val)):
                    clean = sanitize_external_photo_url(part)
                    if clean:
                        extra_photos.append(clean)
            else:
                out[canon] = val
        elif EXTRA_PHOTO_COL_RE.match(k_clean):
            for part in re.split(r"[;\r\n]+", str(val)):
                clean = sanitize_external_photo_url(part)
                if clean:
                    extra_photos.append(clean)

    # Ignora linha sem ID e sem Serviço
    if not str(out.get("ID") or "").strip() and not str(out.get("Serviço") or "").strip():
        return None

    # Deduplica fotos preservando ordem
    dedup_photos: list[str] = []
    seen: set[str] = set()
    for p in extra_photos:
        if p not in seen:
            seen.add(p)
            dedup_photos.append(p)
    out["Fotos"] = dedup_photos
    return out


def parse_csv_obras(raw_bytes: bytes) -> tuple[list[dict[str, object]], dict[str, tuple[bytes, str]]]:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows: list[dict[str, object]] = []
    for raw_row in reader:
        cleaned = _filter_public_row(raw_row, [])
        if cleaned:
            rows.append(cleaned)
    return rows, {}


def parse_xlsx_obras(
    xlsx_bytes: bytes, sheet_name: str
) -> tuple[list[dict[str, object]], dict[str, tuple[bytes, str]]]:
    """Lê a aba alvo do .xlsx, filtra apenas colunas públicas e extrai imagens raster embutidas."""
    if not zipfile.is_zipfile(io.BytesIO(xlsx_bytes)):
        return parse_csv_obras(xlsx_bytes)

    by_row_raw: dict[int, list[tuple[int, str]]] = {}
    media_files: dict[str, tuple[bytes, str]] = {}
    total_media_bytes = 0
    rows_cells: dict[int, dict[int, object]] = {}

    with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
        all_names = zf.namelist()
        if len(all_names) > MAX_ZIP_ENTRIES:
            raise RuntimeError("Planilha .xlsx excede o número máximo de entradas internas permitido.")
        names = set(all_names)
        if "xl/workbook.xml" not in names:
            return [], {}

        def register_media(zip_media_path: str) -> str | None:
            nonlocal total_media_bytes
            if zip_media_path not in names:
                return None
            raw = _read_zip_limited(zf, zip_media_path, MAX_IMAGE_BYTES)
            if not raw:
                return None
            detected = _detect_raster_image(raw)
            if detected is None:
                # Rejeita SVG ou formatos não-raster (previne Stored XSS)
                return None
            ext, ctype = detected
            fname = hashlib.sha256(raw).hexdigest()[:16] + ext
            if fname not in media_files:
                if total_media_bytes + len(raw) > MAX_TOTAL_MEDIA_BYTES:
                    return None
                total_media_bytes += len(raw)
                media_files[fname] = (raw, ctype)
            return f"./api/obras-media/{fname}"

        # 1. Localiza o XML da aba alvo
        wb_rels = _parse_rels(zf, "xl/_rels/workbook.xml.rels")
        wb_root = ET.fromstring(_read_zip_limited(zf, "xl/workbook.xml", MAX_XML_ENTRY_BYTES))
        sheets: list[tuple[str, str]] = []
        for el in wb_root.iter():
            if _local_tag(el.tag) == "sheet":
                sname = el.attrib.get("name", "")
                rid = el.attrib.get(f"{{{NS_REL}}}id", "")
                if rid in wb_rels:
                    sheets.append((sname, wb_rels[rid][1]))
        if not sheets:
            return [], {}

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
            return [], {}

        shared_strings = _parse_shared_strings(zf, names)

        # 2. Imagens NA CÉLULA (Rich Data: Google Sheets / Excel 365)
        vm_to_media: dict[int, str] = {}
        if "xl/metadata.xml" in names and "xl/richData/rdrichvalue.xml" in names:
            try:
                struct_rel_pos: dict[int, int] = {}
                if "xl/richData/rdrichvaluestructure.xml" in names:
                    st_root = ET.fromstring(
                        _read_zip_limited(zf, "xl/richData/rdrichvaluestructure.xml", MAX_XML_ENTRY_BYTES)
                    )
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

                rel_idx_to_media: list[str] = []
                if "xl/richData/richValueRel.xml" in names:
                    rv_rels = _parse_rels(zf, "xl/richData/_rels/richValueRel.xml.rels")
                    rv_rel_root = ET.fromstring(
                        _read_zip_limited(zf, "xl/richData/richValueRel.xml", MAX_XML_ENTRY_BYTES)
                    )
                    for el in rv_rel_root:
                        if _local_tag(el.tag) != "rel":
                            continue
                        rid = el.attrib.get(f"{{{NS_REL}}}id", "")
                        rel_idx_to_media.append(rv_rels[rid][1] if rid in rv_rels else "")

                rv_to_media: list[str] = []
                rv_root = ET.fromstring(
                    _read_zip_limited(zf, "xl/richData/rdrichvalue.xml", MAX_XML_ENTRY_BYTES)
                )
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

                meta_root = ET.fromstring(_read_zip_limited(zf, "xl/metadata.xml", MAX_XML_ENTRY_BYTES))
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
                ci_root = ET.fromstring(_read_zip_limited(zf, "xl/cellimages.xml", MAX_XML_ENTRY_BYTES))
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

        # 4. Lê todas as células e imagens da aba alvo
        sheet_root = ET.fromstring(_read_zip_limited(zf, target_sheet_path, MAX_XML_ENTRY_BYTES))
        for cell in sheet_root.iter():
            if _local_tag(cell.tag) != "c":
                continue
            ref = cell.attrib.get("r", "")
            m = CELL_REF_RE.match(ref)
            if not m:
                continue
            col_num = _col_to_num(m.group(1))
            row_num = int(m.group(2))

            val = _extract_cell_value(cell, shared_strings)
            if val is not None:
                rows_cells.setdefault(row_num, {})[col_num] = val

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
                        safe_url = sanitize_external_photo_url(fm_img.group(1))
                        if safe_url:
                            by_row_raw.setdefault(row_num, []).append((col_num, safe_url))
                    fm_disp = DISPIMG_FORMULA_RE.search(child.text)
                    if fm_disp and fm_disp.group(1) in dispimg_to_media:
                        url = register_media(dispimg_to_media[fm_disp.group(1)])
                        if url:
                            by_row_raw.setdefault(row_num, []).append((col_num, url))

        # 5. Imagens ancoradas SOBRE AS CÉLULAS (xl/drawings/drawing*.xml)
        sheet_dir = posixpath.dirname(target_sheet_path)
        sheet_file = posixpath.basename(target_sheet_path)
        sheet_rels = _parse_rels(zf, posixpath.join(sheet_dir, "_rels", f"{sheet_file}.rels"))
        for _rid, (rtype, target) in sheet_rels.items():
            if not (rtype.endswith("/drawing") or "/drawings/" in target):
                continue
            if target not in names:
                continue
            dr_dir = posixpath.dirname(target)
            dr_file = posixpath.basename(target)
            dr_rels = _parse_rels(zf, posixpath.join(dr_dir, "_rels", f"{dr_file}.rels"))
            dr_root = ET.fromstring(_read_zip_limited(zf, target, MAX_XML_ENTRY_BYTES))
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

    # Monta linhas filtradas apenas com colunas públicas
    if not rows_cells:
        return [], media_files

    header_row_num = min(rows_cells.keys())
    headers: dict[int, str] = {
        col: str(val).strip()
        for col, val in rows_cells[header_row_num].items()
        if val is not None and str(val).strip()
    }

    public_rows: list[dict[str, object]] = []
    for row_num in sorted(rows_cells.keys()):
        if row_num <= header_row_num:
            continue
        raw_row: dict[str, object] = {}
        for col_num, val in rows_cells[row_num].items():
            col_name = headers.get(col_num)
            if col_name:
                raw_row[col_name] = val

        emb_pairs = sorted(by_row_raw.get(row_num, []), key=lambda pair: pair[0])
        emb_urls = [u for _c, u in emb_pairs]
        cleaned = _filter_public_row(raw_row, emb_urls)
        if cleaned:
            public_rows.append(cleaned)

    if media_files:
        print(f"[Obras PU-UFCG] Extraídas {len(media_files)} imagem(ns) embutida(s) da planilha.", flush=True)

    return public_rows, media_files


RESOLVED_SHEETS_URL = normalize_google_sheets_url(GOOGLE_SHEETS_URL)

# Garante MIME types corretos mesmo em imagens Alpine mínimas (sem /etc/mime.types)
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/geo+json", ".geojson")
mimetypes.add_type("image/webp", ".webp")

_cache_lock = threading.Lock()
_fetch_lock = threading.Lock()
_cache: dict[str, object] = {
    "rows": None,
    "media_files": {},
    "expires_at": 0.0,
    "local_mtime": -1.0,
}

_gzip_cache_lock = threading.Lock()
_gzip_cache: dict[tuple[str, int, int], tuple[bytes, str]] = {}
MAX_GZIP_CACHE_ENTRIES = 64


def _public_source_label() -> str:
    if RESOLVED_SHEETS_URL:
        return "Planilha oficial — Prefeitura Universitária"
    return "Dados de demonstração"


def _stale_fallback_or_raise(log_msg: str, client_msg: str, exc: Exception | None = None) -> list[dict[str, object]]:
    """Registra o erro completo no servidor e devolve cache anterior quando disponível."""
    print(f"[Obras PU-UFCG] AVISO: {log_msg}", file=sys.stderr, flush=True)
    with _cache_lock:
        if _cache["rows"] is not None:
            # Cooldown curto para não sobrecarregar o Google Sheets durante instabilidades
            backoff = min(max(SHEETS_CACHE_SECONDS, 15), 30)
            _cache["expires_at"] = time.monotonic() + backoff
            return list(_cache["rows"])
    if exc is not None:
        raise RuntimeError(client_msg) from exc
    raise RuntimeError(client_msg)


def get_obras_data() -> list[dict[str, object]]:
    """Retorna somente as linhas públicas filtradas das obras, com cache e proteção anti-thundering-herd."""
    if RESOLVED_SHEETS_URL:
        now = time.monotonic()
        with _cache_lock:
            if _cache["rows"] is not None and now < float(_cache["expires_at"]):
                return list(_cache["rows"])

        with _fetch_lock:
            now = time.monotonic()
            with _cache_lock:
                if _cache["rows"] is not None and now < float(_cache["expires_at"]):
                    return list(_cache["rows"])

            req = urllib.request.Request(
                RESOLVED_SHEETS_URL,
                headers={
                    "User-Agent": "Obras-PU-UFCG/1.0",
                    "Accept": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv, */*",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=SHEETS_TIMEOUT_SECONDS) as resp:
                    data = resp.read(MAX_XLSX_BYTES + 1)
                    ctype = resp.headers.get(
                        "Content-Type",
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    )
            except urllib.error.HTTPError as exc:
                if exc.code in (401, 403):
                    return _stale_fallback_or_raise(
                        f"Acesso negado pelo Google Sheets (HTTP {exc.code}).",
                        "A planilha oficial não está acessível no momento (permissão negada).",
                        exc,
                    )
                return _stale_fallback_or_raise(
                    f"Erro HTTP {exc.code} ao baixar a planilha do Google Sheets.",
                    "Não foi possível atualizar a planilha de obras no momento. Tente novamente em instantes.",
                    exc,
                )
            except Exception as exc:
                return _stale_fallback_or_raise(
                    f"Falha ao conectar ao Google Sheets: {exc}",
                    "Não foi possível conectar à planilha de obras no momento. Tente novamente em instantes.",
                    exc,
                )

            if len(data) > MAX_XLSX_BYTES:
                return _stale_fallback_or_raise(
                    f"Planilha excede o limite máximo de {MAX_XLSX_BYTES // (1024 * 1024)} MB.",
                    "A planilha de obras excedeu o limite de tamanho suportado.",
                )

            lower_ct = ctype.lower()
            head_bytes = data[:256].lstrip().lower()
            if "text/html" in lower_ct or head_bytes.startswith((b"<!doctype html", b"<html")):
                return _stale_fallback_or_raise(
                    "Google Sheets retornou HTML em vez da planilha (.xlsx/.csv).",
                    "A planilha oficial está temporariamente indisponível ou sem permissão pública.",
                )

            try:
                rows, media_files = parse_xlsx_obras(data, OBRAS_SHEET_NAME)
            except Exception as exc:
                return _stale_fallback_or_raise(
                    f"Falha ao interpretar planilha remota: {exc}",
                    "Não foi possível ler os dados da planilha de obras no momento.",
                    exc,
                )

            with _cache_lock:
                _cache["rows"] = rows
                _cache["media_files"] = media_files
                _cache["expires_at"] = time.monotonic() + SHEETS_CACHE_SECONDS
            return list(rows)

    # Fallback local: dados/obras.xlsx (desativável em produção via ALLOW_SAMPLE_FALLBACK=false)
    if not ALLOW_SAMPLE_FALLBACK:
        print(
            "[Obras PU-UFCG] ERRO: GOOGLE_SHEETS_URL não definido e ALLOW_SAMPLE_FALLBACK=false.",
            file=sys.stderr,
            flush=True,
        )
        raise FileNotFoundError("Planilha oficial de obras não configurada no servidor.")

    if not LOCAL_OBRAS_FILE.is_file():
        print(
            f"[Obras PU-UFCG] ERRO: GOOGLE_SHEETS_URL não definido e {LOCAL_OBRAS_FILE} não encontrado.",
            file=sys.stderr,
            flush=True,
        )
        raise FileNotFoundError("Planilha de obras indisponível no servidor.")

    st = LOCAL_OBRAS_FILE.stat()
    if st.st_size > MAX_XLSX_BYTES:
        raise RuntimeError("O arquivo local de obras excede o limite de tamanho suportado.")

    with _cache_lock:
        if _cache["rows"] is not None and float(_cache["local_mtime"]) == st.st_mtime:
            return list(_cache["rows"])

    with _fetch_lock:
        with _cache_lock:
            if _cache["rows"] is not None and float(_cache["local_mtime"]) == st.st_mtime:
                return list(_cache["rows"])

        data = LOCAL_OBRAS_FILE.read_bytes()
        rows, media_files = parse_xlsx_obras(data, OBRAS_SHEET_NAME)
        with _cache_lock:
            _cache["rows"] = rows
            _cache["media_files"] = media_files
            _cache["local_mtime"] = st.st_mtime
        return list(rows)


def normalize_public_static_path(raw_path: str) -> str | None:
    """Valida caminho contra allowlist estrita; retorna caminho normalizado ou None se bloqueado."""
    if "\x00" in raw_path:
        return None
    unquoted = urllib.parse.unquote(raw_path)
    if "\x00" in unquoted:
        return None
    # Bloqueia tentativas explícitas de traversal ou barras invertidas
    cleaned = unquoted.replace("\\", "/")
    if ".." in cleaned.split("/"):
        return None

    norm = posixpath.normpath(cleaned)
    if not norm.startswith("/"):
        norm = "/" + norm
    if cleaned.endswith("/") and norm != "/":
        norm += "/"

    # Bloqueia qualquer segmento oculto (ex: /.env, /.git, /mapas/.secret)
    if any(seg.startswith(".") for seg in norm.split("/") if seg):
        return None

    if norm in ALLOWED_EXACT_PATHS:
        return norm
    if any(norm.startswith(prefix) for prefix in ALLOWED_PREFIXES):
        return norm
    return None


def _static_cache_control(safe_path: str) -> str:
    """Define política de cache HTTP adequada por tipo de asset estático."""
    if safe_path.startswith("/vendor/"):
        return "public, max-age=31536000, immutable"
    if safe_path.startswith(("/mapas/texturas/", "/dados/fotos/")):
        return "public, max-age=604800"
    # HTML, JS, CSS, GeoJSON e JSONs oficiais: mantém cache local com revalidação imediata (304)
    return "no-cache"


def _get_cached_gzip(file_path: Path, st: os.stat_result) -> tuple[bytes, str]:
    key = (str(file_path), st.st_mtime_ns, st.st_size)
    with _gzip_cache_lock:
        cached = _gzip_cache.get(key)
        if cached is not None:
            return cached

    raw = file_path.read_bytes()
    gz_bytes = gzip.compress(raw, compresslevel=6)
    etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}-gz"'
    with _gzip_cache_lock:
        if len(_gzip_cache) >= MAX_GZIP_CACHE_ENTRIES:
            _gzip_cache.pop(next(iter(_gzip_cache)))
        _gzip_cache[key] = (gz_bytes, etag)
    return gz_bytes, etag


class ProductionHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class MapServerHandler(SimpleHTTPRequestHandler):
    timeout = SOCKET_TIMEOUT_SECONDS
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".geojson": "application/geo+json; charset=utf-8",
        ".webp": "image/webp",
    }

    def __init__(self, *args, **kwargs):
        self._custom_csp: str | None = None
        self._static_cache_header: str | None = None
        self._suppress_log: bool = False
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def version_string(self) -> str:
        return "Obras-PU-UFCG"

    def log_message(self, format: str, *args) -> None:
        if self._suppress_log:
            return
        super().log_message(format, *args)

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        self._static_cache_header = None
        self._suppress_log = False
        super().send_error(code, message, explain)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy", self._custom_csp or DEFAULT_CSP)
        if self._static_cache_header:
            self.send_header("Cache-Control", self._static_cache_header)
        super().end_headers()

    def _accepts_gzip(self) -> bool:
        enc = self.headers.get("Accept-Encoding", "")
        return "gzip" in enc.lower()

    def _send_json(self, status: int, payload: dict, head_only: bool = False) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        use_gzip = len(body) >= GZIP_MIN_BYTES and self._accepts_gzip()
        if use_gzip:
            body = gzip.compress(body, compresslevel=6)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Accept-Encoding")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _try_serve_gzip_static(self, safe_path: str, head_only: bool) -> bool:
        """Serve arquivos estáticos textuais com gzip e ETag quando suportado pelo cliente."""
        if not self._accepts_gzip() or self.headers.get("Range"):
            return False

        rel = "index.html" if safe_path == "/" else safe_path.lstrip("/")
        file_path = (BASE_DIR / rel).resolve()
        try:
            file_path.relative_to(BASE_DIR)
        except ValueError:
            return False
        if not file_path.is_file():
            return False

        ext = file_path.suffix.lower()
        if ext not in COMPRESSIBLE_EXTS:
            return False

        st = file_path.stat()
        if st.st_size < GZIP_MIN_BYTES or st.st_size > MAX_STATIC_GZIP_BYTES:
            return False

        gz_bytes, etag = _get_cached_gzip(file_path, st)
        cache_ctrl = _static_cache_control(safe_path)
        ctype = self.guess_type(str(file_path))

        inm = self.headers.get("If-None-Match", "")
        if etag in [tag.strip() for tag in inm.split(",")]:
            self.send_response(HTTPStatus.NOT_MODIFIED)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_ctrl)
            self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return True

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("ETag", etag)
        self.send_header("Last-Modified", formatdate(st.st_mtime, usegmt=True))
        self.send_header("Cache-Control", cache_ctrl)
        self.send_header("Content-Length", str(len(gz_bytes)))
        self.end_headers()
        if not head_only:
            self.wfile.write(gz_bytes)
        return True

    def _handle_request(self, head_only: bool = False) -> None:
        self._custom_csp = None
        self._static_cache_header = None
        self._suppress_log = False
        parsed = urllib.parse.urlsplit(self.path)
        raw_path = parsed.path

        if raw_path == "/healthz":
            self._suppress_log = True
            self._send_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "source": "google_sheets" if RESOLVED_SHEETS_URL else "local_file",
                },
                head_only=head_only,
            )
            return

        if raw_path == "/api/config.json":
            self._send_json(
                HTTPStatus.OK,
                {
                    "obrasJsonUrl": "./api/obras.json",
                    "sheetName": OBRAS_SHEET_NAME,
                    "source": _public_source_label(),
                    "usingGoogleSheets": bool(RESOLVED_SHEETS_URL),
                    "isSample": not bool(RESOLVED_SHEETS_URL),
                },
                head_only=head_only,
            )
            return

        if raw_path == "/api/obras.json":
            try:
                rows = get_obras_data()
            except FileNotFoundError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)}, head_only=head_only)
                return
            except RuntimeError as exc:
                self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)}, head_only=head_only)
                return

            self._send_json(
                HTTPStatus.OK,
                {
                    "sheet": OBRAS_SHEET_NAME,
                    "source": _public_source_label(),
                    "isSample": not bool(RESOLVED_SHEETS_URL),
                    "rows": rows,
                },
                head_only=head_only,
            )
            return

        if raw_path.startswith("/api/obras-media/"):
            fname = raw_path[len("/api/obras-media/"):]
            if not re.fullmatch(r"[0-9a-f]{16}\.(?:png|jpg|gif|webp)", fname):
                self.send_error(HTTPStatus.NOT_FOUND, "Not found")
                return
            with _cache_lock:
                media_entry = _cache["media_files"].get(fname)
                cache_is_cold = _cache["rows"] is None
            if media_entry is None and cache_is_cold:
                try:
                    get_obras_data()
                except Exception:
                    pass
                with _cache_lock:
                    media_entry = _cache["media_files"].get(fname)
            if media_entry is None:
                self.send_error(HTTPStatus.NOT_FOUND, "Image not found")
                return
            img_bytes, ctype = media_entry
            self._custom_csp = "default-src 'none'; sandbox"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "public, max-age=3600")
            self.send_header("Content-Length", str(len(img_bytes)))
            self.end_headers()
            if not head_only:
                self.wfile.write(img_bytes)
            return

        safe_path = normalize_public_static_path(raw_path)
        if safe_path is None:
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")
            return

        if self._try_serve_gzip_static(safe_path, head_only=head_only):
            return

        # Reescreve self.path para o caminho já normalizado antes de delegar
        self.path = safe_path
        self._static_cache_header = _static_cache_control(safe_path)
        if head_only:
            super().do_HEAD()
        else:
            super().do_GET()

    def do_GET(self) -> None:
        self._handle_request(head_only=False)

    def do_HEAD(self) -> None:
        self._handle_request(head_only=True)

    def list_directory(self, path):  # Desativa listagem de diretórios
        self.send_error(HTTPStatus.FORBIDDEN, "Directory listing disabled")
        return None


def main() -> None:
    if RESOLVED_SHEETS_URL:
        source_desc = "Google Sheets (configurado via GOOGLE_SHEETS_URL)"
    elif ALLOW_SAMPLE_FALLBACK:
        source_desc = f"MODO DEMONSTRAÇÃO — arquivo local ({LOCAL_OBRAS_FILE.name})"
    else:
        source_desc = "NENHUMA (GOOGLE_SHEETS_URL vazio e ALLOW_SAMPLE_FALLBACK=false)"
    print(f"[Obras PU-UFCG] Servidor iniciando em http://{HOST}:{PORT}", flush=True)
    print(f"[Obras PU-UFCG] Fonte das obras: {source_desc} (aba: {OBRAS_SHEET_NAME})", flush=True)
    if not RESOLVED_SHEETS_URL and ALLOW_SAMPLE_FALLBACK:
        print(
            "[Obras PU-UFCG] AVISO: usando dados de demonstração. Em produção, defina GOOGLE_SHEETS_URL e ALLOW_SAMPLE_FALLBACK=false.",
            file=sys.stderr,
            flush=True,
        )

    server = ProductionHTTPServer((HOST, PORT), MapServerHandler)

    def _request_shutdown(signum: int, _frame) -> None:
        print(f"[Obras PU-UFCG] Sinal {signum} recebido, encerrando servidor...", flush=True)
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)

    try:
        server.serve_forever()
    finally:
        server.server_close()
        print("[Obras PU-UFCG] Servidor encerrado.", flush=True)


if __name__ == "__main__":
    main()
