/** Runs once when a server instance starts: fail fast on a bad configuration. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateEnvAtStartup } = await import("@/lib/env");
    validateEnvAtStartup();
  }
}
