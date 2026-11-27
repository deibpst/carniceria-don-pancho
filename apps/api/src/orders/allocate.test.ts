import { describe, expect, it } from "vitest";
import { Prisma } from "../generated/prisma/client.js";
import { allocate } from "./payments.js";

const D = (v: string) => new Prisma.Decimal(v);
const run = (amount: string, pendings: [number, string][]) =>
  allocate(D(amount), pendings.map(([id, pending]) => ({ id, pending: D(pending) }))).map((p) => [p.orderId, p.amount.toFixed(2)]);

describe("allocate", () => {
  it("cubre las órdenes en el orden dado y deja la última parcial", () => {
    expect(run("1500", [[1, "1000"], [2, "900"], [3, "2916"]])).toEqual([[1, "1000.00"], [2, "500.00"]]);
  });

  it("monto exacto al total: todas quedan en 0", () => {
    expect(run("300", [[1, "100"], [2, "200"]])).toEqual([[1, "100.00"], [2, "200.00"]]);
  });

  it("monto dentro de una sola orden: una parte", () => {
    expect(run("40", [[1, "100"], [2, "200"]])).toEqual([[1, "40.00"]]);
  });

  it("omite órdenes sin pendiente y nunca genera partes de 0", () => {
    expect(run("50", [[1, "0"], [2, "30"], [3, "0.00"], [4, "100"]])).toEqual([[2, "30.00"], [4, "20.00"]]);
  });

  it("centavos exactos sin errores de flotante", () => {
    expect(run("0.30", [[1, "0.10"], [2, "0.20"]])).toEqual([[1, "0.10"], [2, "0.20"]]);
  });

  it("monto mayor al total: solo reparte lo pendiente (el sobrante lo rechaza la ruta)", () => {
    expect(run("1000", [[1, "100"]])).toEqual([[1, "100.00"]]);
  });

  it("sin órdenes → sin partes", () => {
    expect(run("10", [])).toEqual([]);
  });
});
