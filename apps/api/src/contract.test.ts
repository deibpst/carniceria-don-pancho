import { describe, expect, it } from "vitest";
import {
  animalInput, arrivalInput, customer, customerCreate, decimalString, orderItemInput, paymentInput, paymentVoidInput, phone,
  productCreate, stockAdjustInput,
} from "@don-pancho/contract";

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

describe("contract: piezas, abonos y animales", () => {
  const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => schema.safeParse(v).success;
  const line = { productId: 1, kg: "20", unitPrice: "120" };

  it("pieces de línea: entero 1–100000, opcional", () => {
    expect(ok(orderItemInput, line)).toBe(true);
    for (const pieces of [1, 100_000]) expect(ok(orderItemInput, { ...line, pieces }), `acepta ${pieces}`).toBe(true);
    for (const pieces of [0, -1, 1.5, 100_001, "1"]) expect(ok(orderItemInput, { ...line, pieces }), `rechaza ${pieces}`).toBe(false);
  });

  it("stockAdjustInput: exactamente uno de deltaKg / deltaPieces, ninguno 0", () => {
    expect(ok(stockAdjustInput, { deltaKg: "1.5" })).toBe(true);
    expect(ok(stockAdjustInput, { deltaPieces: -2 })).toBe(true);
    for (const bad of [{}, { deltaKg: "1", deltaPieces: 1 }, { deltaPieces: 0 }, { deltaPieces: 1.5 }, { deltaKg: "0" }]) {
      expect(ok(stockAdjustInput, bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("productCreate acepta countsPieces booleano", () => {
    const base = { name: "x", category: "RES_CARNE", price: "10" };
    expect(ok(productCreate, { ...base, countsPieces: true })).toBe(true);
    expect(ok(productCreate, { ...base, countsPieces: "si" })).toBe(false);
  });

  it("paymentInput: monto > 0 con 2 decimales, fecha ISO; paymentVoidInput exige motivo", () => {
    const base = { amount: "500", paidAt: "2026-11-20T06:00:00.000Z" };
    expect(ok(paymentInput, base)).toBe(true);
    expect(ok(paymentInput, { ...base, note: "efectivo" })).toBe(true);
    for (const amount of ["0", "-5", "10.999", "100000000"]) expect(ok(paymentInput, { ...base, amount }), amount).toBe(false);
    expect(ok(paymentInput, { ...base, paidAt: "ayer" })).toBe(false);
    expect(ok(paymentVoidInput, { reason: "Monto mal capturado" })).toBe(true);
    expect(ok(paymentVoidInput, { reason: "   " })).toBe(false);
  });

  it("animalInput: ≥1 pieza, cantidad entera ≥1, sin productos repetidos", () => {
    const piece = (productId: number, quantity: number) => ({ productId, quantity });
    expect(ok(animalInput, { name: "Becerro", pieces: [piece(1, 1), piece(2, 2)] })).toBe(true);
    expect(ok(animalInput, { name: "Becerro", pieces: [] })).toBe(false);
    expect(ok(animalInput, { name: "Becerro", pieces: [piece(1, 0)] })).toBe(false);
    expect(ok(animalInput, { name: "Becerro", pieces: [piece(1, 1.5)] })).toBe(false);
    expect(ok(animalInput, { name: "Becerro", pieces: [piece(1, 1), piece(1, 2)] })).toBe(false);
    expect(ok(animalInput, { name: " ", pieces: [piece(1, 1)] })).toBe(false);
  });

  it("arrivalInput: count entero 1–100", () => {
    for (const count of [1, 100]) expect(ok(arrivalInput, { count }), `acepta ${count}`).toBe(true);
    for (const count of [0, 101, 1.5, "2"]) expect(ok(arrivalInput, { count }), `rechaza ${count}`).toBe(false);
  });
});
