import { join } from "node:path";

const FONT_DIR = join(import.meta.dir, "..", "public", "fonts");

const FONTS = [
  { file: "cormorant-garamond.woff2", family: "Cormorant Garamond", weight: "400 700", style: "normal" },
  { file: "dm-sans.woff2", family: "DM Sans", weight: "400 700", style: "normal" },
  { file: "jetbrains-mono.woff2", family: "JetBrains Mono", weight: "400 700", style: "normal" },
] as const;

let fontFaceCache: Promise<string> | null = null;

const KATEX_DIR = join(import.meta.dir, "..", "..", "node_modules", "katex", "dist");
const KATEX_FONT_DIR = join(KATEX_DIR, "fonts");

let katexCssCache: Promise<string> | null = null;

/**
 * Embute o katex.min.css com as fontes convertidas para data URIs.
 * Assim o PDF fica 100% offline e não depende de requisições de rede no Puppeteer.
 */
export async function katexCss(): Promise<string> {
  if (!katexCssCache) {
    katexCssCache = (async () => {
      const cssFile = Bun.file(join(KATEX_DIR, "katex.min.css"));
      if (!(await cssFile.exists())) return "";
      let css = await cssFile.text();

      const fontUrlRe = /url\(["']?([^"')]+\.(?:woff2?|ttf|eot))["']?\)/gi;
      const resolved = await Promise.all(
        [...css.matchAll(fontUrlRe)].map(async (m) => {
          const original = m[0];
          const fontName = m[1];
          if (!fontName) return { original, replacement: original };
          const fontFile = Bun.file(join(KATEX_FONT_DIR, fontName));
          if (!(await fontFile.exists())) return { original, replacement: original };
          const base64 = Buffer.from(await fontFile.arrayBuffer()).toString("base64");
          const mime = fontName.endsWith(".woff2") ? "font/woff2"
            : fontName.endsWith(".woff") ? "font/woff"
            : "application/font-sfnt";
          return { original, replacement: `url(data:${mime};base64,${base64})` };
        }),
      );
      for (const { original, replacement } of resolved) {
        css = css.replace(original, replacement);
      }
      return css;
    })().catch((error) => {
      katexCssCache = null;
      throw error;
    });
  }
  return katexCssCache;
}

/**
 * Gera `@font-face` com as fontes em base64.
 * Embutir evita rede, funciona offline e garante que o Puppeteer renderize
 * com a mesma tipografia do preview.
 */
export function fontFaceCss(): Promise<string> {
  if (!fontFaceCache) {
    fontFaceCache = (async () => {
      const faces = await Promise.all(
        FONTS.map(async (font) => {
          const file = Bun.file(join(FONT_DIR, font.file));
          if (!(await file.exists())) return "";
          const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
          return `@font-face {
  font-family: '${font.family}';
  font-style: ${font.style};
  font-weight: ${font.weight};
  font-display: block;
  src: url(data:font/woff2;base64,${base64}) format('woff2');
}`;
        }),
      );
      return faces.filter(Boolean).join("\n");
    })().catch((error) => {
      fontFaceCache = null;
      throw error;
    });
  }
  return fontFaceCache;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const PRINT_CSS = `
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

html { font-size: 11pt; }

body {
  margin: 0;
  font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
  font-size: 1em;
  line-height: 1.65;
  color: #221e19;
  background: #fffdf9;
  font-variant-ligatures: common-ligatures;
}

/* Títulos */
h1, h2, h3, h4, h5, h6 {
  font-weight: 600;
  line-height: 1.2;
  color: #14110d;
  break-after: avoid-page;
  page-break-after: avoid;
}

h1 {
  font-family: 'Cormorant Garamond', Georgia, serif;
  font-size: 2.7em;
  font-weight: 600;
  letter-spacing: -0.015em;
  margin: 1.2em 0 0.65em;
  padding-bottom: 0.3em;
  border-bottom: 2px solid #d4a574;
}

h1:first-child { margin-top: 0; }

h2 {
  font-family: 'Cormorant Garamond', Georgia, serif;
  font-size: 1.65em;
  letter-spacing: -0.01em;
  margin: 1.7em 0 0.55em;
  padding-bottom: 0.22em;
  border-bottom: 1px solid #e6dccb;
}

h3 {
  font-size: 1.02em;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: #6b5a43;
  margin: 1.6em 0 0.5em;
}

h4 { font-size: 1em; margin: 1.4em 0 0.4em; }
h5, h6 { font-size: 0.92em; margin: 1.2em 0 0.35em; color: #4a4034; }

p, li { orphans: 3; widows: 3; }
p { margin: 0.75em 0; }

a {
  color: #96652c;
  text-decoration: underline;
  text-underline-offset: 0.15em;
  word-break: break-word;
}

strong { font-weight: 600; }
em { font-style: italic; }

/* Código */
code, kbd, samp, var, pre {
  font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
}

code {
  font-size: 0.84em;
  background: #f4efe4;
  border: 1px solid #ece3d3;
  border-radius: 3px;
  padding: 0.08em 0.32em;
  color: #43372a;
}

pre {
  font-size: 0.8em;
  line-height: 1.55;
  background: #f8f4ea;
  border: 1px solid #e9e0cf;
  border-left: 3px solid #d4a574;
  border-radius: 4px;
  padding: 0.9em 1.1em;
  margin: 1.1em 0;
  white-space: pre-wrap;
  word-break: break-word;
  break-inside: avoid;
  page-break-inside: avoid;
}

pre code {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: 1em;
  color: inherit;
}

/* Highlight (highlight.js) */
.hljs-comment, .hljs-quote { color: #8d8378; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-doctag { color: #8b4a2b; font-weight: 600; }
.hljs-string, .hljs-regexp, .hljs-addition { color: #4b6b3a; }
.hljs-number, .hljs-symbol, .hljs-bullet { color: #8a5a1f; }
.hljs-title, .hljs-section, .hljs-name { color: #2f5d78; font-weight: 600; }
.hljs-attr, .hljs-attribute, .hljs-variable, .hljs-template-variable { color: #6a4a86; }
.hljs-built_in, .hljs-type { color: #2f5d78; }
.hljs-meta { color: #8d8378; }
.hljs-deletion { color: #a03a3a; }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: 600; }

/* Citação */
blockquote {
  margin: 1.2em 0;
  padding: 0.1em 0 0.1em 1.1em;
  border-left: 3px solid #d4a574;
  color: #5b5145;
  font-family: 'Cormorant Garamond', Georgia, serif;
  font-size: 1.08em;
  font-style: italic;
  break-inside: avoid;
}

blockquote p { margin: 0.4em 0; }

/* Listas */
ul, ol { padding-left: 1.5em; margin: 0.7em 0; }
li { margin: 0.22em 0; }
li > ul, li > ol { margin: 0.2em 0; }

.task-list-item { list-style: none; margin-left: -1.3em; }
.task-list-item input { margin-right: 0.45em; }

/* Tabelas */
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.2em 0;
  font-size: 0.86em;
  break-inside: avoid;
  page-break-inside: avoid;
}

thead { display: table-header-group; }
tr { break-inside: avoid; page-break-inside: avoid; }

th, td {
  border: 1px solid #e6dccb;
  padding: 0.42em 0.62em;
  text-align: left;
  vertical-align: top;
}

th {
  background: #f4efe4;
  font-weight: 600;
  color: #3d3327;
}

tbody tr:nth-child(even) { background: #fcf9f2; }

/* Imagens e mídia */
img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 1.1em auto;
  break-inside: avoid;
  page-break-inside: avoid;
}

figure { margin: 1.2em 0; break-inside: avoid; }
figcaption { font-size: 0.85em; color: #7a7166; text-align: center; margin-top: 0.4em; }

hr { border: 0; border-top: 1px solid #e6dccb; margin: 2em 0; }

mark { background: #f6e4bd; color: inherit; padding: 0.05em 0.2em; }
kbd {
  border: 1px solid #ddd2bf;
  border-bottom-width: 2px;
  border-radius: 3px;
  background: #faf7f0;
  padding: 0.08em 0.35em;
  font-size: 0.82em;
}

/* Notas de rodapé */
.footnotes-sep { display: none; }
.footnote-backref { display: none; }

.footnotes {
  margin-top: 2.2em;
  padding-top: 0.9em;
  border-top: 1px solid #e6dccb;
  font-size: 0.84em;
  color: #5b5145;
}
.footnote-ref { font-size: 0.72em; vertical-align: super; }
.footnote-ref a { text-decoration: none; }
.footnote-backref { text-decoration: none; }
.footnotes-list { padding-left: 1.2em; }

details { margin: 1em 0; }
summary { font-weight: 600; cursor: default; }
`;

export interface PrintDocumentOptions {
  bodyHtml: string;
  title: string;
  author?: string;
}

export async function buildPrintHtml({ bodyHtml, title, author }: PrintDocumentOptions): Promise<string> {
  const [fonts, katex] = await Promise.all([fontFaceCss(), katexCss()]);
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
${author ? `<meta name="author" content="${escapeHtml(author)}">` : ""}
<meta name="generator" content="MarkDocument">
<style>
${fonts}
${katex}
${PRINT_CSS}
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

/** Rodapé com nome do documento e paginação. */
export function buildFooterTemplate(title: string): string {
  return `<div style="width:100%; padding:0 20mm; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif; font-size:8px; color:#8b8377; display:flex; align-items:center; justify-content:space-between;">
  <span style="max-width:70%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;">${escapeHtml(title)}</span>
  <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;
}
