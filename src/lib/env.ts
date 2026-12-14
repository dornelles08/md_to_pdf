import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["dev", "test", "production"]).default("dev"),
  PORT: z.coerce.number().default(3000),
  PUPPETEER_EXECUTABLE_PATH: z.string().optional(),
  MAX_MARKDOWN_BYTES: z.coerce.number().default(500 * 1024),
  MAX_BODY_BYTES: z.coerce.number().default(1024 * 1024),
  PDF_TIMEOUT_MS: z.coerce.number().default(30_000),
  MAX_CONCURRENT_PDFS: z.coerce.number().default(2),
  ALLOW_REMOTE_IMAGES: z.coerce.boolean().default(false),
  RATE_LIMIT_DISABLED: z.coerce.boolean().default(false),
  RATE_LIMIT_CONVERT: z.coerce.number().default(30),
  RATE_LIMIT_PREVIEW: z.coerce.number().default(600),
  CORS_ORIGIN: z.string().default(""),
  TRUST_PROXY: z.coerce.boolean().default(false),
  BASE_PATH: z.string().default(""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables", parsed.error.format());
  throw new Error("Invalid environment variables");
}

export const env = parsed.data;
