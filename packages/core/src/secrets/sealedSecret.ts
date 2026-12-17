import type { Sealed } from "@conotes/protocol";

type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

const curve = { name: "ECDH", namedCurve: "P-256" } as const;
const encoder = new TextEncoder();
const info = encoder.encode("conotes sign-in v1");

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index);
  }
  return bytes;
}

function base64Of(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function sealedFor(
  runtimeId: string,
  requestId: string,
): Uint8Array<ArrayBuffer> {
  return encoder.encode(`conotes sign-in\n${runtimeId}\n${requestId}`);
}

async function sharedKey(
  own: Key,
  other: Key,
  salt: Uint8Array<ArrayBuffer>,
  usage: "encrypt" | "decrypt",
): Promise<Key> {
  const bits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: other },
    own,
    256,
  );
  const material = await crypto.subtle.importKey("raw", bits, "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

export async function sealSecret(
  publicKey: string,
  runtimeId: string,
  requestId: string,
  secret: string,
): Promise<Sealed> {
  const runtimeKey = await crypto.subtle.importKey(
    "spki",
    bytesOf(publicKey),
    curve,
    false,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey(curve, true, [
    "deriveBits",
  ]);
  const ephemeralKey = new Uint8Array(
    await crypto.subtle.exportKey("spki", ephemeral.publicKey),
  );
  const key = await sharedKey(
    ephemeral.privateKey,
    runtimeKey,
    ephemeralKey,
    "encrypt",
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: sealedFor(runtimeId, requestId) },
    key,
    encoder.encode(secret),
  );
  return {
    key: base64Of(ephemeralKey),
    iv: base64Of(iv),
    data: base64Of(new Uint8Array(data)),
  };
}

export async function openSealed(
  privateKey: string,
  runtimeId: string,
  requestId: string,
  sealed: Sealed,
): Promise<string> {
  const own = await crypto.subtle.importKey(
    "pkcs8",
    bytesOf(privateKey),
    curve,
    false,
    ["deriveBits"],
  );
  const senderKey = bytesOf(sealed.key);
  const sender = await crypto.subtle.importKey(
    "spki",
    senderKey,
    curve,
    false,
    [],
  );
  const key = await sharedKey(own, sender, senderKey, "decrypt");
  const opened = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytesOf(sealed.iv),
      additionalData: sealedFor(runtimeId, requestId),
    },
    key,
    bytesOf(sealed.data),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(opened);
}
