import type { Request, Response } from "express";
import { MAX_MARKDOWN_BYTES } from "../lib/config";
import { HttpError } from "../lib/errors";
import { parseFrontMatter } from "../lib/frontmatter";
import { md } from "../lib/markdownIt";
import { sanitizeHtmlContent } from "../lib/sanitize";
import { katexCss } from "../lib/print";

export async function preview(req: Request, res: Response): Promise<void> {
  const markdown = typeof req.body?.markdown === "string" ? req.body.markdown : "";

  if (!markdown.trim()) {
    throw new HttpError(400, "Nenhum texto Markdown fornecido.", "empty_markdown");
  }

  const bytes = Buffer.byteLength(markdown, "utf8");
  if (bytes > MAX_MARKDOWN_BYTES) {
    throw new HttpError(
      413,
      `Texto muito grande: ${(bytes / 1024).toFixed(1)}KB. Limite: ${Math.round(MAX_MARKDOWN_BYTES / 1024)}KB.`,
      "markdown_too_large",
    );
  }

  const { content, data } = parseFrontMatter(markdown);
  const [katex] = await Promise.all([katexCss()]);
  const html = `<style>${katex}</style>${sanitizeHtmlContent(md.render(content))}`;

  res.set("Cache-Control", "no-store");
  res.json({ html, title: data.title ?? null });
}
