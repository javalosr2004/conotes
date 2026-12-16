import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const cost = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const keyLength = 64;
const unknownUser = `scrypt$${String(cost.N)}$${String(cost.r)}$${String(cost.p)}$${"A".repeat(22)}$${"A".repeat(86)}`;

function derive(
  password: string,
  salt: Buffer,
  options: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((done, fail) => {
    scrypt(
      password.normalize("NFKC"),
      salt,
      keyLength,
      { ...options, maxmem: cost.maxmem },
      (error, key) => {
        if (error === null) done(key);
        else fail(error);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return [
    "scrypt",
    cost.N,
    cost.r,
    cost.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function passwordMatches(
  password: string,
  stored: string | null,
): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = (stored ?? unknownUser).split("$");
  if (kind !== "scrypt" || salt === undefined || hash === undefined) {
    return false;
  }
  const expected = Buffer.from(hash, "base64url");
  const key = await derive(password, Buffer.from(salt, "base64url"), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return (
    stored !== null &&
    key.length === expected.length &&
    timingSafeEqual(key, expected)
  );
}
