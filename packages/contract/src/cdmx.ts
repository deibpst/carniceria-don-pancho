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
export function wall(t: number): number {
  const parts = fmt.formatToParts(t);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
}

/** Instante UTC en que en CDMX es la hora de pared `w`. Se usa solo con medianoche: ahí no hay ambigüedad de horario de verano. */
export function instant(w: number): number {
  const t0 = w - (wall(w) - w);
  return w - (wall(t0) - t0);
}
