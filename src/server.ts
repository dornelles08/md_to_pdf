import { createApp } from "./app";
import { closeBrowser } from "./lib/browser";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`PORT inválida: ${process.env.PORT}`);
  process.exit(1);
}

const app = createApp();
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`MarkDocument rodando em http://localhost:${port}`);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} recebido, encerrando...`);

  const forceExit = setTimeout(() => {
    console.error("Encerramento forçado após 10s.");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    await closeBrowser();
    clearTimeout(forceExit);
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
