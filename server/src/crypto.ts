import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

import { config } from "./config.js";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

/* -------------------------------------------------------------------------- */
/*  Password hashing — Argon2id (preferred), scrypt fallback                  */
/* -------------------------------------------------------------------------- */

let argon2: typeof import("argon2") | null | undefined;

async function loadArgon2(): Promise<typeof import("argon2") | null> {
  if (argon2 !== undefined) return argon2;
  try {
    argon2 = await import("argon2");
  } catch {
    argon2 = null;
  }
  return argon2;
}

export async function hashPassword(password: string): Promise<string> {
  const mod = await loadArgon2();
  if (mod) {
    return mod.hash(password, { type: mod.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  }
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("$argon2")) {
    const mod = await loadArgon2();
    if (!mod) return false;
    try {
      return await mod.verify(stored, password);
    } catch {
      return false;
    }
  }
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const derived = await scryptAsync(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(hashHex, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/* -------------------------------------------------------------------------- */
/*  Token encryption at rest (AES-256-GCM)                                    */
/* -------------------------------------------------------------------------- */

function encryptionKey(): Buffer {
  const raw = config.tokenEncryptionKey;
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === 32) return decoded;
  } catch {
    // fall through to hash
  }
  if (!raw) {
    if (config.env === "production") {
      throw new Error("TOKEN_ENCRYPTION_KEY must be set in production");
    }
    return createHash("sha256").update("roomify-dev-token-key").digest();
  }
  return createHash("sha256").update(raw).digest();
}

/** Encrypts a plaintext secret into `v1:<iv>:<tag>:<ciphertext>` (base64). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

/** Decrypts a value produced by {@link encryptSecret}. Throws on tampering. */
export function decryptSecret(payload: string): string {
  const [version, ivB64, tagB64, ctB64] = payload.split(":");
  if (version !== "v1" || !ivB64 || !tagB64 || !ctB64) {
    throw new Error("Unsupported ciphertext format");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(ctB64, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newToken(): string {
  return randomUUID().replace(/-/g, "") + randomBytes(8).toString("hex");
}
