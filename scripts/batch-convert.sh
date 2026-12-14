#!/usr/bin/env bash
# Converte todos os arquivos .md/.markdown/.txt de um diretório via API do MarkDocument.
#
# Uso:
#   ./scripts/batch-convert.sh [origem] [destino]
#
# Variáveis:
#   MARKDOCUMENT_URL   URL da API (padrão: http://localhost:3000)
#
# Exemplo:
#   ./scripts/batch-convert.sh ~/notas ~/notas-pdf

set -euo pipefail

API="${MARKDOCUMENT_URL:-http://localhost:3000}"
INPUT="${1:-.}"
OUTPUT="${2:-./pdf}"
MAX_TENTATIVAS=5

if [ ! -d "$INPUT" ]; then
  echo "Diretório de origem não encontrado: $INPUT" >&2
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl é necessário para este script." >&2
  exit 1
fi

mkdir -p "$OUTPUT"

if ! curl -sS --fail "$API/health" >/dev/null 2>&1; then
  echo "API indisponível em $API" >&2
  exit 1
fi

total=0
ok=0
falhas=0

while IFS= read -r -d '' arquivo; do
  total=$((total + 1))
  nome="$(basename "$arquivo")"
  base="${nome%.*}"
  destino="$OUTPUT/$base.pdf"
  tentativa=1
  cabecalhos="$(mktemp)"

  while [ "$tentativa" -le "$MAX_TENTATIVAS" ]; do
    status="$(curl -sS -o "$destino" -D "$cabecalhos" -w '%{http_code}' \
      -X POST "$API/convert" \
      -F "file=@$arquivo" || echo "000")"

    case "$status" in
      200)
        echo "ok    $destino"
        ok=$((ok + 1))
        break
        ;;
      429)
        espera="$(awk -F': ' 'tolower($1)=="retry-after"{print $2}' "$cabecalhos" | tr -d '\r' | head -n1)"
        espera="${espera:-3}"
        echo "rate limit; aguardando ${espera}s ($nome)" >&2
        sleep "$espera"
        tentativa=$((tentativa + 1))
        ;;
      *)
        echo "erro  $nome (HTTP $status): $(head -c 200 "$destino" 2>/dev/null)" >&2
        rm -f "$destino"
        falhas=$((falhas + 1))
        break
        ;;
    esac
  done

  rm -f "$cabecalhos"

  if [ "$tentativa" -gt "$MAX_TENTATIVAS" ]; then
    echo "erro  $nome: rate limit persistente" >&2
    rm -f "$destino"
    falhas=$((falhas + 1))
  fi
done < <(find "$INPUT" -maxdepth 1 -type f \( -iname '*.md' -o -iname '*.markdown' -o -iname '*.txt' \) -print0 | sort -z)

echo
echo "Concluído: $ok/$total convertidos, $falhas falha(s). PDFs em $OUTPUT"
[ "$falhas" -eq 0 ]
