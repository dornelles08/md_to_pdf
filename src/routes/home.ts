import type { Request, Response } from "express";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BASE_PATH } from "../lib/config";

const INDEX_PATH = join(import.meta.dir, "..", "public", "index.html");

/** Injeta data-base-path no <html> para o frontend ler o prefixo do reverse proxy sem script inline (CSP-friendly). */
export async function home(_req: Request, res: Response): Promise<void> {
  try {
    let html = await readFile(INDEX_PATH, "utf-8");

    // Injeta data-base-path na tag <html> (aceita <html> ou <html lang="pt-BR">)
    const replaced = html.replace(
      /<html([^>]*)>/,
      (match, attrs) => `<html${attrs} data-base-path="${BASE_PATH}">`
    );

    res.set("Cache-Control", "no-cache");
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(replaced);
  } catch {
    res.status(500).send("Erro ao carregar a interface");
  }
}
