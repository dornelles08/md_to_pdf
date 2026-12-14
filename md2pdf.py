#!/usr/bin/env python3
"""Converte arquivos Markdown em PDF usando a API do MarkDocument.

Uso:
    md2pdf.py [origem] [-d DESTINO] [-r] [-f] [--api URL] [--workers N]

- origem: pasta (ou arquivo) com os .md. Padrão: diretório atual.
- destino: pasta onde os PDFs serão salvos. Padrão: a pasta de cada arquivo.

Exemplos:
    ./md2pdf.py
    ./md2pdf.py ~/notas -d ~/notas-pdf
    ./md2pdf.py ~/notas -d ~/notas-pdf -r -f
    ./md2pdf.py ~/notas --dry-run

Requisitos: Python 3.8+ e o serviço MarkDocument rodando.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import unicodedata
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple
from urllib import error, request

DEFAULT_API = os.environ.get("MARKDOCUMENT_URL", "http://localhost:3000")
DEFAULT_EXTENSIONS = "md,markdown"
DEFAULT_MAX_BYTES = 512 * 1024
RETRYABLE_STATUS = {429, 502, 503, 504}


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------


def setup_stdout() -> None:
    """Garante UTF-8 no terminal (especialmente no Windows)."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def human_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes}B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.0f}KB"
    return f"{num_bytes / (1024 * 1024):.1f}MB"


def parse_extensions(raw: str) -> Tuple[str, ...]:
    extensions = []
    for item in raw.split(","):
        item = item.strip().lower()
        if not item:
            continue
        extensions.append(item if item.startswith(".") else f".{item}")
    if not extensions:
        raise argparse.ArgumentTypeError("informe ao menos uma extensão, ex: md,markdown")
    return tuple(dict.fromkeys(extensions))


def is_hidden(path: Path, root: Path) -> bool:
    try:
        relative = path.relative_to(root)
    except ValueError:
        relative = path
    return any(part.startswith(".") or part == "node_modules" for part in relative.parts[:-1])


def collect_sources(source: Path, extensions: Sequence[str], recursive: bool) -> List[Path]:
    if source.is_file():
        if source.suffix.lower() in extensions:
            return [source]
        return []

    pattern = "**/*" if recursive else "*"
    files = [
        path
        for path in source.glob(pattern)
        if path.is_file()
        and path.suffix.lower() in extensions
        and not is_hidden(path, source)
    ]
    return sorted(files, key=lambda path: str(path).lower())


def choose_target(base: Path, used: set, force: bool) -> Optional[Path]:
    """Escolhe o PDF de saída; None significa 'já existe, pular'."""
    if base.exists() and not force:
        return None

    target = base
    counter = 2
    while target in used:
        target = base.with_name(f"{base.stem}-{counter}.pdf")
        counter += 1
    return target


def base_target(script: Path, dest_root: Optional[Path]) -> Path:
    if dest_root is not None:
        return dest_root / f"{script.stem}.pdf"
    return script.parent / f"{script.stem}.pdf"


def target_for(script: Path, dest_root: Optional[Path], used: set, force: bool) -> Optional[Path]:
    return choose_target(base_target(script, dest_root), used, force)


# ---------------------------------------------------------------------------
# HTTP / API
# ---------------------------------------------------------------------------


class ApiError(Exception):
    def __init__(self, status: int, message: str, retry_after: Optional[int] = None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.retry_after = retry_after


@dataclass
class Limits:
    max_markdown_bytes: int = DEFAULT_MAX_BYTES
    pdf_timeout_ms: int = 30_000


def parse_retry_after(headers) -> Optional[int]:
    raw = headers.get("Retry-After") if headers else None
    if not raw:
        return None
    try:
        return max(0, int(str(raw).strip()))
    except (TypeError, ValueError):
        return None


def api_health(api: str, timeout: float) -> Tuple[str, Limits]:
    try:
        with request.urlopen(f"{api}/health", timeout=timeout) as response:
            payload = json.loads(response.read().decode("utf-8", "replace"))
    except error.HTTPError as exc:
        raise ApiError(exc.code, f"/health respondeu HTTP {exc.code}") from exc
    except error.URLError as exc:
        raise ApiError(0, f"não foi possível conectar em {api}: {exc.reason}") from exc
    except (ValueError, OSError) as exc:
        raise ApiError(0, f"resposta inválida de /health: {exc}") from exc

    if not isinstance(payload, dict):
        raise ApiError(0, "resposta inesperada de /health")

    limits_payload = payload.get("limits") or {}
    limits = Limits(
        max_markdown_bytes=int(limits_payload.get("maxMarkdownBytes") or DEFAULT_MAX_BYTES),
        pdf_timeout_ms=int(limits_payload.get("pdfTimeoutMs") or 30_000),
    )
    return str(payload.get("status", "unknown")), limits


def ascii_filename(name: str) -> str:
    normalized = unicodedata.normalize("NFKD", name)
    cleaned = normalized.encode("ascii", "ignore").decode("ascii")
    cleaned = "".join(ch for ch in cleaned if ch not in '"\\\r\n')
    return cleaned or "documento.md"


def encode_multipart(fields: Dict[str, str], source: Path) -> Tuple[bytes, str]:
    boundary = f"----markdocument{uuid.uuid4().hex}"
    chunks: List[bytes] = []

    for name, value in fields.items():
        chunks.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8")
        )
        chunks.append(value.encode("utf-8"))
        chunks.append(b"\r\n")

    # Nome ASCII no cabeçalho (compatível com todos os servidores); o título real
    # vai no campo "filename" acima, em UTF-8.
    chunks.append(
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
            f'filename="{ascii_filename(source.name)}"\r\n'
            "Content-Type: text/markdown\r\n\r\n"
        ).encode("utf-8")
    )
    chunks.append(source.read_bytes())
    chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))

    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def post_convert(api: str, source: Path, timeout: float) -> bytes:
    body, content_type = encode_multipart({"filename": source.stem}, source)
    req = request.Request(
        f"{api}/convert",
        data=body,
        method="POST",
        headers={"Content-Type": content_type, "Accept": "application/pdf"},
    )

    try:
        with request.urlopen(req, timeout=timeout) as response:
            content_type_response = response.headers.get("Content-Type", "")
            data = response.read()
    except error.HTTPError as exc:
        raw = exc.read()
        message = f"HTTP {exc.code}"
        try:
            payload = json.loads(raw.decode("utf-8", "replace"))
            if isinstance(payload, dict) and payload.get("error"):
                message = str(payload["error"])
        except (ValueError, UnicodeDecodeError):
            snippet = raw[:200].decode("utf-8", "replace").strip()
            if snippet:
                message = f"HTTP {exc.code}: {snippet}"
        raise ApiError(exc.code, message, parse_retry_after(exc.headers)) from exc
    except error.URLError as exc:
        raise ApiError(0, f"falha de conexão: {exc.reason}") from exc
    except OSError as exc:
        raise ApiError(0, f"falha de rede: {exc}") from exc

    if "pdf" not in content_type_response.lower() or not data.startswith(b"%PDF"):
        raise ApiError(502, "a API não retornou um PDF válido")

    return data


def convert_with_retries(
    api: str,
    source: Path,
    target: Path,
    timeout: float,
    retries: int,
    force: bool,
) -> Tuple[str, str]:
    """Retorna ("ok" | "falha", mensagem)."""
    size = source.stat().st_size
    attempts = retries + 1

    for attempt in range(1, attempts + 1):
        try:
            pdf = post_convert(api, source, timeout)
            temporary = target.with_name(target.name + ".part")
            temporary.write_bytes(pdf)
            if target.exists() and not force:
                temporary.unlink(missing_ok=True)
                return "ok", "concluído"
            os.replace(temporary, target)
            return "ok", human_size(len(pdf))
        except ApiError as exc:
            if exc.status in RETRYABLE_STATUS and attempt < attempts:
                wait = exc.retry_after if exc.retry_after is not None else min(2 ** attempt, 30)
                wait = min(wait, 120)
                print(
                    f"   aguardando {wait}s ({exc.status}) para {source.name}...",
                    file=sys.stderr,
                    flush=True,
                )
                time.sleep(wait)
                continue
            return "falha", exc.message
        except OSError as exc:
            return "falha", f"não foi possível gravar {target}: {exc}"

    return "falha", "número de tentativas esgotado"


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="md2pdf.py",
        description="Converte arquivos Markdown em PDF via API do MarkDocument.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Exemplos:\n"
            "  %(prog)s\n"
            "  %(prog)s ~/notas -d ~/notas-pdf\n"
            "  %(prog)s ~/notas -d ~/notas-pdf -r -f\n"
            "  %(prog)s ~/notas --dry-run\n"
            "\n"
            "Variável de ambiente: MARKDOCUMENT_URL (padrão http://localhost:3000)"
        ),
    )
    parser.add_argument(
        "origem",
        nargs="?",
        default=".",
        help="pasta (ou arquivo .md) de origem (padrão: diretório atual)",
    )
    parser.add_argument(
        "-d",
        "--destino",
        metavar="PASTA",
        help="pasta de destino dos PDFs (padrão: a pasta de cada arquivo)",
    )
    parser.add_argument(
        "-r",
        "--recursivo",
        action="store_true",
        help="inclui subpastas (ignora pastas ocultas e node_modules)",
    )
    parser.add_argument(
        "-f",
        "--force",
        action="store_true",
        help="sobrescreve PDFs existentes",
    )
    parser.add_argument(
        "--ext",
        default=DEFAULT_EXTENSIONS,
        type=parse_extensions,
        metavar="LISTA",
        help=f"extensões aceitas, separadas por vírgula (padrão: {DEFAULT_EXTENSIONS})",
    )
    parser.add_argument(
        "--api",
        default=DEFAULT_API,
        metavar="URL",
        help=f"URL da API (padrão: {DEFAULT_API})",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=120.0,
        metavar="SEGUNDOS",
        help="timeout por requisição (padrão: 120)",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=5,
        metavar="N",
        help="tentativas extras em caso de 429/503 (padrão: 5)",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        metavar="N",
        help="conversões simultâneas (padrão: 1)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="apenas lista o que seria convertido",
    )
    parser.add_argument("--version", action="version", version="md2pdf.py 1.0.0")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    setup_stdout()
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.retries < 0:
        parser.error("--retries não pode ser negativo")
    if args.workers < 1:
        parser.error("--workers deve ser pelo menos 1")

    source = Path(args.origem).expanduser()
    if not source.exists():
        print(f"erro: origem não encontrada: {source}", file=sys.stderr)
        return 2
    origin_is_file = source.is_file()
    source_root = source.parent if origin_is_file else source

    dest_root: Optional[Path] = None
    if args.destino:
        dest_root = Path(args.destino).expanduser()
        if dest_root.exists() and not dest_root.is_dir():
            print(f"erro: destino não é uma pasta: {dest_root}", file=sys.stderr)
            return 2

    files = collect_sources(source, args.ext, args.recursivo)
    if not files:
        extensions = ", ".join(args.ext)
        print(f"nenhum arquivo ({extensions}) encontrado em {source}")
        return 0

    # Saúde da API e limites (o dry-run não precisa do servidor).
    limits = Limits()
    if not args.dry_run:
        try:
            status, limits = api_health(args.api.rstrip("/"), min(args.timeout, 15))
        except ApiError as exc:
            print(f"erro: {exc.message}", file=sys.stderr)
            print(
                "verifique se o MarkDocument está rodando (bun run start) e se --api está correto.",
                file=sys.stderr,
            )
            return 2
        if status == "degraded":
            print(
                "erro: a API está sem Chromium/Chrome disponível (status degraded).",
                file=sys.stderr,
            )
            return 2

    if dest_root is not None and not args.dry_run:
        dest_root.mkdir(parents=True, exist_ok=True)

    used: set = set()
    tasks: List[Tuple[Path, Path]] = []
    skipped = 0

    for path in files:
        size = path.stat().st_size
        if size > limits.max_markdown_bytes:
            print(
                f"pulando {path}: {human_size(size)} excede o limite de "
                f"{human_size(limits.max_markdown_bytes)}",
                file=sys.stderr,
            )
            skipped += 1
            continue

        target = target_for(path, dest_root, used, args.force)
        if target is None:
            print(f"pulado {path} -> {base_target(path, dest_root)} (já existe)")
            skipped += 1
            continue

        used.add(target)
        tasks.append((path, target))

    if args.dry_run:
        for path, target in tasks:
            print(f"converteria {path} -> {target}")
        print(f"\n{len(tasks)} arquivo(s) para converter, {skipped} pulado(s).")
        return 0

    if not tasks:
        print(f"nada a fazer: {skipped} arquivo(s) pulado(s).")
        return 0

    timeout_effective = max(args.timeout, limits.pdf_timeout_ms / 1000 + 15)
    if timeout_effective != args.timeout:
        print(f"timeout ajustado para {timeout_effective:.0f}s para acomodar a API")

    succeeded = 0
    failed: List[Tuple[Path, str]] = []
    api = args.api.rstrip("/")

    def run(task: Tuple[Path, Path]) -> Tuple[Path, Path, str, str]:
        path, target = task
        status, message = convert_with_retries(
            api, path, target, timeout_effective, args.retries, args.force
        )
        return path, target, status, message

    if args.workers == 1:
        for index, task in enumerate(tasks, start=1):
            path, target, status, message = run(task)
            if status == "ok":
                succeeded += 1
                print(f"[{index}/{len(tasks)}] ok    {path.name} -> {target} ({message})", flush=True)
            else:
                failed.append((path, message))
                print(f"[{index}/{len(tasks)}] erro  {path.name}: {message}", file=sys.stderr, flush=True)
    else:
        with ThreadPoolExecutor(max_workers=args.workers) as executor:
            futures = {executor.submit(run, task): task for task in tasks}
            for index, future in enumerate(as_completed(futures), start=1):
                path, target, status, message = future.result()
                if status == "ok":
                    succeeded += 1
                    print(f"[{index}/{len(tasks)}] ok    {path.name} -> {target} ({message})", flush=True)
                else:
                    failed.append((path, message))
                    print(f"[{index}/{len(tasks)}] erro  {path.name}: {message}", file=sys.stderr, flush=True)

    print()
    print(
        f"concluído: {succeeded} convertido(s), {skipped} pulado(s), "
        f"{len(failed)} falha(s)."
    )
    if dest_root is not None:
        print(f"PDFs em: {dest_root}")
    else:
        print("PDFs salvos junto aos arquivos de origem.")

    for path, message in failed:
        print(f"  - {path}: {message}", file=sys.stderr)

    return 1 if failed else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\ninterrompido.", file=sys.stderr)
        sys.exit(130)
