import { instant, wall } from '@don-pancho/contract'

const TZ = 'America/Mexico_City'

/** Día de calendario en CDMX ("YYYY-MM-DD") del instante `now`. */
export const todayYmd = (now: Date) => new Date(wall(now.getTime())).toISOString().slice(0, 10)

export const monthStartYmd = (now: Date) => `${todayYmd(now).slice(0, 8)}01`

const midnight = (ymd: string, plusDays: number) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(instant(Date.UTC(y, m - 1, d + plusDays))).toISOString()
}

/** Inicio (UTC) del día CDMX `ymd`: sirve de `from` (incluido, P15). */
export const dayStartIso = (ymd: string) => midnight(ymd, 0)

/** Inicio del día siguiente: sirve de `to` (excluido, P15) para "hasta `ymd`" inclusive. */
export const nextDayStartIso = (ymd: string) => midnight(ymd, 1)

const dateFmt = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' })
/** Fecha y hora de una orden, siempre en CDMX. */
export const formatDateTime = (iso: string) => dateFmt.format(new Date(iso))
