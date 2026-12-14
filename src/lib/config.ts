/// Configuração central do serviço. Valores podem ser sobrescritos por variáveis de ambiente.

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** Limite de tamanho do Markdown, em bytes UTF-8. */
export const MAX_MARKDOWN_BYTES = intFromEnv("MAX_MARKDOWN_BYTES", 500 * 1024);

/** Limite de corpo das requisições JSON/urlencoded (Markdown + envelope). */
export const MAX_BODY_BYTES = intFromEnv("MAX_BODY_BYTES", 1024 * 1024);

/** Tempo máximo para gerar um PDF. */
export const PDF_TIMEOUT_MS = intFromEnv("PDF_TIMEOUT_MS", 30_000);

/** Quantos PDFs podem ser gerados ao mesmo tempo. */
export const MAX_CONCURRENT_PDFS = intFromEnv("MAX_CONCURRENT_PDFS", 2);

/** Permite que imagens remotas (http/https) sejam carregadas no PDF. */
export const ALLOW_REMOTE_IMAGES = process.env.ALLOW_REMOTE_IMAGES === "true";

/** Desliga o rate limit (usado nos testes). */
export const RATE_LIMIT_DISABLED = process.env.RATE_LIMIT_DISABLED === "true";

export const RATE_LIMIT_CONVERT = intFromEnv("RATE_LIMIT_CONVERT", 30);
export const RATE_LIMIT_PREVIEW = intFromEnv("RATE_LIMIT_PREVIEW", 600);
export const RATE_LIMIT_WINDOW_MS = 60_000;

/** Origens liberadas para CORS (separadas por vírgula). Vazio = CORS desligado. */
export const CORS_ORIGIN = process.env.CORS_ORIGIN?.trim() ?? "";

export const IS_PRODUCTION = process.env.NODE_ENV === "production";
