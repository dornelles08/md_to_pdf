import type { Request, Response } from "express";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { BASE_PATH } from "../lib/config";

const INDEX_PATH = join(import.meta.dir, "..", "public", "index.html");

/** Injeta window.BASE_PATH no HTML antes de servir, para o frontend usar o prefixo do reverse proxy. */
export function home(_req: Request, res: Response): void {
  res.set("Cache-Control", "no-cache");
  const stream = createReadStream(INDEX_PATH);
  let injected = false;

  res.on("finish", () => stream.destroy());

  stream.on("data", (chunk) => {
    if (!injected && chunk.includes("<script src=")) {
      const scriptTag = `<script>window.BASE_PATH = ${JSON.stringify(BASE_PATH)};</script>`;
      const replaced = chunk.toString().replace(
        '<script src="/app.js" defer></script>',
        `${scriptTag}<script src="/app.js" defer></script>`
      );
      res.write(replaced);
      injected = true;
    } else {
      res.write(chunk);
    }
  });

  stream.on("end", () => {
    if (!injected) {
      // Fallback: injetar no final se não encontrou a tag de script
      res.write(`<script>window.BASE_PATH = ${JSON.stringify(BASE_PATH)};</script>`);
    }
    res.end();
  });

  stream.on("error", () => {
    res.status(500).send("Erro ao carregar a interface");
  });
}
