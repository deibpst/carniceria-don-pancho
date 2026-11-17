import type { Period } from "@don-pancho/contract";

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Mexico_City",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** Hora de pared de CDMX en el instante `t`, como ms "UTC" (los campos de CDMX puestos en Date.UTC). */
function wall(t: number): number {
  const parts = fmt.formatToParts(t);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
}

/** Instante UTC en que en CDMX es la hora de pared `w`. Se usa solo con medianoche: ahí no hay ambigüedad de horario de verano. */
function instant(w: number): number {
  const t0 = w - (wall(w) - w);
  return w - (wall(t0) - t0);
}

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
