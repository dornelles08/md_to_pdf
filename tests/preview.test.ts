import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { postJson, startServer, type TestServer } from "./helpers";

let server: TestServer;
let base: string;

beforeAll(async () => {
  server = await startServer();
  base = server.base;
});

afterAll(async () => {
  await server.close();
});

describe("GET /health", () => {
  test("responde com status e limites", async () => {
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(["ok", "degraded"]).toContain(body.status as string);
    expect(body.limits).toBeDefined();
  });
});

describe("POST /preview", () => {
  test("renderiza Markdown em HTML", async () => {
    const response = await postJson(base, "/preview", { markdown: "# Título\n\n**negrito**" });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { html: string };
    expect(body.html).toContain("<h1>Título</h1>");
    expect(body.html).toContain("<strong>negrito</strong>");
  });

  test("remove scripts, handlers inline e javascript:", async () => {
    const markdown = [
      "<script>alert('xss')</script>",
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(2)">clique</a>',
      '[outro](javascript:alert(3))',
      '<a href="https://example.com" onclick="alert(4)">ok</a>',
    ].join("\n\n");

    const response = await postJson(base, "/preview", { markdown });
    const body = (await response.json()) as { html: string };

    expect(body.html).not.toContain("<script");
    expect(body.html).not.toContain("onerror");
    expect(body.html).not.toContain("onclick");
    expect(body.html).not.toContain('href="javascript:');
    expect(body.html).toContain('rel="noopener noreferrer nofollow"');
  });

  test("mantém tabelas, task lists e notas de rodapé", async () => {
    const markdown = [
      "| a | b |",
      "| - | - |",
      "| 1 | 2 |",
      "",
      "- [x] feito",
      "",
      "Nota[^1]",
      "",
      "[^1]: rodapé",
    ].join("\n");

    const response = await postJson(base, "/preview", { markdown });
    const body = (await response.json()) as { html: string };
    expect(body.html).toContain("<table>");
    expect(body.html).toContain("task-list-item");
    expect(body.html).toContain("footnotes");
  });

  test("ignora front matter e devolve o título", async () => {
    const response = await postJson(base, "/preview", {
      markdown: "---\ntitle: Meu Documento\nauthor: Ana\n---\n\n# Olá",
    });
    const body = (await response.json()) as { html: string; title: string | null };
    expect(body.title).toBe("Meu Documento");
    expect(body.html).not.toContain("title: Meu Documento");
    expect(body.html).toContain("<h1>Olá</h1>");
  });

  test("rejeita Markdown vazio", async () => {
    const response = await postJson(base, "/preview", { markdown: "   " });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("empty_markdown");
  });

  test("rejeita Markdown acima de 500KB", async () => {
    const response = await postJson(base, "/preview", { markdown: "a".repeat(500 * 1024 + 1) });
    expect(response.status).toBe(413);
  });

  test("rejeita JSON inválido", async () => {
    const response = await fetch(`${base}/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ texto inválido",
    });
    expect(response.status).toBe(400);
  });

  test("renderiza matemática ($...$ e $$...$$) com classes do KaTeX", async () => {
    const markdown = "Inline: $E = mc^2$ e bloco:\n$$\\boxed{\\frac{a}{b} \\qquad \\text{x}}$$";
    const response = await postJson(base, "/preview", { markdown });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { html: string };
    expect(body.html).toContain("katex");
    expect(body.html).toContain("katex-html");
  });
});

describe("rotas desconhecidas", () => {
  test("respondem 404 em JSON", async () => {
    const response = await fetch(`${base}/nao-existe`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("not_found");
  });
});

describe("GET /", () => {
  test("serve a interface com CSP", async () => {
    const response = await fetch(`${base}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(await response.text()).toContain("MarkDocument");
  });
});
