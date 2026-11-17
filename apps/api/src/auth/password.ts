import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const KEYLEN = 64;

// shortcut: parámetros scrypt por defecto de Node no se guardan en el hash; si se cambian, migrar o guardarlos.
/** Devuelve "<sal hex>:<hash hex>" (sal aleatoria de 16 bytes, NIST SP 800-132). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = (await scryptAsync(password, salt, KEYLEN)) as Buffer;
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  // timingSafeEqual lanza si el largo difiere; hex inválido da buffer corto → false.
  if (expected.length !== KEYLEN) return false;
  const actual = (await scryptAsync(password, Buffer.from(saltHex, "hex"), KEYLEN)) as Buffer;
  return timingSafeEqual(actual, expected);
}
