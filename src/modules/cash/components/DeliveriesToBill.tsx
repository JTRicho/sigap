import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useDeliveriesToBill } from '../hooks/useCash'
import { deliveryProblem, deliveryTotal, extraBabies } from './deliveryBilling'
import { formatFcfa } from './money'

const MODE_LABELS: Record<string, string> = {
  VAGINAL: 'voie basse',
  ASSISTED: 'voie basse assistée',
}

/**
 * Forfaits d'accouchement à facturer : naissances par voie basse dont le forfait n'est pas encore facturé.
 * Les mères déjà sorties sans payer viennent en tête (à relancer).
 */
export function DeliveriesToBill({ facilityId }: { facilityId: string }) {
  const toBill = useDeliveriesToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="forfaits-accouchement">
      <h2 id="forfaits-accouchement" className="mb-2 font-semibold text-(--mod)">Forfaits d’accouchement à facturer</h2>
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucun forfait à facturer.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Accouchement</th>
              <th className="py-1.5 pr-3 font-medium">Patiente</th>
              <th className="py-1.5 pr-3 font-medium">Forfait</th>
              <th className="py-1.5 pr-3 text-right font-medium" title="Patient assuré : sa part est calculée à l’écran de facturation">Tarif non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => (
              <tr key={t.delivery_id}>
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{t.delivery_number}</span>
                  <span className="block text-xs text-slate-600">
                    {MODE_LABELS[t.delivery_mode] ?? t.delivery_mode}
                    {t.delivered_at ? ` · accouchée le ${formatDayTime(t.delivered_at)}` : ''}
                  </span>
                  {t.discharge_destination === 'DECEASED' ? (
                    <span className="block text-xs font-semibold text-red-800">Mère décédée : voir avec la direction avant de solliciter la famille</span>
                  ) : t.discharged_at ? (
                    <span className="block text-xs font-semibold text-amber-900">Sortie le {formatDayTime(t.discharged_at)} sans avoir réglé</span>
                  ) : null}
                </td>
                <td className="py-1.5 pr-3">
                  {t.patient_name}
                  <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                </td>
                <td className="py-1.5 pr-3">
                  {t.service_name ?? 'Aucun forfait au catalogue'}
                  {extraBabies(t) > 0 && (
                    <span className="block text-xs text-slate-600">
                      + {extraBabies(t)} supplément{extraBabies(t) > 1 ? 's' : ''} enfant en plus : {extraBabies(t) + 1} enfants nés
                    </span>
                  )}
                </td>
                <td className="py-1.5 pr-3 text-right font-mono">
                  {deliveryTotal(t) === null ? '—' : formatFcfa(deliveryTotal(t) ?? 0)}
                </td>
                <td className="py-1.5 text-right">
                  {deliveryProblem(t) === null ? (
                    <Link
                      to={`/caisse/facturer?patient=${t.patient_id}&accouchement=${t.delivery_id}`}
                      className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95"
                    >
                      Facturer<span className="sr-only"> {t.delivery_number}</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-700">{deliveryProblem(t)} : prévenir le directeur financier</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
