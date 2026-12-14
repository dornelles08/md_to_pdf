import type { Request, Response } from "express";
import { join } from "node:path";

const INDEX_PATH = join(import.meta.dir, "..", "public", "index.html");

export function home(_req: Request, res: Response): void {
  res.set("Cache-Control", "no-cache");
  res.sendFile(INDEX_PATH);
}
