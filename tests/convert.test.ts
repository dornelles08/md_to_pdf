import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { startServer, type TestServer } from "./helpers";
import { closeBrowser, findChrome } from "../src/lib/browser";

const chrome = findChrome();

let server: TestServer;
let base: string;

beforeAll(async () => {
  server = await startServer();
  base = server.base;
});

afterAll(async () => {
  await server.close();
  await closeBrowser();
});

function convert(markdown: string, filename?: string): Promise<Response> {
  const form = new FormData();
  form.append("markdown", markdown);
  if (filename) form.append("filename", filename);
  return fetch(`${base}/convert`, { method: "POST", body: form });
}

describe.skipIf(!chrome)("POST /convert", () => {
  test(
    "gera um PDF válido com nome baseado no título",
    async () => {
      const response = await convert("# Relatório de Teste\n\nConteúdo **em negrito**.");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/pdf");

      const disposition = response.headers.get("content-disposition") ?? "";
      expect(disposition).toContain('filename="Relatorio de Teste.pdf"');
      expect(disposition).toContain("filename*=UTF-8''Relat%C3%B3rio%20de%20Teste.pdf");

      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(bytes.byteLength).toBeGreaterThan(1000);
      expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    },
    60_000,
  );

  test(
    "usa o nome do arquivo enviado",
    async () => {
      const form = new FormData();
      form.append("file", new Blob(["# Conteúdo\n\nTexto"], { type: "text/markdown" }), "meu-documento.md");
      const response = await fetch(`${base}/convert`, { method: "POST", body: form });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toContain("meu-documento.pdf");
    },
    60_000,
  );

  test(
    "respeita o campo filename e o front matter",
    async () => {
      const response = await convert("---\ntitle: Capítulo Um\n---\n\n# Ignorado", "nome-explicito");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toContain("nome-explicito.pdf");
    },
    60_000,
  );

  test(
    "ignora títulos dentro de blocos de código ao nomear",
    async () => {
      const markdown = "```bash\n# não é título\n```\n\n# Título Real";
      const response = await convert(markdown);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-disposition")).toContain("T%C3%ADtulo%20Real.pdf");
    },
    60_000,
  );

  test(
    "grava título e autor do front matter nos metadados",
    async () => {
      const response = await convert("---\ntitle: Metadados\nauthor: Ana\n---\n\n# Corpo");
      const bytes = await response.arrayBuffer();
      const document = await PDFDocument.load(bytes);
      expect(document.getTitle()).toBe("Metadados");
      expect(document.getAuthor()).toBe("Ana");
    },
    60_000,
  );

  test("gera PDF com matemática ($$...$$) sem quebrar", async () => {
    const markdown = "# Relatório\n\n\\boxed{\\frac{a}{b} \\qquad \\text{x}}\n\n$E = mc^2$";
    const response = await convert(markdown);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");

    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
  });

  test("rejeita Markdown vazio", async () => {
    const response = await convert("   ");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("empty_markdown");
  });

  test("rejeita arquivo acima do limite", async () => {
    const form = new FormData();
    form.append("file", new Blob(["x".repeat(600 * 1024)], { type: "text/markdown" }), "grande.md");
    const response = await fetch(`${base}/convert`, { method: "POST", body: form });
    expect(response.status).toBe(413);
  });

  test("rejeita extensão não suportada", async () => {
    const form = new FormData();
    form.append("file", new Blob(["binário"], { type: "application/zip" }), "arquivo.zip");
    const response = await fetch(`${base}/convert`, { method: "POST", body: form });
    expect(response.status).toBe(400);
  });
});

describe.skipIf(Boolean(chrome))("POST /convert sem Chromium", () => {
  test("explica que o Chromium não foi encontrado", async () => {
    const response = await convert("# Teste");
    expect(response.status).toBe(503);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("chrome_not_found");
  });
});
