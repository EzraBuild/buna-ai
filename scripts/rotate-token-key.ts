/** Re-encrypt every Meta and TikTok token with the current TOKEN_ENCRYPTION_KEY (see src/lib/crypto.ts). */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
const { rotateTokenKeys } = await import("../src/lib/platforms/token-rotation");
const r = await rotateTokenKeys();
console.log(`Re-encrypted ${r.rotated} account(s); ${r.skipped} already on the current key.`);
process.exit(0);
