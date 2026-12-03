import { createHmac, timingSafeEqual } from "node:crypto";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const HEADER = b64({ alg: "HS256", typ: "JWT" });
const hmac = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

// Sin exp (decidido, plan §8): el token vale mientras `v` coincida con User.tokenVersion.
export function signToken(version: number, secret: string, userId = 1): string {
  if (!secret) throw new Error("JWT_SECRET vacío");
  const data = `${HEADER}.${b64({ v: version, u: userId })}`;
  return `${data}.${hmac(data, secret)}`;
}

/** `null` si la firma, el algoritmo o el payload no son válidos. Nunca lanza. */
export function verifyToken(token: string, secret: string): { version: number; userId: number } | null {
  const parts = token.split(".");
  if (!secret || parts.length !== 3) return null;
  const [header, payload, sig] = parts as [string, string, string];
  if (header !== HEADER) return null; // fija alg=HS256: rechaza "none" y otros
  // Se compara el string base64url (no los bytes decodificados) y solo con igual largo: timingSafeEqual lanza si difiere.
  const expected = Buffer.from(hmac(`${header}.${payload}`, secret));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    // Sin `u`: token emitido antes de los perfiles, cuando solo existía el usuario 1.
    const { v, u = 1 } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { v?: unknown; u?: unknown };
    const int = (n: unknown, min: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= min;
    return int(v, 0) && int(u, 1) ? { version: v, userId: u } : null;
  } catch {
    return null;
  }
}
