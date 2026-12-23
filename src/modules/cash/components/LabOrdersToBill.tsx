import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useLabOrdersToBill } from '../hooks/useCash'
import { formatFcfa } from './money'

/**
 * Examens à encaisser : demandes d'examens sans facture, urgentes d'abord.
 * Le caissier voit les examens et leur prix, jamais les renseignements cliniques ni les résultats.
 */
export function LabOrdersToBill({ facilityId }: { facilityId: string }) {
  const toBill = useLabOrdersToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="examens-a-encaisser">
      <h2 id="examens-a-encaisser" className="font-semibold text-(--mod)">Examens de laboratoire à encaisser</h2>
      <p className="mb-2 text-sm text-slate-600">Patient assuré : il paie seulement sa part, affichée en cliquant sur « Encaisser ».</p>
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucun examen à encaisser.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Demande</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">Examens</th>
              <th className="py-1.5 pr-3 text-right font-medium">Prix non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => {
              const inactive = t.items.some((i) => !i.service_active)
              const total = t.items.reduce((sum, i) => sum + Math.round((i.unit_price * (100 + i.tax_rate)) / 100), 0)
              return (
                <tr key={t.lab_order_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{t.order_number}</span>
                    {t.priority === 'URGENT' && (
                      <span className="ml-1.5 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>
                    )}
                    <span className="block text-xs text-slate-600">
                      {formatDayTime(t.requested_at)}{t.prescriber_name ? ` · ${t.prescriber_name}` : ''}
                    </span>
                    {t.status !== 'REQUESTED' && (
                      <span className="block text-xs font-semibold text-amber-900">Déjà prélevé en urgence : reste à régler</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3">
                    {t.patient_name}
                    <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                  </td>
                  <td className="py-1.5 pr-3">{t.items.map((i) => i.name).join(', ')}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(total)}</td>
                  <td className="py-1.5 text-right">
                    {inactive ? (
                      <span className="text-xs text-slate-700">Examen désactivé au catalogue : prévenir le directeur financier</span>
                    ) : (
                      <Link
                        to={`/caisse/facturer?patient=${t.patient_id}&examens=${t.lab_order_id}`}
                        className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95"
                      >
                        Encaisser<span className="sr-only"> {t.order_number}</span>
                      </Link>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
