import { instant, wall, type Period } from "@don-pancho/contract";

/**
 * Periodo calendario (zona America/Mexico_City) que contiene `now`: semana lunes–domingo,
 * quincena 1–15 / 16–fin de mes, mes o año. `from` incluido, `to` excluido (inicio del
 * periodo siguiente). Usa la base de zonas horarias del runtime, no un offset fijo.
 */
export function rangeFor(period: Period, now: Date): { from: Date; to: Date } {
  const local = new Date(wall(now.getTime()));
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  const monday = d - ((local.getUTCDay() + 6) % 7); // Date.UTC normaliza días fuera de rango
  const [from, to] = {
    week: [Date.UTC(y, m, monday), Date.UTC(y, m, monday + 7)],
    fortnight: d <= 15 ? [Date.UTC(y, m, 1), Date.UTC(y, m, 16)] : [Date.UTC(y, m, 16), Date.UTC(y, m + 1, 1)],
    month: [Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1)],
    year: [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)],
  }[period] as [number, number];
  return { from: new Date(instant(from)), to: new Date(instant(to)) };
}
