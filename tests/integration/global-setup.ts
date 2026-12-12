import { execSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { config } from "dotenv";
import type { TestProject } from "vitest/node";

/**
 * Integration tests run against a real Postgres with a real connection pool, so concurrency is
 * real (no PGlite serialisation). In CI, INTEGRATION_DATABASE_URL points at a Postgres service
 * container; locally an embedded Postgres 18 is started for the run and removed afterwards.
 */
declare module "vitest" {
  export interface ProvidedContext {
    integrationDbUrl: string;
  }
}

let stop: (() => Promise<void>) | null = null;

export default async function setup(project: TestProject) {
  config({ path: ".env.local", quiet: true });
  config({ quiet: true });
  let url = process.env.INTEGRATION_DATABASE_URL;
  if (!url) {
    const { default: EmbeddedPostgres } = await import("embedded-postgres");
    const dir = ".eval-output/pg-integration";
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(".eval-output", { recursive: true });
    const port = 54_330 + Math.floor(Math.random() * 500);
    const pg = new EmbeddedPostgres({ databaseDir: dir, port, user: "buna", password: "buna", persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("buna_it");
    url = `postgresql://buna:buna@localhost:${port}/buna_it`;
    stop = async () => {
      await pg.stop();
      rmSync(dir, { recursive: true, force: true });
    };
  }
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url } });
  project.provide("integrationDbUrl", url);
  return async () => {
    await stop?.();
  };
}
