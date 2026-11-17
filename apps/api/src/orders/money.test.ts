import { describe, expect, it } from "vitest";
import { lineTotal, orderTotal } from "./money.js";

describe("lineTotal (P8: kg × unitPrice truncado a 2 decimales)", () => {
  it.each([
    ["2.505", "3.00", "7.51"], // 7.515 → trunca, no redondea
    ["0.333", "100.00", "33.30"],
    ["1.000", "140.50", "140.50"],
    ["0.001", "0.01", "0.00"], // menos de un centavo → 0.00
    ["0.999", "1.99", "1.98"], // 1.98801
    ["9999999.999", "99999999.99", "999999999800000.00"], // máximos del contrato: sin pérdida de precisión
  ])("%s kg × %s = %s", (kg, price, expected) => {
    expect(lineTotal(kg, price).toFixed(2)).toBe(expected);
  });
});

describe("orderTotal", () => {
  it("suma líneas ya truncadas (no trunca la suma)", () => {
    const lines = [lineTotal("2.505", "3.00"), lineTotal("2.505", "3.00")]; // 7.51 + 7.51
    expect(orderTotal(lines).toFixed(2)).toBe("15.02"); // sumar sin truncar daría 15.03
  });
  it("sin líneas = 0.00", () => {
    expect(orderTotal([]).toFixed(2)).toBe("0.00");
  });
});
