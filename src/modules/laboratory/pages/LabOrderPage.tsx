import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { BILLING_LABELS, ITEM_STATUS_LABELS } from '../components/labDisplay'
import { safeReturn } from '../components/labPaths'
import { OrderStatusBadge, PriorityBadge } from '../components/Parts'
import { TextAreaField } from '../components/TextAreaField'
import { useCancelLabOrder, useLabOrder, useLabOrderBilling } from '../hooks/useLab'
import type { LabOrder, LabOrderStatus, LabPriority } from '../types'

function CancelForm({ order, onDone }: { order: LabOrder; onDone: () => void }) {
  const cancel = useCancelLabOrder()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      className="space-y-2 rounded-sm border border-slate-200 p-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (reason.trim() === '') return setError('Indiquez pourquoi la demande est annulée.')
        setError(null)
        cancel.mutateAsync({ orderId: order.id, reason }).then(onDone, () => undefined)
      }}
    >
      <TextAreaField label="Motif de l’annulation" maxLength={500} rows={2} value={reason}
        disabled={cancel.isPending} onChange={(e) => setReason(e.target.value)} />
      {(error ?? cancel.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? cancel.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={cancel.isPending}>{cancel.isPending ? 'Annulation…' : 'Confirmer l’annulation'}</Button>
        {!cancel.isPending && <Button variant="outline" onClick={onDone}>Garder la demande</Button>}
      </div>
    </form>
  )
}

/** Détail d'une demande d'examens : examens, état, paiement ; annulation avant prélèvement. */
export function LabOrderPage() {
  const { orderId = '' } = useParams()
  const [params] = useSearchParams()
  const { data: order, isPending, isError, error } = useLabOrder(orderId)
  const billing = useLabOrderBilling(orderId, order !== undefined && order !== null)
  const canRequest = useCan('lab.request')
  const canCollect = useCan('lab.collect')
  const canCancel = canRequest || canCollect
  const patient = usePatient(order?.patient_id ?? '').data?.patient
  const [cancelling, setCancelling] = useState(false)
  const backTo = safeReturn(params.get('retour'), order ? `/patients/${order.patient_id}` : '/patients')
  // Annulation possible avant tout prélèvement et tant que rien n'est facturé (sinon : la caisse d'abord).
  const cancellable = order?.status === 'REQUESTED' && order.items.every((i) => i.status === 'PENDING')
  // Tant que l'état du paiement n'est pas connu, on ne propose pas l'annulation.
  const billed = !billing.isSuccess || billing.data.status !== 'NOT_BILLED'

  return (
    <ModulePage color="lab" title={order ? `Demande d’examens ${order.order_number}` : 'Demande d’examens'} icon="flask">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !order ? (
        <p className="text-slate-700">Cette demande d’examens est introuvable.</p>
      ) : (
        <div className="max-w-3xl space-y-4">
          {patient && (
            <div>
              <h2 className="text-2xl font-light text-(--mod)">
                <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
              </h2>
              <p className="text-sm text-slate-700">
                <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status as LabOrderStatus} />
            <PriorityBadge priority={order.priority as LabPriority} />
            <Link to={backTo} className="ml-auto text-sm underline">Retour</Link>
          </div>
          <dl className="grid grid-cols-[12rem_1fr] gap-y-1 text-sm">
            <dt className="text-slate-600">Demandée le</dt>
            <dd>{formatDayTime(order.requested_at)}{order.prescriber_name ? ` par ${order.prescriber_name}` : ''}</dd>
            {order.clinical_info && (<><dt className="text-slate-600">Renseignements cliniques</dt><dd className="whitespace-pre-line">{order.clinical_info}</dd></>)}
            {order.status !== 'CANCELLED' && (
              <>
                <dt className="text-slate-600">Paiement</dt>
                <dd>
                  {billing.isPending ? '…' : billing.isError ? <span className="text-red-800">{billing.error.message}</span>
                    : (
                      <span className={billing.data.status === 'NOT_BILLED' || billing.data.status === 'DUE' ? 'font-semibold text-amber-900' : ''}>
                        {BILLING_LABELS[billing.data.status]}
                        {billing.data.invoice_number ? ` (facture ${billing.data.invoice_number})` : ''}
                      </span>
                    )}
                </dd>
              </>
            )}
            {order.status === 'CANCELLED' && (
              <>
                <dt className="text-slate-600">Annulée le</dt>
                <dd>{order.cancelled_at ? formatDayTime(order.cancelled_at) : ''} : {order.cancel_reason}</dd>
              </>
            )}
          </dl>

          <section aria-labelledby="lab-items">
            <h3 id="lab-items" className="mb-1 font-semibold text-(--mod)">Examens demandés</h3>
            <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200 text-sm">
              {order.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                  <span className="flex-1">{i.test_name}</span>
                  <span className="text-slate-700">{order.status === 'CANCELLED' ? '—' : ITEM_STATUS_LABELS[i.status]}</span>
                  {i.status === 'NOT_DONE' && i.not_done_reason && <span className="w-full text-xs text-slate-600">{i.not_done_reason}</span>}
                </li>
              ))}
            </ul>
            {order.status !== 'CANCELLED' && (
              <p className="mt-1 text-xs text-slate-600">Les résultats s’afficheront ici dès que le laboratoire les aura validés.</p>
            )}
          </section>

          {canCancel && cancellable && (
            billing.isPending ? null : billed ? (
              <p className="text-sm text-slate-700">
                Pour annuler cette demande, la facture doit d’abord être annulée par le directeur financier.
              </p>
            ) : cancelling ? (
              <CancelForm order={order} onDone={() => setCancelling(false)} />
            ) : (
              <Button variant="outline" onClick={() => setCancelling(true)}>Annuler la demande</Button>
            )
          )}
        </div>
      )}
    </ModulePage>
  )
}
