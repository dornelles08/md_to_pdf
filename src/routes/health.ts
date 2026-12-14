import type { Request, Response } from "express";
import { browserStatus, findChrome } from "../lib/browser";
import { MAX_CONCURRENT_PDFS, MAX_MARKDOWN_BYTES, PDF_TIMEOUT_MS } from "../lib/config";

export function health(_req: Request, res: Response): void {
  const chrome = findChrome();
  res.set("Cache-Control", "no-store");
  res.status(200).json({
    status: chrome ? "ok" : "degraded",
    uptimeSeconds: Math.round(process.uptime()),
    chrome,
    browser: browserStatus(),
    limits: {
      maxMarkdownBytes: MAX_MARKDOWN_BYTES,
      pdfTimeoutMs: PDF_TIMEOUT_MS,
      maxConcurrentPdfs: MAX_CONCURRENT_PDFS,
    },
  });
}
