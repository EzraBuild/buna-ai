/**
 * Fails if a server secret ends up in the browser bundle (docs/ENGINEERING.md "Security").
 * Run after `next build`: scans .next/static for the names of server-only variables and, when
 * they are set, for their values.
 */
import { config } from "dotenv";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
config({ path: ".env.local", quiet: true });
config({ path: ".vercel/.env.production.local", quiet: true }); // in the deploy job: the production values
config({ quiet: true });

const SECRET_NAMES = ["BETTER_AUTH_SECRET", "GEMINI_API_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "TICK_SECRET", "TOKEN_ENCRYPTION_KEY", "TOKEN_ENCRYPTION_PREVIOUS_KEYS", "DATABASE_URL", "DIRECT_URL", "META_APP_SECRET", "TIKTOK_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET",
  // Set by the Neon integration on Vercel:
  "DATABASE_URL_UNPOOLED", "PGPASSWORD", "POSTGRES_PASSWORD", "POSTGRES_URL", "POSTGRES_PRISMA_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_URL_NO_SSL", "NEON_AI_GATEWAY_TOKEN", "AWS_SECRET_ACCESS_KEY"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(js|mjs|css|html|json)$/.test(p) ? [p] : [];
  });
}

const values = SECRET_NAMES.map((n) => [n, process.env[n]] as const).filter((e): e is readonly [string, string] => Boolean(e[1] && e[1].length >= 8));
const found: string[] = [];
for (const file of files(".next/static")) {
  const text = readFileSync(file, "utf8");
  // A secret's value in the bundle is always a leak.
  for (const [name, value] of values) if (text.includes(value)) found.push(`${file}: the value of ${name}`);
  // A secret's name is suspicious unless it is a runtime lookup by name ("get NAME()" or env("NAME")),
  // which libraries use to read the server environment and which reads nothing in a browser.
  for (const name of SECRET_NAMES) {
    for (const m of text.matchAll(new RegExp(`(^|[^A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, "g"))) {
      const start = (m.index ?? 0) + m[1].length;
      if (/(get\s+|\(\s*["'])$/.test(text.slice(Math.max(0, start - 6), start))) continue;
      found.push(`${file}: ${name}`);
    }
  }
}
if (found.length) {
  console.error(`Server secrets in the client bundle:\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`Client bundle is clean: ${files(".next/static").length} files checked for ${SECRET_NAMES.length} secret names and their values.`);
