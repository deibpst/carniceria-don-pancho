import { describe, expect, it } from "vitest";
import { stockDelta } from "./stock.js";

const line = (productId: number, kg: string) => ({ productId, kg });
/** Línea por pieza: lleva `pieces` y mueve piezas, no kg. */
const pz = (productId: number, kg: string, pieces: number) => ({ productId, kg, pieces });
type Change = { kg: { toFixed(n: number): string }; pieces: number };
/** Map → { productId: "delta kg" } para comparar legible. */
const show = (m: Map<number, Change>) => Object.fromEntries([...m].map(([id, d]) => [id, d.kg.toFixed(3)]));
/** Map → { productId: [kg, piezas] }. */
const showBoth = (m: Map<number, Change>) => Object.fromEntries([...m].map(([id, d]) => [id, [d.kg.toFixed(3), d.pieces]]));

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

  describe("por pieza: la línea con `pieces` mueve piezas, la que no, kg", () => {
    it("crear / cancelar: las piezas salen / vuelven y el peso de esa línea no cuenta como stock", () => {
      expect(showBoth(stockDelta([], [pz(1, "20", 2)]))).toEqual({ 1: ["0.000", -2] });
      expect(showBoth(stockDelta([pz(1, "20", 2)], []))).toEqual({ 1: ["0.000", 2] });
    });
    it("editar: solo la diferencia de piezas; cambiar el peso sin cambiar piezas no mueve stock", () => {
      expect(showBoth(stockDelta([pz(1, "20", 3)], [pz(1, "18", 1)]))).toEqual({ 1: ["0.000", 2] });
      expect(stockDelta([pz(1, "20", 3)], [pz(1, "25", 3)]).size).toBe(0);
    });
    it("se decide por línea: el mismo producto puede mover kg y piezas a la vez", () => {
      // línea heredada en kg (before) + línea nueva por pieza (after)
      expect(showBoth(stockDelta([line(1, "5")], [pz(1, "5", 2)]))).toEqual({ 1: ["5.000", -2] });
      // al revés: línea por pieza antes, en kg después
      expect(showBoth(stockDelta([pz(1, "5", 2)], [line(1, "4")]))).toEqual({ 1: ["-4.000", 2] });
    });
    it("productos mixtos y varias líneas del mismo producto se suman por columna", () => {
      expect(showBoth(stockDelta([], [line(1, "2"), pz(2, "10", 1), pz(2, "7", 2), line(2, "1")]))).toEqual({
        1: ["-2.000", 0],
        2: ["-1.000", -3],
      });
    });
    it("omite el producto solo si kg y piezas quedan en 0; sigue ordenado por id", () => {
      expect(showBoth(stockDelta([pz(1, "9", 2), line(3, "1")], [pz(1, "5", 2), line(3, "1")]))).toEqual({});
      expect([...stockDelta([], [pz(9, "1", 1), line(2, "1"), pz(5, "1", 1)]).keys()]).toEqual([2, 5, 9]);
    });
  });
});
