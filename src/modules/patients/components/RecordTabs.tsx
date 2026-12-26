import { Link } from 'react-router'
import { RECORD_TABS, type RecordTab } from './tabs'

/** Onglets du dossier ; l'onglet ouvert est dans l'adresse (retour arrière et liens possibles). */
export function RecordTabs({ patientId, current }: { patientId: string; current: RecordTab }) {
  return (
    <nav aria-label="Rubriques du dossier" className="flex flex-wrap gap-x-1 border-b border-slate-200">
      {RECORD_TABS.map((t) => (
        <Link
          key={t.key}
          to={`/patients/${patientId}?onglet=${t.key}`}
          aria-current={t.key === current ? 'page' : undefined}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-(--mod) ${
            t.key === current ? 'border-(--mod) text-(--mod)' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
