# MarkDocument — Conversor Markdown para PDF

Conversor de documentos Markdown para PDF com interface web editorial e API REST.
Feito com Bun, Express e Puppeteer (Chromium headless).

![Bun](https://img.shields.io/badge/Bun-1.2%2B-black?logo=bun)
![License](https://img.shields.io/badge/License-MIT-green)

## Recursos

- 📝 **Editor** com preview em tempo real, contagem de palavras e rascunho salvo no navegador
- 📂 **Upload** de `.md`, `.markdown`, `.txt` e **arrastar e soltar**
- ⌨️ **Atalhos**: `Ctrl/Cmd + Enter` gera o PDF, `Ctrl/Cmd + S` baixa o Markdown
- ✅ **Task lists**, notas de rodapé, tabelas, blockquotes e **syntax highlighting**
- 🎨 **PDF editorial**: tipografia Cormorant Garamond + DM Sans embutida, paginação e rodapé
- 🏷️ **Nome e metadados automáticos** (front matter, primeiro `# título` ou nome do arquivo)
- 🔒 **Sanitização de HTML**, CSP, limite de tamanho, timeout e rate limit
- 🔌 **API REST** para integração
- 🐳 **Docker** pronto para deploy, rodando como usuário sem privilégios

## Requisitos

- [Bun](https://bun.sh) 1.2+
- Chrome ou Chromium instalado (detectado automaticamente) **ou** Docker

O executável é procurado em `PUPPETEER_EXECUTABLE_PATH`, depois nos caminhos padrão do
macOS/Linux/Windows e por fim no `PATH` (`google-chrome`, `chromium`, `brave-browser`...).
Se nada for encontrado, `GET /health` responde `degraded` e `/convert` retorna 503 com uma
mensagem explicando o que instalar.

## Quick Start

### Desenvolvimento local

```bash
bun install
bun run dev        # http://localhost:3000 (recarrega ao salvar)
# ou
bun run start
```

### Docker (recomendado para deploy)

```bash
docker compose up -d --build
# Interface em http://localhost:3000
```

Desenvolvimento com hot-reload no container:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

## Interface Web

Acesse `http://localhost:3000`:

1. Escreva/cole o Markdown ou arraste um arquivo para o editor
2. O preview atualiza automaticamente (debounce de 300ms) e fica salvo em `localStorage`
3. Clique em **Gerar PDF** (ou `Ctrl/Cmd + Enter`)

O PDF gerado usa as mesmas fontes do preview, com margens A4, rodapé com título e
numeração de páginas, e marcadores (outline) gerados a partir dos títulos.

## API REST

### `POST /convert`

Converte Markdown em PDF. Aceita `multipart/form-data`.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `markdown` | string | Conteúdo Markdown (alternativo ao arquivo) |
| `file` | file | Arquivo `.md`/`.markdown`/`.txt` (alternativo ao texto) |
| `filename` | string | Nome desejado para o PDF (opcional) |

Prioridade do nome do arquivo: `filename` → nome do upload → `title` do front matter →
primeiro título do documento → `documento`.

**Resposta:** `application/pdf` com `Content-Disposition` (inclui `filename*` para acentos).

```bash
# Texto direto
curl -X POST http://localhost:3000/convert \
  --data-urlencode "markdown=# Título

Conteúdo em **negrito**." \
  -o documento.pdf

# Arquivo enviado (mantém o nome do arquivo)
curl -X POST http://localhost:3000/convert \
  -F "file=@relatorio.md" \
  -OJ

# Nome explícito
curl -X POST http://localhost:3000/convert \
  -F "file=@relatorio.md" \
  -F "filename=Relatório Final" \
  -o relatorio-final.pdf
```

### `POST /preview`

Renderiza o Markdown em HTML **sanitizado** (mesmo pipeline usado no PDF).

```bash
curl -X POST http://localhost:3000/preview \
  -H "Content-Type: application/json" \
  -d '{"markdown":"# Hello\n\nMundo"}'
```

```json
{ "html": "<h1>Hello</h1>\n<p>Mundo</p>", "title": null }
```

### `GET /health`

```json
{
  "status": "ok",
  "uptimeSeconds": 42,
  "chrome": "/usr/bin/google-chrome",
  "browser": "ready",
  "limits": { "maxMarkdownBytes": 512000, "pdfTimeoutMs": 30000, "maxConcurrentPdfs": 2 }
}
```

### Códigos de erro

| Status | `code` | Quando |
|--------|--------|--------|
| 400 | `empty_markdown`, `invalid_file_type`, `invalid_json` | Entrada inválida |
| 413 | `markdown_too_large`, `upload_error` | Acima de 500KB |
| 429 | `rate_limited` | Limite de requisições (respeite `Retry-After`) |
| 503 | `chrome_not_found`, `busy` | Chromium ausente ou fila cheia |
| 504 | `pdf_timeout` | Conversão excedeu `PDF_TIMEOUT_MS` |

## Conversão em lote

O repositório inclui `scripts/batch-convert.sh`, que envia cada arquivo para a API e salva
o PDF com o mesmo nome:

```bash
chmod +x scripts/batch-convert.sh
./scripts/batch-convert.sh ~/Documentos/markdown ~/Documentos/pdf
# variáveis: MARKDOCUMENT_URL (padrão http://localhost:3000)
```

Sem o script, um loop simples resolve:

```bash
mkdir -p pdf
for f in *.md; do
  curl -sS --fail \
    -X POST http://localhost:3000/convert \
    -F "file=@$f" \
    -o "pdf/${f%.md}.pdf" || echo "falhou: $f"
done
```

Windows (PowerShell):

```powershell
New-Item -ItemType Directory -Force pdf | Out-Null
Get-ChildItem *.md | ForEach-Object {
  curl.exe -sS -X POST http://localhost:3000/convert -F "file=@$($_.FullName)" -o "pdf/$($_.BaseName).pdf"
}
```

> O rate limit padrão é de 30 conversões por minuto por IP. Para lotes grandes, aumente
> `RATE_LIMIT_CONVERT` ou aguarde o intervalo indicado em `Retry-After` (o script já faz isso).

### CLI em Python (arquivo único)

`md2pdf.py` na raiz é **autocontido** (só biblioteca padrão do Python 3.8+) e pode ser
copiado para qualquer pasta do seu computador:

```bash
cp md2pdf.py ~/bin/md2pdf && chmod +x ~/bin/md2pdf

md2pdf ~/Documentos/notas                      # PDFs junto dos .md
md2pdf ~/Documentos/notas -d ~/Documentos/pdf  # todos em uma pasta
md2pdf ~/Documentos/notas -d ~/Documentos/pdf -r -f  # recursivo, sobrescrevendo
md2pdf ~/Documentos/notas --dry-run            # só lista o que faria
```

- `origem` é opcional: sem argumento usa o diretório atual.
- `destino` é opcional: sem `-d`, cada PDF fica na pasta do arquivo de origem.
- `-r` inclui subpastas (ignora pastas ocultas e `node_modules`).
- `-f` sobrescreve PDFs existentes; sem ele, arquivos já convertidos são pulados.
- `--workers N` converte em paralelo; `429`/`503` são repetidos respeitando `Retry-After`.
- `--api` (ou `MARKDOCUMENT_URL`) aponta para outra instância, ex.: `http://192.168.0.10:3000`.
- Códigos de saída: `0` sucesso, `1` alguma conversão falhou, `2` erro de origem/API.

## Configuração

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `PORT` | `3000` | Porta HTTP |
| `PUPPETEER_EXECUTABLE_PATH` | — | Caminho do Chrome/Chromium |
| `MAX_MARKDOWN_BYTES` | `512000` | Limite de tamanho do Markdown |
| `PDF_TIMEOUT_MS` | `30000` | Timeout de cada conversão |
| `MAX_CONCURRENT_PDFS` | `2` | Conversões simultâneas |
| `ALLOW_REMOTE_IMAGES` | `false` | Permite imagens `http(s)` no PDF (ver segurança) |
| `RATE_LIMIT_CONVERT` | `30` | Conversões por minuto por IP |
| `RATE_LIMIT_PREVIEW` | `600` | Previews por minuto por IP |
| `RATE_LIMIT_DISABLED` | `false` | Desliga o rate limit |
| `CORS_ORIGIN` | — | Origens permitidas, separadas por vírgula (ex.: `https://app.exemplo.com`) |
| `TRUST_PROXY` | `false` | Confia em `X-Forwarded-For` (use atrás de proxy) |
| `NODE_ENV` | — | `production` oculta detalhes de erro e ativa HSTS |

### Front matter

```markdown
---
title: Relatório de Arquitetura
author: Equipe de Plataforma
---

# Relatório de Arquitetura
...
```

`title` e `author` alimentam o nome do PDF e os metadados do documento; o bloco não
aparece no resultado.

## Segurança

- HTML gerado pelo Markdown passa por **allowlist** (`sanitize-html`): sem `<script>`,
  handlers `on*`, `style` ou `javascript:`.
- JavaScript é **desabilitado** na página usada para gerar o PDF.
- Requisições de rede da página são **bloqueadas** por padrão (evita SSRF): imagens
  embutidas (`data:`) funcionam; imagens `http(s)` só carregam com
  `ALLOW_REMOTE_IMAGES=true`.
- CSP, `X-Frame-Options: DENY`, `nosniff` e `Referrer-Policy` em todas as respostas.
- Corpo JSON limitado a 1MB e upload validado por extensão/MIME.
- CORS desligado por padrão; libere origens específicas com `CORS_ORIGIN`.

## Desenvolvimento

```bash
bun run typecheck   # tsc --noEmit
bun test            # testes de API + sanitização (usa Chromium real quando disponível)
bun run dev
```

## Estrutura

```
md_to_pdf/
├── src/
│   ├── app.ts                 # montagem do Express (testável)
│   ├── server.ts              # boot + shutdown gracioso
│   ├── lib/
│   │   ├── browser.ts         # Chromium singleton + descoberta + fila
│   │   ├── print.ts           # CSS/HTML editorial do PDF e fontes embutidas
│   │   ├── sanitize.ts        # allowlist de HTML
│   │   ├── pdfMetadata.ts     # título/autor nos metadados do PDF
│   │   ├── markdownIt.ts      # markdown-it + highlight.js
│   │   ├── frontmatter.ts     # título/autor do front matter
│   │   ├── rateLimit.ts       # janela deslizante em memória
│   │   ├── config.ts          # variáveis de ambiente
│   │   └── errors.ts          # HttpError + handlers
│   ├── routes/                # home, preview, convert, health
│   ├── public/                # index.html, app.css, app.js, fontes woff2
│   └── types/                 # declarações dos plugins markdown-it
├── tests/
├── scripts/batch-convert.sh
├── md2pdf.py                  # CLI Python autocontida
├── Dockerfile / docker-compose.yml / docker-compose.dev.yml
└── package.json
```

## Limitações

- 500KB por documento (Markdown)
- 2 conversões simultâneas por padrão
- Rate limit em memória: para várias réplicas, use um store compartilhado
- Não há suporte a CSS customizado por documento

## Licença

MIT — veja [LICENSE](LICENSE).
