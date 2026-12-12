import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Load .env.local first (local dev), then .env (CI/hosting may provide plain env vars).
config({ path: ".env.local", quiet: true });
config({ quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations use the direct (non-pooled) connection on Neon.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
    // Only needed locally with `prisma dev`, which serves the shadow database on its own port.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL || undefined,
  },
});
