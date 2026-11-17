import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/** Tiempo constante. Hashea ambos a 32 bytes porque timingSafeEqual lanza si el largo difiere. */
export function checkSetupCode(given: string, expected: string | undefined): boolean {
  if (!expected) return false; // SETUP_CODE sin configurar: nadie puede crear la cuenta
  return timingSafeEqual(sha256(given), sha256(expected));
}
