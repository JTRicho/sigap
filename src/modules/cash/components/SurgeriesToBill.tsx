import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useSurgeriesToBill } from '../hooks/useCash'
import { formatFcfa } from './money'

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'programmée',
  IN_PROGRESS: 'en cours',
  COMPLETED: 'réalisée',
  CLOSED: 'réalisée',
}

/** Forfaits du bloc à facturer : interventions programmées dont le forfait n'est pas encore facturé. */
export function SurgeriesToBill({ facilityId }: { facilityId: string }) {
  const toBill = useSurgeriesToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="forfaits-bloc">
      <h2 id="forfaits-bloc" className="mb-2 font-semibold text-(--mod)">Forfaits du bloc à facturer</h2>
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
              <th className="py-1.5 pr-3 font-medium">Intervention</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">Forfait</th>
              <th className="py-1.5 pr-3 text-right font-medium" title="Patient assuré : sa part est calculée à l’écran de facturation">Tarif non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => (
              <tr key={t.surgery_id}>
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{t.surgery_number}</span>
                  <span className="block text-xs text-slate-600">
                    {t.interrupted ? 'interrompue' : (STATUS_LABELS[t.status] ?? t.status)}
                    {t.planned_start_at ? ` · prévue le ${formatDayTime(t.planned_start_at)}` : ''}
                  </span>
                </td>
                <td className="py-1.5 pr-3">
                  {t.patient_name}
                  <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                </td>
                <td className="py-1.5 pr-3">{t.service_name ?? 'Aucun forfait au catalogue'}</td>
                <td className="py-1.5 pr-3 text-right font-mono">
                  {t.unit_price === null ? '—' : formatFcfa(Math.round((t.unit_price * (100 + (t.tax_rate ?? 0))) / 100))}
                </td>
                <td className="py-1.5 text-right">
                  {t.service_active ? (
                    <Link
                      to={`/caisse/facturer?patient=${t.patient_id}&intervention=${t.surgery_id}`}
                      className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95"
                    >
                      Facturer<span className="sr-only"> {t.surgery_number}</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-700">
                      {t.service_id === null ? 'Forfait absent du catalogue' : 'Forfait désactivé au catalogue'} : prévenir le directeur financier
                    </span>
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
