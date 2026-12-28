import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function hashEditToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createEditToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashEditToken(token) };
}

export function verifyEditToken(token: string, hash: string | null): boolean {
  if (!hash) return false;
  const actual = Buffer.from(hashEditToken(token));
  const expected = Buffer.from(hash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
