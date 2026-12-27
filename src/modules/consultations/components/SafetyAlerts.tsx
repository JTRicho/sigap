import type { SafetyAlert } from '../types'

const LOOK: Record<SafetyAlert['severity'], { title: string; className: string }> = {
  STRONG: { title: 'Contre-indiqué ou déconseillé', className: 'border-red-700 bg-red-50 text-red-900' },
  CAUTION: { title: 'Précaution', className: 'border-amber-500 bg-amber-50 text-amber-950' },
  UNKNOWN: { title: 'Non vérifié', className: 'border-slate-400 bg-slate-50 text-slate-800' },
}

/** Alertes du contrôle de l'ordonnance ; le niveau est écrit, pas seulement en couleur. */
export function SafetyAlerts({ alerts }: { alerts: SafetyAlert[] }) {
  if (alerts.length === 0) return null
  return (
    <ul className="space-y-1">
      {alerts.map((a, i) => (
        <li key={`${a.rule}-${i}`} className={`rounded-sm border-l-4 px-3 py-2 text-sm ${LOOK[a.severity].className}`}>
          <span className="font-semibold">{LOOK[a.severity].title} : </span>{a.message}
          {a.source && <span className="block text-xs opacity-80">Source : {a.source}</span>}
        </li>
      ))}
    </ul>
  )
}
