import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useVisitComplements } from '../hooks/useCash'
import { formatFcfa } from './money'

/** Patients déjà payés puis réorientés vers une consultation plus chère. Rien à faire : rien d'affiché. */
export function VisitComplementsToBill({ facilityId }: { facilityId: string }) {
  const toBill = useVisitComplements(facilityId)
  const list = toBill.data ?? []
  if (toBill.isPending || (!toBill.isError && list.length === 0)) return null
  return (
    <section aria-labelledby="complements-a-encaisser">
      <h2 id="complements-a-encaisser" className="mb-2 font-semibold text-(--mod)">Compléments à encaisser (patients réorientés)</h2>
      {toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Réorienté le</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">Nouvelle consultation</th>
              <th className="py-1.5 pr-3 text-right font-medium">Complément</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => (
              <tr key={t.encounter_id} className="align-top">
                <td className="py-1.5 pr-3">{formatDayTime(t.changed_at)}</td>
                <td className="py-1.5 pr-3">
                  {t.patient_name}
                  <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                </td>
                <td className="py-1.5 pr-3">{t.visit_type_name}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(t.amount)}</td>
                <td className="py-1.5 text-right">
                  <Link to={`/caisse/facturer?patient=${t.patient_id}&complement=${t.encounter_id}`}
                    className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95">
                    Encaisser<span className="sr-only"> le complément de {t.patient_name}</span>
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
