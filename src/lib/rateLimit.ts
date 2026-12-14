import type { RequestHandler } from "express";
import { RATE_LIMIT_DISABLED, RATE_LIMIT_WINDOW_MS } from "./config";

type Bucket = { hits: number[]; };

/**
 * Rate limit em memória (janela deslizante). Suficiente para uma instância única;
 * para múltiplas réplicas use um store compartilhado (Redis).
 */
export function rateLimit(name: string, max: number): RequestHandler {
  if (RATE_LIMIT_DISABLED) {
    return (_req, _res, next) => next();
  }

  const buckets = new Map<string, Bucket>();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.hits.every((ts) => now - ts > RATE_LIMIT_WINDOW_MS)) buckets.delete(key);
    }
  }, RATE_LIMIT_WINDOW_MS);
  // Não mantém o processo vivo por causa do timer.
  cleanup.unref?.();

  return (req, res, next) => {
    const key = `${name}:${req.ip ?? "unknown"}`;
    const now = Date.now();
    const bucket = buckets.get(key) ?? { hits: [] };
    bucket.hits = bucket.hits.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

    if (bucket.hits.length >= max) {
      const oldest = bucket.hits[0] ?? now;
      const retryAfter = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
      buckets.set(key, bucket);
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({
        error: `Muitas requisições. Tente novamente em ${retryAfter}s.`,
        code: "rate_limited",
      });
    }

    bucket.hits.push(now);
    buckets.set(key, bucket);
    next();
  };
}
