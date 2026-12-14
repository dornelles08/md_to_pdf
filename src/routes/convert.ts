import type { Request, Response } from "express";
import { MAX_MARKDOWN_BYTES, ALLOW_REMOTE_IMAGES, PDF_TIMEOUT_MS } from "../lib/config";
import { HttpError } from "../lib/errors";
import { parseFrontMatter } from "../lib/frontmatter";
import { md } from "../lib/markdownIt";
import { sanitizeHtmlContent } from "../lib/sanitize";
import { buildFooterTemplate, buildPrintHtml } from "../lib/print";
import { applyPdfMetadata } from "../lib/pdfMetadata";
import { withPage } from "../lib/browser";

function extractMarkdown(req: Request): { markdown: string; uploadedName?: string } {
  if (req.file) {
    return { markdown: req.file.buffer.toString("utf-8"), uploadedName: req.file.originalname };
  }
  if (typeof req.body?.markdown === "string") {
    return { markdown: req.body.markdown };
  }
  return { markdown: "" };
}

function validateMarkdown(markdown: string): void {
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
}

function firstHeading(markdown: string): string | undefined {
  let openFence: string | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const marker = fence[1]!;
      const rest = fence[2]!;
      if (!openFence) {
        openFence = marker;
      } else if (
        marker[0] === openFence[0] &&
        marker.length >= openFence.length &&
        rest.trim() === ""
      ) {
        openFence = null;
      }
      continue;
    }
    if (openFence) continue;

    const match = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (match?.[1]) return match[1].replace(/[*_`~]/g, "").trim() || undefined;
  }

  return undefined;
}

/** Normaliza um nome de arquivo vindo do usuário (sem path, sem extensão). */
function normalizeName(value: string): string {
  return value
    .replace(/\.(md|markdown|txt|pdf)$/i, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120)
    .trim();
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
}

function resolveNames(
  req: Request,
  content: string,
  frontMatterTitle: string | undefined,
  uploadedName: string | undefined,
): { filename: string; title: string } {
  const heading = firstHeading(content);
  const headingTitle = heading ? stripInlineMarkdown(heading) : undefined;

  const explicit = typeof req.body?.filename === "string" ? normalizeName(req.body.filename) : "";
  const fromUpload = uploadedName ? normalizeName(uploadedName) : "";
  const fromFrontMatter = frontMatterTitle ? normalizeName(frontMatterTitle) : "";
  const fromHeading = headingTitle ? normalizeName(headingTitle) : "";

  const filename = explicit || fromUpload || fromFrontMatter || fromHeading || "documento";
  // O título exibido/metadata prioriza o conteúdo do documento, não o nome do arquivo enviado.
  const title = frontMatterTitle?.trim() || headingTitle || filename;

  return { filename, title };
}

/** Content-Disposition com fallback ASCII + filename* (RFC 5987). */
function contentDisposition(filename: string): string {
  const ascii = filename
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "-")
    .replace(/["\\]/g, "")
    .trim() || "documento";
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}.pdf`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new HttpError(504, "Tempo esgotado ao gerar o PDF.", "pdf_timeout")),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function convert(req: Request, res: Response): Promise<void> {
  const { markdown, uploadedName } = extractMarkdown(req);
  validateMarkdown(markdown);

  const { content, data } = parseFrontMatter(markdown);
  const { filename, title } = resolveNames(req, content, data.title, uploadedName);
  const bodyHtml = sanitizeHtmlContent(md.render(content));
  const html = await buildPrintHtml({ bodyHtml, title, author: data.author });

  const rawPdf = await withTimeout(
    withPage(async (page) => {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        const url = request.url();
        // Tudo que não for inline é bloqueado por padrão: evita SSRF e requisições penduradas.
        if (url.startsWith("data:") || url.startsWith("about:") || url.startsWith("blob:")) {
          return request.continue();
        }
        if (ALLOW_REMOTE_IMAGES && request.resourceType() === "image" && /^https?:/i.test(url)) {
          return request.continue();
        }
        return request.abort();
      });

      await page.setContent(html, { waitUntil: "domcontentloaded", timeout: PDF_TIMEOUT_MS });
      // Garante que as fontes embutidas foram parseadas antes de imprimir.
      await page.evaluate(() => document.fonts.ready);

      return page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: false,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: buildFooterTemplate(title),
        margin: { top: "18mm", bottom: "20mm", left: "20mm", right: "20mm" },
        tagged: true,
        outline: true,
      });
    }),
    PDF_TIMEOUT_MS,
  );

  const pdf = await applyPdfMetadata(rawPdf, { title, author: data.author });

  res.set({
    "Content-Type": "application/pdf",
    "Content-Length": String(pdf.length),
    "Content-Disposition": contentDisposition(filename),
    "Cache-Control": "no-store",
  });
  res.end(pdf);
}
