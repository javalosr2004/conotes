import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";

export async function readOrCreateSecret(path: string): Promise<Buffer> {
  try {
    await writeFile(path, `${randomBytes(32).toString("base64url")}\n`, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
  await chmod(path, 0o600);
  const secret = Buffer.from(
    (await readFile(path, "utf8")).trim(),
    "base64url",
  );
  if (secret.length < 32) throw new Error(`${path} does not hold a secret`);
  return secret;
}

export function linkToken(secret: Buffer, linkId: string): string {
  return createHmac("sha256", secret)
    .update(`link\0${linkId}`)
    .digest("base64url");
}

export function isLinkToken(
  secret: Buffer,
  linkId: string,
  token: string,
): boolean {
  const expected = Buffer.from(linkToken(secret, linkId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
