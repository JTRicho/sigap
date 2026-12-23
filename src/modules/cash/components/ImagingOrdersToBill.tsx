import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useImagingOrdersToBill } from '../hooks/useCash'
import { formatFcfa } from './money'

/**
 * Examens de radiologie à encaisser : demandes sans facture, urgentes d'abord.
 * Le caissier voit les examens et leur prix, jamais le motif ni les comptes rendus.
 */
export function ImagingOrdersToBill({ facilityId }: { facilityId: string }) {
  const toBill = useImagingOrdersToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="radiologie-a-encaisser">
      <h2 id="radiologie-a-encaisser" className="mb-2 font-semibold text-(--mod)">Examens de radiologie à encaisser</h2>
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucun examen de radiologie à encaisser.</p>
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
              const total = t.items.reduce((sum, i) => sum + Math.round((i.unit_price * i.quantity * (100 + i.tax_rate)) / 100), 0)
              return (
                <tr key={t.imaging_order_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{t.order_number}</span>
                    {t.priority === 'URGENT' && (
                      <span className="ml-1.5 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>
                    )}
                    <span className="block text-xs text-slate-600">
                      {formatDayTime(t.requested_at)}{t.prescriber_name ? ` · ${t.prescriber_name}` : ''}
                    </span>
                    {t.status !== 'REQUESTED' && (
                      <span className="block text-xs font-semibold text-amber-900">Prise en charge commencée en radiologie : reste à régler</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3">
                    {t.patient_name}
                    <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                  </td>
                  <td className="py-1.5 pr-3">{t.items.map((i) => (i.quantity > 1 ? `${i.name} (deux côtés)` : i.name)).join(', ')}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(total)}</td>
                  <td className="py-1.5 text-right">
                    {t.items.some((i) => !i.service_active) ? (
                      <span className="text-xs text-slate-700">Examen désactivé au catalogue : prévenir le directeur financier</span>
                    ) : (
                      <Link to={`/caisse/facturer?patient=${t.patient_id}&radiologie=${t.imaging_order_id}`}
                        className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95">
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
