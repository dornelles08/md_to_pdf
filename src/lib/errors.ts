import type { ErrorRequestHandler, RequestHandler } from "express";
import { IS_PRODUCTION } from "./config";

/** Erro com status HTTP explícito. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly expose: boolean;

  constructor(status: number, message: string, code = "error", expose = true) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.expose = expose;
  }
}

/** 404 em JSON para rotas de API desconhecidas. */
export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({
    error: `Rota não encontrada: ${req.method} ${req.path}`,
    code: "not_found",
  });
};

function multerStatus(code: string): number {
  switch (code) {
    case "LIMIT_FILE_SIZE":
      return 413;
    case "LIMIT_UNEXPECTED_FILE":
    case "LIMIT_FILE_COUNT":
    case "LIMIT_PART_COUNT":
      return 400;
    default:
      return 400;
  }
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }

  // Erros do multer (upload)
  if (typeof err?.code === "string" && err.code.startsWith("LIMIT_")) {
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "Arquivo maior que o limite permitido (500KB)."
        : "Upload inválido.";
    return res.status(multerStatus(err.code)).json({ error: message, code: "upload_error" });
  }

  // Erros do body-parser (JSON inválido / corpo grande)
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Conteúdo maior que o limite permitido.", code: "payload_too_large" });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "JSON inválido no corpo da requisição.", code: "invalid_json" });
  }

  console.error("[erro]", err);
  const message = IS_PRODUCTION ? "Erro interno ao processar a requisição." : String(err?.message ?? err);
  res.status(500).json({ error: message, code: "internal_error" });
};
