import markdownIt from "markdown-it";
import markdownItTaskLists from "markdown-it-task-lists";
import markdownItFootnote from "markdown-it-footnote";
import texmath from "markdown-it-texmath";
import katex from "katex";
import hljs from "highlight.js/lib/common";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function highlight(code: string, language: string): string {
  if (language && hljs.getLanguage(language)) {
    try {
      const result = hljs.highlight(code, { language, ignoreIllegals: true });
      return `<pre class="hljs"><code class="language-${escapeHtml(language)}">${result.value}</code></pre>`;
    } catch {
      // cai no fallback abaixo
    }
  }
  return `<pre class="hljs"><code>${escapeHtml(code)}</code></pre>`;
}

export const md = markdownIt({
  // HTML cru é permitido no Markdown, mas SEMPRE passa pelo sanitizador antes de ir para o cliente.
  html: true,
  linkify: true,
  breaks: true,
  highlight,
})
  .use(markdownItTaskLists, { enabled: true, label: true })
  .use(markdownItFootnote)
  .use(texmath, {
    engine: katex,
    delimiters: "dollars", // $...$ inline e $$...$$ em bloco
    katexOptions: { throwOnError: false, output: "html" },
  });
