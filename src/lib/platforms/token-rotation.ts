import { db } from "@/lib/db";
import { currentKeyVersion, decrypt, encrypt, keyVersionOf } from "@/lib/crypto";

/**
 * Re-encrypt every stored platform token with the current key. Idempotent: rows already on the
 * current key are skipped, so it can run again after a partial run.
 */
export async function rotateTokenKeys(): Promise<{ rotated: number; skipped: number }> {
  const current = currentKeyVersion();
  const rows = await db.platformAccount.findMany({ where: { OR: [{ accessTokenEnc: { not: null } }, { refreshTokenEnc: { not: null } }] } });
  let rotated = 0;
  let skipped = 0;
  for (const r of rows) {
    const onCurrent = [r.accessTokenEnc, r.refreshTokenEnc].every((t) => !t || keyVersionOf(t) === current);
    if (onCurrent && r.tokenKeyVersion === current) {
      skipped++;
      continue;
    }
    await db.platformAccount.update({
      where: { id: r.id },
      data: {
        accessTokenEnc: r.accessTokenEnc ? encrypt(decrypt(r.accessTokenEnc)) : null,
        refreshTokenEnc: r.refreshTokenEnc ? encrypt(decrypt(r.refreshTokenEnc)) : null,
        tokenKeyVersion: current,
      },
    });
    rotated++;
  }
  return { rotated, skipped };
}
