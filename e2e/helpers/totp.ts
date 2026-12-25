import { createHmac } from "node:crypto";

/**
 * A minimal RFC 6238 TOTP code generator, so e2e/admin-mfa.spec.ts can
 * complete a real enrol/challenge round trip against the local Supabase
 * GoTrue stack without a physical authenticator app. Deliberately not a
 * dependency (`otplib` or similar) for this one, narrow, test-only use —
 * AGENTS.md's approved-dependency list would need a docs/decisions.md
 * entry first, and this is ~30 lines of `node:crypto`.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/=+$/, "");
  let bits = "";
  for (const char of clean) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value === -1) throw new Error(`Invalid base32 character: ${char}`);
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/** The current 6-digit TOTP code for a base32 secret (30s step, SHA-1 — Supabase's own enrol() default). */
export function totpCode(base32Secret: string, at: number = Date.now()): string {
  const counter = Math.floor(at / 1000 / 30);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const hmac = createHmac("sha1", base32Decode(base32Secret)).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return (binary % 1_000_000).toString().padStart(6, "0");
}
