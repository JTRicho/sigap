import { formatDate } from '@/core/format/dates'

/** Lendemain d'une date AAAA-MM-JJ. */
function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Nuits à partir des dates des soirs, du soir au matin : « du 20/12 au 23/12/2026 ».
 * Des nuits qui ne se suivent pas sont séparées : « du 20/12 au 21/12/2026 et du 22/12 au 23/12/2026 ».
 */
export function nightsText(nights: string[]): string {
  const ranges: { from: string; to: string }[] = []
  for (const night of [...nights].sort()) {
    const last = ranges.at(-1)
    if (last?.to === night) last.to = nextDay(night)
    else ranges.push({ from: night, to: nextDay(night) })
  }
  const parts = ranges.map(({ from, to }) => `du ${formatDate(from).slice(0, from.slice(0, 4) === to.slice(0, 4) ? 5 : 10)} au ${formatDate(to)}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts.at(-1)}` : (parts[0] ?? '')
}
