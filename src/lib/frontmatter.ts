export interface FrontMatter {
  title?: string;
  author?: string;
  [key: string]: string | undefined;
}

export interface ParsedMarkdown {
  content: string;
  data: FrontMatter;
}

/**
 * Extrai um bloco YAML simples de front matter (`---` no topo do arquivo).
 * Não é um parser YAML completo: cobre `chave: valor` e `chave: "valor"`.
 */
export function parseFrontMatter(markdown: string): ParsedMarkdown {
  const normalized = markdown.replace(/^\uFEFF/, "");
  if (!/^---\s*\r?\n/.test(normalized)) {
    return { content: normalized, data: {} };
  }

  const end = normalized.indexOf("\n---", 3);
  if (end === -1) return { content: normalized, data: {} };

  const block = normalized.slice(normalized.indexOf("\n") + 1, end + 1);
  const data: FrontMatter = {};

  for (const line of block.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    let value = match[2]!.trim();
    value = value.replace(/^["'](.*)["']$/, "$1");
    if (value && value !== "~" && value !== "null") data[key] = value;
  }

  const rest = normalized.slice(end + 1);
  const content = rest.replace(/^---\s*\r?\n?/, "");
  return { content: content.replace(/^\r?\n/, ""), data };
}
