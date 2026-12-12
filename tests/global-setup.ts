import { execSync } from "node:child_process";
import { config } from "dotenv";

/** Apply migrations to the test database once before the suite. */
export default function setup() {
  config({ path: ".env.local", quiet: true });
  config({ quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn("[tests] TEST_DATABASE_URL is not set: database tests will be skipped.");
    return;
  }
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url } });
}
