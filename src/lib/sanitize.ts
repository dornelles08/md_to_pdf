import sanitizeHtml from "sanitize-html";

/**
 * Allowlist de HTML gerado a partir do Markdown.
 * Remove scripts, handlers inline (`onerror`, `onclick`...), `style` e esquemas perigosos
 * (`javascript:`, `file:`), mantendo o necessário para tabelas, task lists, notas de rodapé
 * e blocos de código com highlight.
 */
export function sanitizeHtmlContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      "h1", "h2", "h3", "h4", "h5", "h6",
      "img", "figure", "figcaption", "picture", "source",
      "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
      "input", "section", "sup", "sub", "mark", "abbr", "details", "summary",
      "del", "ins", "kbd", "samp", "var", "hr", "pre", "span",
    ],
    allowedAttributes: {
      "*": ["class", "id", "title", "dir", "lang"],
      span: ["class", "style", "aria-hidden"],
      a: ["href", "title", "rel", "name"],
      img: ["src", "alt", "title", "width", "height"],
      input: ["type", "checked", "disabled"],
      th: ["align", "colspan", "rowspan", "scope"],
      td: ["align", "colspan", "rowspan"],
      ol: ["start", "type"],
      code: ["class"],
      pre: ["class"],
      section: ["class", "id"],
      li: ["class", "value"],
    },
    allowedClasses: {
      "*": [
        "hljs", "hljs-*",
        "task-list-item", "task-list", "contains-task-list",
        "footnotes", "footnotes-list", "footnotes-sep", "footnote-item", "footnote-ref", "footnote-backref",
        "language-*",
        // KaTeX: spans gerados pela renderização de matemática ($...$ e $$...$$).
        "katex", "katex-display", "katex-html",
        "mord", "mbin", "mrel", "mopen", "mclose", "mpunct", "minner",
        "mfrac", "mspace", "mtext", "mord-sup", "mord-sub", "mord-delim",
        "maccents", "msupsub", "msupsub-frac", "mstrut",
        "md-inline-math", "md-block-math",
      ],
    },
    // Imagens podem vir embutidas (data:) ou da web; o PDF só carrega remoto se ALLOW_REMOTE_IMAGES=true.
    allowedSchemes: ["http", "https", "mailto", "data"],
    allowedSchemesByTag: {
      img: ["http", "https", "data"],
      a: ["http", "https", "mailto"],
    },
    allowProtocolRelative: false,
    transformTags: {
      // Links externos sempre seguros quando abertos.
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        if (/^https?:/i.test(href)) {
          return { tagName, attribs: { ...attribs, rel: "noopener noreferrer nofollow", target: "_blank" } };
        }
        return { tagName, attribs };
      },
      // Inputs de task list são apenas visuais.
      input: (tagName, attribs) => {
        if ((attribs.type ?? "").toLowerCase() === "checkbox") {
          return { tagName, attribs: { ...attribs, disabled: "disabled" } };
        }
        return { tagName, attribs };
      },
    },
    // Não permite comentários/condicionais.
    allowedIframeHostnames: [],
    disallowedTagsMode: "discard",
  });
}
