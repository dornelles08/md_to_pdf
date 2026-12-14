# Regras para agentes — md-to-pdf

Este documento define as regras de conduta para qualquer agente de IA que trabalhe neste repositório.

## 1. Commit e push (regra mais importante)

**Nunca faça commit ou push de alterações sem pedir permissão explícita do usuário.**

Antes de commitar, o agente deve:

1. Apresentar as alterações que pretende fazer (arquivos, linhas, impacto).
2. Pedir confirmação para commitar e fazer push.
3. Aguardar a autorização do usuário antes de executar `git commit` e `git push`.

Se o usuário pedir para prosseguir, então o agente pode commitar e fazer push.

## 2. Estrutura do projeto

- `src/app.ts` — Criação da aplicação Express, middlewares, rotas e servir de arquivos estáticos.
- `src/server.ts` — Inicialização do servidor, porta, graceful shutdown.
- `src/routes/` — Rotas da API: `home.ts`, `preview.ts`, `convert.ts`, `health.ts`.
- `src/lib/` — Configuração (`env.ts`, `config.ts`), browser (Puppeteer), markdown, sanitize, print, frontmatter, pdfMetadata, rateLimit, errors.
- `src/public/` — Frontend estático: `index.html`, `app.js`, `app.css`, `fonts/`, `favicon.svg`.
- `tests/` — Testes com `bun.test`.
- `docker-compose.yml` — Produção (define `BASE_PATH=/md-to-pdf`).
- `docker-compose.dev.yml` — Desenvolvimento (monta `./src` via volume).
- `Dockerfile` — Imagem Bun + Chromium.
- `nginx.conf` — Exemplo de configuração do Nginx (não está versionado, veja `.gitignore`).

## 3. Variáveis de ambiente

Definidas via `src/lib/env.ts` (Zod). Principais:

- `BASE_PATH` — Prefixo de caminho quando acessado via reverse proxy (padrão: `""`). Em produção: `/md-to-pdf`.
- `NODE_ENV` — `dev`, `test` ou `production`.
- `PORT` — Porta do servidor (padrão: `3000`).
- `PUPPETEER_EXECUTABLE_PATH` — Caminho do Chromium no container.
- `MAX_MARKDOWN_BYTES`, `MAX_BODY_BYTES` — Limites de tamanho.
- `PDF_TIMEOUT_MS` — Tempo máximo para gerar PDF.
- `MAX_CONCURRENT_PDFS` — Quantos PDFs simultâneos.
- `ALLOW_REMOTE_IMAGES` — Permitir imagens remotas no PDF.
- `CORS_ORIGIN` — Origens liberadas para CORS.
- `TRUST_PROXY` — Confiar no proxy (X-Forwarded-For etc.).

## 4. BASE_PATH e reverse proxy

O frontend lê o prefixo do DOM via `document.documentElement.dataset.basePath` (injetado em `src/routes/home.ts` como `data-base-path` na tag `<html>`).

O `app.js` monta as chamadas da API como:
- `${BASE_PATH}/preview`
- `${BASE_PATH}/convert`

O backend serve assets estáticos sob o mesmo prefixo (`express.static` com `BASE_PATH`), então `/md-to-pdf/fonts/`, `/md-to-pdf/app.css`, etc. são atendidos pelo próprio container.

O Nginx do homelab deve fazer `proxy_pass` para o container na porta 3000. Pode remover ou manter o prefixo `/md-to-pdf/` antes de encaminhar — o backend responde em ambos os casos.

## 5. Content-Security-Policy (CSP)

O backend envia um CSP restrito:

```
script-src 'self';
style-src 'self';
...
```

Scripts inline (como `<script>window.BASE_PATH = "...";</script>`) são **bloqueados**. Por isso a injeção do prefixo é feita via atributo `data-base-path` no `<html>`, não via script inline. Não adicione `unsafe-inline` ao CSP sem discutir com o usuário.

## 6. Comandos úteis

```bash
# Rodar localmente (sem Docker)
bun start

# Rodar em desenvolvimento com watch
bun run dev

# Typecheck
bun run typecheck

# Testes
bun test

# Build da imagem Docker
docker compose build

# Subir em produção
docker compose up -d
```

## 7. Testes

Sempre rode `bun run typecheck` e `bun test` antes de propor qualquer alteração. Não commite se houver falhas.

## 8. Docker e homelab

- O serviço roda em container na porta 3000.
- O `docker-compose.yml` define `BASE_PATH=/md-to-pdf`.
- O Nginx do homelab está em Docker separado. Não modifique o container nginx sem discutir com o usuário (há outros serviços rodando no mesmo host).
- Para assets estáticos (fontes, CSS, JS), o próprio backend responde sob `/md-to-pdf/`. O Nginx apenas faz `proxy_pass`.

## 9. Antes de propor alterações

1. Leia os arquivos envolvidos.
2. Entenda o fluxo: frontend → `${BASE_PATH}/preview` / `${BASE_PATH}/convert` → backend → Nginx.
3. Teste localmente com `BASE_PATH=test bun start` se for alterar injeção de prefixo.
4. Apresente o plano ao usuário e aguarde autorização para commitar.

## 10. Proibido

- Fazer commit ou push sem permissão.
- Adicionar `unsafe-inline` ao CSP sem discussão.
- Modificar o container Nginx do homelab sem discussão (outros serviços dependem dele).
- Remover o `BASE_PATH` do `docker-compose.yml` sem discussão.
