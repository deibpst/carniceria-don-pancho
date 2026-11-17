import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

describe("password (scrypt)", () => {
  it("verifica la contraseña correcta", async () => {
    const stored = await hashPassword("secreta");
    expect(await verifyPassword("secreta", stored)).toBe(true);
  });

  it("rechaza contraseña incorrecta", async () => {
    const stored = await hashPassword("secreta");
    expect(await verifyPassword("otra", stored)).toBe(false);
  });

  it("misma contraseña → hashes distintos (sal por usuario)", async () => {
    expect(await hashPassword("secreta")).not.toBe(await hashPassword("secreta"));
  });

  it("formato guardado: '<sal hex>:<hash hex>'", async () => {
    expect(await hashPassword("secreta")).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  });

  it.each(["", "sin-separador", "zz:zz", "aa:bb", "00:"])("hash guardado malformado %j → false, sin lanzar", async (bad) => {
    expect(await verifyPassword("secreta", bad)).toBe(false);
  });
});
