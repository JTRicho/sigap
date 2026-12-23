import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatAge, formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { ITEM_STATUS_LABELS, examLabel, paymentDisplay } from '../components/imagingDisplay'
import { imagingOrderPath } from '../components/imagingPaths'
import { useImagingWorklist } from '../hooks/useImaging'

/** Accueil de la radiologie : demandes en cours et terminées aujourd'hui, urgentes d'abord. */
export function ImagingHomePage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = useImagingWorklist(user?.facilityId ?? '')
  const rows = data ?? []
  return (
    <ModulePage color="imaging" title="Radiologie" icon="scan">
      <div className="space-y-3">
        <p className="text-sm text-slate-700">
          Demandes en cours et terminées aujourd’hui, les urgentes d’abord. Pour demander un examen, ouvrez le dossier
          du patient puis l’encadré « Radiologie ».
        </p>
        {isError && data && (
          <p role="alert" className="text-sm text-red-800">Liste non actualisée : {error.message}</p>
        )}
        {!user?.facilityId ? (
          <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
        ) : isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : isError && !data ? (
          <p role="alert" className="text-red-800">{error.message}</p>
        ) : rows.length === 0 ? (
          <p className="text-slate-600">Aucune demande en cours.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Demande</th>
                <th className="py-1.5 pr-3 font-medium">Patient</th>
                <th className="py-1.5 pr-3 font-medium">Examens</th>
                <th className="py-1.5 font-medium">Paiement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const payment = paymentDisplay(r.payment, r.items)
                return (
                <tr key={r.imaging_order_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link to={imagingOrderPath(r.imaging_order_id, '/radiologie')} className="font-mono text-(--mod) underline">{r.order_number}</Link>{' '}
                    <PriorityBadge priority={r.priority} />
                    <span className="block text-xs text-slate-600">{formatDayTime(r.requested_at)}{r.prescriber_name ? ` · ${r.prescriber_name}` : ''}</span>
                    {r.scheduled_at && <span className="block text-xs font-semibold text-slate-800">Rendez-vous : {formatDayTime(r.scheduled_at)}</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.patient_name}<span className="block font-mono text-xs text-slate-600">{r.patient_number}</span>
                    <span className="block text-xs text-slate-600">
                      {[r.patient_gender === 'F' ? 'F' : r.patient_gender === 'M' ? 'H' : '', r.patient_birth_date ? formatAge(r.patient_birth_date) : ''].filter(Boolean).join(', ')}
                    </span></td>
                  <td className="py-1.5 pr-3">
                    <ul>
                      {r.items.map((i) => (
                        <li key={i.id}>{examLabel(i.name, i.side)} <span className="text-xs text-slate-600">({ITEM_STATUS_LABELS[i.status].toLowerCase()})</span></li>
                      ))}
                    </ul>
                  </td>
                  <td className={`py-1.5 ${payment.toPay ? 'font-semibold text-amber-900' : 'text-slate-700'}`}>{payment.label}</td>
                </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
