import { existsSync } from "node:fs";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { MAX_CONCURRENT_PDFS, PDF_TIMEOUT_MS } from "./config";
import { HttpError } from "./errors";

const MAC_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

const LINUX_CANDIDATES = [
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/brave-browser",
  "/usr/bin/microsoft-edge",
  "/snap/bin/chromium",
];

const WIN_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
];

const PATH_BINARIES = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "brave-browser",
  "microsoft-edge",
  "msedge",
];

let cachedExecutable: string | null | undefined;

/**
 * Descobre um Chromium/Chrome instalado.
 * Ordem: PUPPETEER_EXECUTABLE_PATH → candidatos por SO → PATH.
 */
export function findChrome(): string | null {
  if (cachedExecutable !== undefined) return cachedExecutable;

  const fromEnv = process.env.PUPPETEER_EXECUTABLE_PATH?.trim();
  if (fromEnv) {
    if (existsSync(fromEnv)) {
      cachedExecutable = fromEnv;
      return cachedExecutable;
    }
    console.warn(`[browser] PUPPETEER_EXECUTABLE_PATH="${fromEnv}" não existe; buscando automaticamente.`);
  }

  const candidates =
    process.platform === "darwin"
      ? MAC_CANDIDATES
      : process.platform === "win32"
        ? WIN_CANDIDATES
        : LINUX_CANDIDATES;

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      cachedExecutable = candidate;
      return cachedExecutable;
    }
  }

  for (const binary of PATH_BINARIES) {
    const found = Bun.which(binary);
    if (found) {
      cachedExecutable = found;
      return cachedExecutable;
    }
  }

  cachedExecutable = null;
  return cachedExecutable;
}

let browserPromise: Promise<Browser> | null = null;
let active = 0;
const waiters: Array<() => void> = [];

function launchBrowser(): Promise<Browser> {
  const executablePath = findChrome();
  if (!executablePath) {
    throw new HttpError(
      503,
      "Chromium/Chrome não encontrado. Instale o Chrome ou defina PUPPETEER_EXECUTABLE_PATH.",
      "chrome_not_found",
    );
  }

  return puppeteer
    .launch({
      executablePath,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--font-render-hinting=none",
      ],
      protocolTimeout: PDF_TIMEOUT_MS + 10_000,
    })
    .then((browser) => {
      browser.on("disconnected", () => {
        browserPromise = null;
      });
      return browser;
    });
}

/** Retorna o browser compartilhado, lançando-o apenas uma vez. */
export function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = launchBrowser().catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
}

async function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENT_PDFS) {
    active++;
    return;
  }
  if (waiters.length >= 50) {
    throw new HttpError(503, "Serviço ocupado. Tente novamente em instantes.", "busy");
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

/**
 * Cria um contexto isolado, roda a função e sempre limpa os recursos.
 * Sem isso, erros deixavam processos do Chromium órfãos.
 */
export async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  await acquireSlot();
  let context: Awaited<ReturnType<Browser["createBrowserContext"]>> | null = null;
  try {
    const browser = await getBrowser();
    context = await browser.createBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(PDF_TIMEOUT_MS);
    return await fn(page);
  } finally {
    if (context) await context.close().catch(() => undefined);
    releaseSlot();
  }
}

export type BrowserStatus = "not-started" | "ready" | "unavailable";

export function browserStatus(): BrowserStatus {
  if (!findChrome()) return "unavailable";
  if (!browserPromise) return "not-started";
  return "ready";
}

export async function closeBrowser(): Promise<void> {
  const current = browserPromise;
  browserPromise = null;
  if (!current) return;
  try {
    const browser = await current;
    await browser.close();
  } catch {
    // já estava fechado/quebrado
  }
}
