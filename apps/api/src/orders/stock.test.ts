import { describe, expect, it } from "vitest";
import { stockDelta } from "./stock.js";

const line = (productId: number, kg: string) => ({ productId, kg });
/** Map → { productId: "delta" } para comparar legible. */
const show = (m: Map<number, { toFixed(n: number): string }>) =>
  Object.fromEntries([...m].map(([id, d]) => [id, d.toFixed(3)]));

describe("stockDelta(anteriores, nuevos) = Σ anteriores − Σ nuevos, por producto", () => {
  it("crear: sale stock (negativo)", () => {
    expect(show(stockDelta([], [line(1, "2.5"), line(2, "1")]))).toEqual({ 1: "-2.500", 2: "-1.000" });
  });
  it("cancelar: vuelve el stock (positivo)", () => {
    expect(show(stockDelta([line(1, "2.5")], []))).toEqual({ 1: "2.500" });
  });
  it("editar: solo la diferencia", () => {
    expect(show(stockDelta([line(1, "5")], [line(1, "3.250")]))).toEqual({ 1: "1.750" });
    expect(show(stockDelta([line(1, "3")], [line(1, "5")]))).toEqual({ 1: "-2.000" });
  });
  it("editar: producto quitado devuelve, producto añadido saca", () => {
    expect(show(stockDelta([line(1, "2")], [line(2, "4")]))).toEqual({ 1: "2.000", 2: "-4.000" });
  });
  it("producto sin diferencia no aparece (no genera movimiento)", () => {
    expect(show(stockDelta([line(1, "2"), line(2, "1")], [line(1, "2.000"), line(2, "3")]))).toEqual({ 2: "-2.000" });
  });
  it("mismo producto en varias líneas se suma", () => {
    expect(show(stockDelta([], [line(1, "1.5"), line(1, "2")]))).toEqual({ 1: "-3.500" });
    expect(show(stockDelta([line(1, "1"), line(1, "1")], [line(1, "2")]))).toEqual({});
  });
  it("devuelve los productos en orden de id (orden de lock estable, evita deadlocks)", () => {
    expect([...stockDelta([], [line(9, "1"), line(2, "1"), line(5, "1")]).keys()]).toEqual([2, 5, 9]);
  });
});
