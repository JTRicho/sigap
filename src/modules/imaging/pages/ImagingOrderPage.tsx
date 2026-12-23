import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { ITEM_STATUS_LABELS, examLabel, paymentDisplay } from '../components/imagingDisplay'
import { OrderStatusBadge } from '../components/OrderStatusBadge'
import { useCancelImagingOrder, useImagingBilling, useImagingOrder } from '../hooks/useImaging'
import type { ImagingOrderStatus, ImagingPriority } from '../types'

function CancelForm({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const cancel = useCancelImagingOrder()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form className="space-y-2 rounded-sm border border-slate-200 p-3" noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (reason.trim() === '') return setError('Indiquez pourquoi la demande est annulée.')
        setError(null)
        cancel.mutateAsync({ orderId, reason }).then(onDone, () => undefined)
      }}>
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

/** Détail d'une demande de radiologie : examens, paiement, rendez-vous, annulation avant toute réalisation. */
export function ImagingOrderPage() {
  const { orderId = '' } = useParams()
  const [params] = useSearchParams()
  const { data: order, isPending, isError, error } = useImagingOrder(orderId)
  const billing = useImagingBilling(orderId, order != null)
  const canRequest = useCan('imaging.request')
  const canPerform = useCan('imaging.perform')
  const [cancelling, setCancelling] = useState(false)
  const patientQuery = usePatient(order?.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const backTo = safeReturn(params.get('retour'), order ? `/patients/${order.patient_id}` : '/patients')
  // Tant que l'état du paiement n'est pas connu, on ne propose pas l'annulation.
  const billed = !billing.isSuccess || billing.data.status !== 'NOT_BILLED'
  // Pas d'annulation sans savoir de quel patient il s'agit.
  const canCancel = patient !== undefined && order?.status === 'REQUESTED' && (canRequest || canPerform)
  const payment = order && billing.data ? paymentDisplay(billing.data.status, order.items) : undefined
  const toPay = payment?.toPay ?? false

  return (
    <ModulePage color="imaging" title={order ? `Demande ${order.order_number}` : 'Demande de radiologie'} icon="scan">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !order ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !order ? (
        <p className="text-slate-700">Cette demande de radiologie est introuvable.</p>
      ) : (
        <div className="max-w-4xl space-y-4">
          {!patient && (patientQuery.isPending
            ? <p className="text-slate-600">Chargement du patient…</p>
            : <p role="alert" className="text-red-800">Impossible d’afficher le nom du patient : rechargez la page avant de continuer.</p>)}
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
            <OrderStatusBadge status={order.status as ImagingOrderStatus} />
            <PriorityBadge priority={order.priority as ImagingPriority} />
            <Link to={backTo} className="ml-auto text-sm underline">Retour</Link>
          </div>
          <dl className="grid grid-cols-[12rem_1fr] gap-y-1 text-sm">
            <dt className="text-slate-600">Demandée le</dt>
            <dd>{formatDayTime(order.requested_at)}{order.prescriber_name ? ` par ${order.prescriber_name}` : ''}</dd>
            {order.external_contact && (<><dt className="text-slate-600">Téléphone du prescripteur</dt><dd>{order.external_contact}</dd></>)}
            <dt className="text-slate-600">Motif</dt>
            <dd className="whitespace-pre-line">{order.clinical_info}</dd>
            {order.scheduled_at && (
              <><dt className="text-slate-600">Rendez-vous</dt>
                <dd>{formatDayTime(order.scheduled_at)}{order.schedule_note ? ` : ${order.schedule_note}` : ''}</dd></>
            )}
            {order.status === 'CANCELLED' ? (
              <><dt className="text-slate-600">Annulée le</dt>
                <dd>{order.cancelled_at ? formatDayTime(order.cancelled_at) : ''} : {order.cancel_reason}</dd></>
            ) : (
              <><dt className="text-slate-600">Paiement</dt>
                <dd>
                  {billing.isPending ? '…' : billing.isError ? <span className="text-red-800">{billing.error.message}</span> : (
                    <span className={toPay ? 'font-semibold text-amber-900' : ''}>
                      {payment?.label}{billing.data.invoice_number ? ` (facture ${billing.data.invoice_number})` : ''}
                    </span>
                  )}
                </dd></>
            )}
          </dl>

          <section aria-labelledby="imaging-items">
            <h3 id="imaging-items" className="mb-1 font-semibold text-(--mod)">Examens demandés</h3>
            <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200 text-sm">
              {order.items.map((i) => (
                <li key={i.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{examLabel(i.exam_name, i.side)}</span>
                    {i.uses_contrast && <span className="text-xs text-slate-700">avec produit de contraste</span>}
                    {order.status !== 'CANCELLED' && <span className="ml-auto text-slate-700">{ITEM_STATUS_LABELS[i.status]}</span>}
                  </div>
                  {i.status === 'PENDING' && order.status !== 'CANCELLED' && i.preparation && (
                    <p className="text-xs text-slate-600">À dire au patient : {i.preparation}</p>
                  )}
                  {i.not_done_reason && <p className="text-xs text-slate-700">Motif : {i.not_done_reason}</p>}
                </li>
              ))}
            </ul>
          </section>

          {order.items.some((i) => i.status === 'PENDING') && order.status !== 'CANCELLED' && toPay && (
            <p className="text-sm text-slate-700">
              {order.priority === 'URGENT'
                ? 'Demande urgente : la radiologie peut réaliser l’examen tout de suite, le patient règle ensuite à la caisse.'
                : 'Le patient passe d’abord à la caisse, puis en radiologie.'}
            </p>
          )}
          {canCancel && (cancelling ? (
            <CancelForm orderId={order.id} onDone={() => setCancelling(false)} />
          ) : billed ? (
            billing.isSuccess && (
              <p className="text-xs text-slate-600">Demande facturée : pour l’annuler, le directeur financier doit d’abord annuler la facture.</p>
            )
          ) : (
            <Button variant="outline" onClick={() => setCancelling(true)}>Annuler la demande</Button>
          ))}
        </div>
      )}
    </ModulePage>
  )
}
