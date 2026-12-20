import { createHash, randomInt, timingSafeEqual } from "node:crypto";

/** Codes last this long, and allow this many tries */
export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
/** At most this many codes sent per 15 minutes */
export const CODES_PER_15_MIN = 5;

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Stored instead of the code itself */
export function hashCode(userId: string, code: string): string {
  return createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

export function codeMatches(userId: string, typed: string, hash: string): boolean {
  const clean = typed.replace(/\D/g, "");
  if (clean.length !== 6) return false;
  const a = Buffer.from(hashCode(userId, clean), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "mike.weber@gmail.com" → "mike••••••@gmail.com" */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  const keep = Math.min(4, Math.max(1, name.length - 2));
  return `${name.slice(0, keep)}${"•".repeat(Math.max(3, name.length - keep))}@${domain}`;
}

/** "+14845550123" → "xxx-xxx-0123" */
export function maskPhone(phone: string): string {
  return `xxx-xxx-${phone.replace(/\D/g, "").slice(-4)}`;
}
