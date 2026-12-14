/// Configuração central do serviço. Valores validados por Zod em ./env.ts e reexportados aqui.

import { env } from "./env";

/** Limite de tamanho do Markdown, em bytes UTF-8. */
export const MAX_MARKDOWN_BYTES = env.MAX_MARKDOWN_BYTES;

/** Limite de corpo das requisições JSON/urlencoded (Markdown + envelope). */
export const MAX_BODY_BYTES = env.MAX_BODY_BYTES;

/** Tempo máximo para gerar um PDF. */
export const PDF_TIMEOUT_MS = env.PDF_TIMEOUT_MS;

/** Quantos PDFs podem ser gerados ao mesmo tempo. */
export const MAX_CONCURRENT_PDFS = env.MAX_CONCURRENT_PDFS;

/** Permite que imagens remotas (http/https) sejam carregadas no PDF. */
export const ALLOW_REMOTE_IMAGES = env.ALLOW_REMOTE_IMAGES;

/** Desliga o rate limit (usado nos testes). */
export const RATE_LIMIT_DISABLED = env.RATE_LIMIT_DISABLED;

export const RATE_LIMIT_CONVERT = env.RATE_LIMIT_CONVERT;
export const RATE_LIMIT_PREVIEW = env.RATE_LIMIT_PREVIEW;
export const RATE_LIMIT_WINDOW_MS = 60_000;

/** Origens liberadas para CORS (separadas por vírgula). Vazio = CORS desligado. */
export const CORS_ORIGIN = env.CORS_ORIGIN;

export const IS_PRODUCTION = env.NODE_ENV === "production";

/** Prefixo de caminho quando o serviço é acessado via reverse proxy (ex: /md-to-pdf). */
export const BASE_PATH = env.BASE_PATH;

export const PORT = env.PORT;
export const NODE_ENV = env.NODE_ENV;
export const PUPPETEER_EXECUTABLE_PATH = env.PUPPETEER_EXECUTABLE_PATH;
