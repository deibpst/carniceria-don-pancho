import { describe, expect, it } from "vitest";
import { customer, customerCreate, decimalString, orderItemInput, phone, productCreate, stockAdjustInput } from "@don-pancho/contract";

describe("contract primitives", () => {
  it("phone acepta exactamente 10 dígitos", () => {
    expect(phone.safeParse("5512345678").success).toBe(true);
    expect(phone.safeParse("551234567").success).toBe(false);
    expect(phone.safeParse("+525512345678").success).toBe(false);
  });
  it("customer (salida) acepta un teléfono inválido; customerCreate (entrada) no", () => {
    const row = { id: 1, name: "Ana", phone: "123", createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z" };
    expect(customer.safeParse(row).success).toBe(true);
    expect(customerCreate.safeParse({ name: "Ana", phone: "123" }).success).toBe(false);
  });
  it("decimalString rechaza notación flotante", () => {
    expect(decimalString.safeParse("12.500").success).toBe(true);
    expect(decimalString.safeParse("1e3").success).toBe(false);
  });
});

// Límites = columnas de la BD: kg Decimal(10,3) (7 enteros, 3 decimales), precio Decimal(10,2) (8 y 2).
describe("contract: escala y dígitos de kg y precios", () => {
  const price = (v: string) => productCreate.safeParse({ name: "x", category: "POLLO", price: v }).success;
  const kg = (v: string) => orderItemInput.safeParse({ productId: 1, kg: v, unitPrice: "1" }).success;
  const unitPrice = (v: string) => orderItemInput.safeParse({ productId: 1, kg: "1", unitPrice: v }).success;
  const delta = (v: string) => stockAdjustInput.safeParse({ deltaKg: v }).success;

  it.each([
    ["precio", price, ["1", "10.5", "99999999.99", "0.01"], ["10.999", "100000000", "0", "-1", "1e3"]],
    ["unitPrice", unitPrice, ["1", "140.50", "99999999.99"], ["10.001", "100000000", "0.00"]],
    ["kg de línea", kg, ["1", "2.5", "9999999.999", "0.001"], ["1.2345", "10000000", "0", "0.000", "-1"]],
    ["deltaKg", delta, ["1", "-3.25", "9999999.999", "-9999999.999", "0.001"], ["1.2345", "10000000", "-10000000", "0", "0.000", "1e3"]],
  ])("%s", (_n, check, ok, bad) => {
    for (const v of ok) expect(check(v), `acepta ${v}`).toBe(true);
    for (const v of bad) expect(check(v), `rechaza ${v}`).toBe(false);
  });
});
