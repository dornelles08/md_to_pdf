import express, { type RequestHandler } from "express";
import multer from "multer";
import { join } from "node:path";
import { BASE_PATH, MAX_BODY_BYTES, MAX_MARKDOWN_BYTES, RATE_LIMIT_CONVERT, RATE_LIMIT_PREVIEW, CORS_ORIGIN, IS_PRODUCTION } from "./lib/config";
import { HttpError, errorHandler, notFound } from "./lib/errors";
import { rateLimit } from "./lib/rateLimit";
import { convert } from "./routes/convert";
import { health } from "./routes/health";
import { home } from "./routes/home";
import { preview } from "./routes/preview";

const PUBLIC_DIR = join(import.meta.dir, "public");
const ALLOWED_FILE = /\.(md|markdown|txt)$/i;
const ALLOWED_MIME = new Set(["text/plain", "text/markdown", "text/x-markdown", "application/octet-stream"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MARKDOWN_BYTES, files: 1, fields: 20 },
  fileFilter: (_req, file, cb) => {
    const accepted = ALLOWED_FILE.test(file.originalname) || ALLOWED_MIME.has(file.mimetype);
    if (!accepted) {
      cb(new HttpError(400, "Formato não suportado. Envie um arquivo .md, .markdown ou .txt.", "invalid_file_type"));
      return;
    }
    cb(null, true);
  },
});

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: https:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  if (IS_PRODUCTION) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
};

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);

  app.use(securityHeaders);
  app.use(express.json({ limit: MAX_BODY_BYTES }));
  app.use(express.urlencoded({ extended: true, limit: MAX_BODY_BYTES }));

  if (CORS_ORIGIN) {
    const allowed = CORS_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean);
    const cors: RequestHandler = (req, res, next) => {
      const origin = req.headers.origin;
      const matches = origin && (allowed.includes("*") || allowed.includes(origin));
      if (matches) {
        res.setHeader("Access-Control-Allow-Origin", allowed.includes("*") ? "*" : origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        // Permite que clientes no navegador leiam o nome do PDF.
        res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
      }
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
      next();
    };
    app.use(cors);
  }

  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      etag: true,
      setHeaders: (res, path) => {
        if (path.endsWith(".woff2")) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          // Arquivos sem hash no nome: revalida sempre (ETag) para não servir versões antigas.
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );

  // Serve assets estáticos com o prefixo do reverse proxy (ex: /md-to-pdf/fonts/…)
  // Isso permite que o nginx do homelab faça proxy_pass com ou sem remover o prefixo,
  // sem afetar outros serviços rodando no mesmo container nginx.
  if (BASE_PATH) {
    app.use(
      BASE_PATH,
      express.static(PUBLIC_DIR, {
        index: false,
        etag: true,
        setHeaders: (res, path) => {
          if (path.endsWith(".woff2")) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      }),
    );
  }

  app.get("/", home);
  app.get("/health", health);

  app.post("/preview", rateLimit("preview", RATE_LIMIT_PREVIEW), preview);
  app.post("/convert", rateLimit("convert", RATE_LIMIT_CONVERT), upload.single("file"), convert);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
