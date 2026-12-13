import { useState } from 'react'
import { DEMO_TIMEZONE } from '@/core/config/app'

/** Tuile du jour (« 13 DÉC. »), comme un éphéméride. */
export function DateTile({ date }: { date?: Date }) {
  // Date figée à l'ouverture de l'écran (suffisant pour une tuile du jour).
  const [now] = useState(() => date ?? new Date())
  const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', timeZone: DEMO_TIMEZONE }).format(now)
  const month = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: DEMO_TIMEZONE })
    .format(now)
    .toUpperCase()
  const full = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: DEMO_TIMEZONE }).format(now)
  return (
    <div
      role="img"
      aria-label={`Aujourd'hui : ${full}`}
      title={full}
      className="flex h-[4.25rem] w-20 shrink-0 flex-col items-center justify-center rounded-sm bg-shell-tile text-white"
    >
      <span className="text-2xl leading-none font-semibold">{day}</span>
      <span className="mt-1 text-[11.5px] leading-none">{month}</span>
    </div>
  )
}
