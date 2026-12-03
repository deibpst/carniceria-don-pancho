import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "./token.js";

const SECRET = "test-secret";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (data: string, secret = SECRET) => createHmac("sha256", secret).update(data).digest("base64url");
/** Arma un token a mano (para casos que signToken nunca produce). */
const forge = (header: unknown, payload: unknown, secret = SECRET) => {
  const data = `${b64(header)}.${b64(payload)}`;
  return `${data}.${sign(data, secret)}`;
};
const HDR = { alg: "HS256", typ: "JWT" };

describe("token HS256", () => {
  it("ida y vuelta: devuelve la versión y el usuario", () => {
    expect(verifyToken(signToken(3, SECRET, 2), SECRET)).toEqual({ version: 3, userId: 2 });
  });

  it("un token anterior sin usuario vale como el usuario 1 (el dueño no pierde su sesión)", () => {
    expect(verifyToken(forge(HDR, { v: 3 }), SECRET)).toEqual({ version: 3, userId: 1 });
  });

  it.each([{ v: 1, u: "2" }, { v: 1, u: 0 }, { v: 1, u: 1.5 }])("rechaza usuario inválido %j", (p) => {
    expect(verifyToken(forge(HDR, p), SECRET)).toBeNull();
  });

  it("es un JWT HS256 estándar de 3 partes", () => {
    const [h] = signToken(0, SECRET).split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual(HDR);
    expect(signToken(0, SECRET).split(".")).toHaveLength(3);
  });

  it("rechaza otro secreto", () => {
    expect(verifyToken(signToken(1, SECRET), "otro")).toBeNull();
  });

  it("rechaza payload alterado con la firma vieja", () => {
    const [h, , s] = signToken(1, SECRET).split(".");
    expect(verifyToken(`${h}.${b64({ v: 99 })}.${s}`, SECRET)).toBeNull();
  });

  it("rechaza firma alterada o de otro largo", () => {
    const [h, p, s] = signToken(1, SECRET).split(".");
    expect(verifyToken(`${h}.${p}.${s!.slice(0, -2)}AA`, SECRET)).toBeNull();
    expect(verifyToken(`${h}.${p}.corta`, SECRET)).toBeNull();
    expect(verifyToken(`${h}.${p}.`, SECRET)).toBeNull();
  });

  it("rechaza alg distinto de HS256 (none, HS512)", () => {
    expect(verifyToken(`${b64({ alg: "none", typ: "JWT" })}.${b64({ v: 1 })}.`, SECRET)).toBeNull();
    expect(verifyToken(forge({ alg: "none", typ: "JWT" }, { v: 1 }), SECRET)).toBeNull();
    expect(verifyToken(forge({ alg: "HS512", typ: "JWT" }, { v: 1 }), SECRET)).toBeNull();
  });

  it.each([{ v: "1" }, { v: 1.5 }, { v: -1 }, {}, null])("rechaza payload con v inválida %j (aunque la firma sea válida)", (p) => {
    expect(verifyToken(forge(HDR, p), SECRET)).toBeNull();
  });

  it.each(["", "a", "a.b", "a.b.c.d", "..", "no.es.json"])("token malformado %j → null, sin lanzar", (t) => {
    expect(verifyToken(t, SECRET)).toBeNull();
  });

  it("secreto vacío: firmar lanza y verificar devuelve null", () => {
    expect(() => signToken(1, "")).toThrow();
    expect(verifyToken(forge(HDR, { v: 1 }, ""), "")).toBeNull();
  });
});
