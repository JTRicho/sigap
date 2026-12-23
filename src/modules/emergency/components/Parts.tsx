import { LEVEL_COLORS, LEVEL_TONES } from './emergencyDisplay'

/** Pastille de tri : couleur et nom du niveau. */
export function LevelBadge({ level, name }: { level: number | null; name?: string | null }) {
  const n = level ?? 0
  return (
    <span className={`inline-block rounded-sm px-2 py-0.5 text-xs font-bold whitespace-nowrap ${LEVEL_TONES[n]}`}>
      {n === 0 ? 'Pas encore trié' : `${LEVEL_COLORS[n]} · ${name ?? `niveau ${n}`}`}
    </span>
  )
}

export function UnknownBadge() {
  return <span className="rounded-sm bg-slate-800 px-1.5 py-0.5 text-xs font-semibold text-white">Identité à compléter</span>
}
