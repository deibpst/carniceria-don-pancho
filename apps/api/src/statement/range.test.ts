import { describe, expect, it } from "vitest";
import type { Period } from "@don-pancho/contract";
import { rangeFor } from "./range.js";

/** Rango como ISO UTC para comparar legible. CDMX = UTC−6 desde 2022 (sin horario de verano). */
const iso = (p: Period, now: string) => {
  const r = rangeFor(p, new Date(now));
  return [r.from.toISOString(), r.to.toISOString()];
};

describe("rangeFor: periodo calendario CDMX que contiene `now`; from incluido, to excluido", () => {
  describe("week (lunes–domingo)", () => {
    it("miércoles → lunes 16 a lunes 23", () => {
      expect(iso("week", "2026-11-18T18:00:00Z")).toEqual(["2026-11-16T06:00:00.000Z", "2026-11-23T06:00:00.000Z"]);
    });
    it("domingo 23:59 CDMX (ya lunes en UTC) sigue en la semana que termina", () => {
      expect(iso("week", "2026-11-23T05:59:00Z")).toEqual(["2026-11-16T06:00:00.000Z", "2026-11-23T06:00:00.000Z"]);
    });
    it("lunes 00:00 CDMX abre la semana siguiente", () => {
      expect(iso("week", "2026-11-23T06:00:00Z")).toEqual(["2026-11-23T06:00:00.000Z", "2026-11-30T06:00:00.000Z"]);
    });
    it("cruza fin de mes y de año (lunes 29 dic 2025 → lunes 5 ene 2026)", () => {
      expect(iso("week", "2026-01-01T18:00:00Z")).toEqual(["2025-12-29T06:00:00.000Z", "2026-01-05T06:00:00.000Z"]);
    });
  });

  describe("fortnight (1–15 y 16–fin de mes)", () => {
    it("día 15 23:59 CDMX → 1–15", () => {
      expect(iso("fortnight", "2026-11-16T05:59:00Z")).toEqual(["2026-11-01T06:00:00.000Z", "2026-11-16T06:00:00.000Z"]);
    });
    it("día 16 00:00 CDMX → 16–30", () => {
      expect(iso("fortnight", "2026-11-16T06:00:00Z")).toEqual(["2026-11-16T06:00:00.000Z", "2026-12-01T06:00:00.000Z"]);
    });
    it("mes de 31 días: 16–31", () => {
      expect(iso("fortnight", "2026-12-20T12:00:00Z")).toEqual(["2026-12-16T06:00:00.000Z", "2027-01-01T06:00:00.000Z"]);
    });
    it("febrero bisiesto (29 días) y no bisiesto (28) terminan el 1 de marzo", () => {
      expect(iso("fortnight", "2028-02-29T12:00:00Z")).toEqual(["2028-02-16T06:00:00.000Z", "2028-03-01T06:00:00.000Z"]);
      expect(iso("fortnight", "2027-02-28T12:00:00Z")).toEqual(["2027-02-16T06:00:00.000Z", "2027-03-01T06:00:00.000Z"]);
    });
  });

  describe("month", () => {
    it("último minuto de noviembre en CDMX (ya diciembre en UTC) sigue en noviembre", () => {
      expect(iso("month", "2026-12-01T05:59:00Z")).toEqual(["2026-11-01T06:00:00.000Z", "2026-12-01T06:00:00.000Z"]);
    });
    it("1 de diciembre 00:00 CDMX abre diciembre", () => {
      expect(iso("month", "2026-12-01T06:00:00Z")).toEqual(["2026-12-01T06:00:00.000Z", "2027-01-01T06:00:00.000Z"]);
    });
    it("febrero bisiesto dura 29 días; no bisiesto, 28", () => {
      const days = (now: string) => {
        const r = rangeFor("month", new Date(now));
        return (r.to.getTime() - r.from.getTime()) / 86_400_000;
      };
      expect(days("2028-02-10T12:00:00Z")).toBe(29);
      expect(days("2027-02-10T12:00:00Z")).toBe(28);
    });
  });

  describe("year", () => {
    it("año en curso", () => {
      expect(iso("year", "2026-06-15T12:00:00Z")).toEqual(["2026-01-01T06:00:00.000Z", "2027-01-01T06:00:00.000Z"]);
    });
    it("31 dic 23:59 CDMX (ya 2027 en UTC) sigue en 2026", () => {
      expect(iso("year", "2027-01-01T05:59:00Z")).toEqual(["2026-01-01T06:00:00.000Z", "2027-01-01T06:00:00.000Z"]);
    });
  });

  it("usa la base de zonas horarias, no −6 fijo: en 2022 con horario de verano CDMX era UTC−5", () => {
    expect(iso("month", "2022-07-15T12:00:00Z")).toEqual(["2022-07-01T05:00:00.000Z", "2022-08-01T05:00:00.000Z"]);
  });
});
