import type { Request, Response } from "express";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BASE_PATH } from "../lib/config";

const INDEX_PATH = join(import.meta.dir, "..", "public", "index.html");

/** Injeta window.BASE_PATH no HTML antes de servir, para o frontend usar o prefixo do reverse proxy. */
export async function home(_req: Request, res: Response): Promise<void> {
  try {
    let html = await readFile(INDEX_PATH, "utf-8");

    const scriptTag = `<script>window.BASE_PATH = ${JSON.stringify(BASE_PATH)};</script>`;

    // Injeta antes da tag de script do app.js (aceita tanto ./app.js quanto /app.js)
    const replaced = html.replace(
      /<script src="(\.\/|)\/app\.js" defer><\/script>/,
      `${scriptTag}<script src="./app.js" defer></script>`
    );

    if (replaced === html) {
      // Fallback: injetar no final se não encontrou a tag
      html = `${html}${scriptTag}`;
    }

    res.set("Cache-Control", "no-cache");
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(replaced);
  } catch {
    res.status(500).send("Erro ao carregar a interface");
  }
}
