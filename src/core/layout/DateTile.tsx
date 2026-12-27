import { useState, type CSSProperties } from 'react'
import { Link, useMatch } from 'react-router'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { moduleColorVar } from '@/core/navigation/modules'

const AGENDA = '/rendez-vous'

/** Tuile du jour (« 13 DÉC. »), comme un éphéméride. Pour qui a accès à l'agenda, c'est elle qui l'ouvre. */
export function DateTile({ date, agenda = false }: { date?: Date; agenda?: boolean }) {
  // Date figée à l'ouverture de l'écran (suffisant pour une tuile du jour).
  const [now] = useState(() => date ?? new Date())
  const active = useMatch({ path: AGENDA, end: false }) !== null
  const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', timeZone: DEMO_TIMEZONE }).format(now)
  const month = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: DEMO_TIMEZONE })
    .format(now)
    .toUpperCase()
  const full = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: DEMO_TIMEZONE }).format(now)
  const box = 'flex h-[4.25rem] w-20 shrink-0 flex-col items-center justify-center rounded-sm text-white'
  if (!agenda) {
    return (
      <div role="img" aria-label={`Aujourd'hui : ${full}`} title={full} className={`${box} bg-shell-tile`}>
        <span className="text-2xl leading-none font-semibold">{day}</span>
        <span className="mt-1 text-[11.5px] leading-none">{month}</span>
      </div>
    )
  }
  return (
    <Link to={AGENDA} aria-label={`Agenda. Aujourd'hui : ${full}`} aria-current={active ? 'page' : undefined} title={`Agenda, ${full}`}
      style={{ '--tile': moduleColorVar('appointment') } as CSSProperties}
      className={`${box} transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
        active ? 'bg-(--tile) shadow-md' : 'bg-shell-tile hover:bg-shell-tile-hover'}`}>
      <span className="text-xl leading-none font-semibold">{day}</span>
      <span className="mt-0.5 text-[11.5px] leading-none">{month}</span>
      <span className="mt-1 text-[11.5px] leading-none">Agenda</span>
    </Link>
  )
}
