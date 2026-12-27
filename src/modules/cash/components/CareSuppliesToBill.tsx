import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useCareSuppliesToBill } from '../hooks/useCareSupplies'
import { formatFcfa } from './money'

/**
 * Articles de soins à encaisser (registre n°102) : demandes à la pharmacie faites pour un patient,
 * validées par le pharmacien, dont des articles chiffrés ne sont pas encore payés. Urgentes d'abord.
 */
export function CareSuppliesToBill({ facilityId }: { facilityId: string }) {
  const toBill = useCareSuppliesToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="articles-a-encaisser">
      <h2 id="articles-a-encaisser" className="mb-2 font-semibold text-(--mod)">Articles de soins à encaisser</h2>
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucun article de soins à encaisser. Les articles apparaissent ici une fois la demande validée par le pharmacien.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Demande</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">Articles</th>
              <th className="py-1.5 pr-3 text-right font-medium">Prix non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => (
              <tr key={t.request_id} className="align-top">
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{t.request_number}</span>
                  {t.priority === 'URGENT' && (
                    <span className="ml-1.5 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>
                  )}
                  <span className="block text-xs text-slate-600">{formatDayTime(t.requested_at)}</span>
                </td>
                <td className="py-1.5 pr-3">
                  {t.patient_name}
                  <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                </td>
                <td className="py-1.5 pr-3">
                  {t.item_count - t.unpriced_count} article{t.item_count - t.unpriced_count > 1 ? 's' : ''}
                  {t.unpriced_count > 0 && <span className="block text-xs text-slate-600">{t.unpriced_count} sans prix, non facturé{t.unpriced_count > 1 ? 's' : ''}</span>}
                </td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(t.priced_total)}</td>
                <td className="py-1.5 text-right">
                  <Link to={`/caisse/articles/${t.request_id}`}
                    className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95">
                    Encaisser<span className="sr-only"> {t.request_number}</span>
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
