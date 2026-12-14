import { describe, expect, test } from "bun:test";
import { parseFrontMatter } from "../src/lib/frontmatter";
import { sanitizeHtmlContent } from "../src/lib/sanitize";

describe("parseFrontMatter", () => {
  test("extrai título e autor e remove o bloco", () => {
    const { content, data } = parseFrontMatter('---\ntitle: "Meu Doc"\nauthor: Ana\n---\n\n# Corpo');
    expect(data.title).toBe("Meu Doc");
    expect(data.author).toBe("Ana");
    expect(content.trim()).toBe("# Corpo");
  });

  test("não altera documentos sem front matter", () => {
    const { content, data } = parseFrontMatter("# Título\n\nTexto");
    expect(data).toEqual({});
    expect(content).toBe("# Título\n\nTexto");
  });

  test("remove BOM", () => {
    const { content } = parseFrontMatter("\uFEFF# Título");
    expect(content).toBe("# Título");
  });
});

describe("sanitizeHtmlContent", () => {
  test("remove handlers e scripts", () => {
    const html = sanitizeHtmlContent('<img src="x" onerror="alert(1)"><script>alert(2)</script>');
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<script");
  });

  test("mantém classes de highlight e task list", () => {
    const html = sanitizeHtmlContent(
      '<pre class="hljs"><code class="language-js"><span class="hljs-keyword">const</span></code></pre><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked></li></ul>',
    );
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("task-list-item");
    expect(html).toContain('disabled="disabled"');
  });

  test("bloqueia javascript: em links", () => {
    const html = sanitizeHtmlContent('<a href="javascript:alert(1)">x</a>');
    expect(html).not.toContain("javascript:");
  });
});
