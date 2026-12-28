import { useCallback, useEffect, useState } from 'react'
import { Link, useBlocker, useParams, useSearchParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { isCleared } from '@/modules/laboratory/components/labDisplay'
import { paymentDisplay } from '../components/imagingDisplay'
import { ItemCard } from '../components/ItemCard'
import { OrderStatusBadge } from '../components/OrderStatusBadge'
import { imagingOrderPath, imagingReportPath } from '../components/imagingPaths'
import { ScheduleSection } from '../components/ScheduleSection'
import { SeenPanel } from '../components/SeenPanel'
import { itemsToRead } from '../components/seenRules'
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

/**
 * Détail d'une demande de radiologie. Prescripteur : examens, paiement, comptes rendus validés,
 * annulation avant toute réalisation. Radiologie : rendez-vous, réalisation, compte rendu.
 */
export function ImagingOrderPage() {
  const { orderId = '' } = useParams()
  const [params] = useSearchParams()
  const { data: order, isPending, isError, error, isFetching, refetch } = useImagingOrder(orderId)
  const billing = useImagingBilling(orderId, order != null)
  const canRequest = useCan('imaging.request')
  const canPerform = useCan('imaging.perform')
  const [cancelling, setCancelling] = useState(false)
  // Comptes rendus et images pas encore enregistrés : on prévient avant de quitter la page ou de fermer l'onglet.
  const [unsaved, setUnsaved] = useState<string[]>([])
  const onDirty = useCallback((id: string, dirty: boolean) => {
    setUnsaved((ids) => (ids.includes(id) === dirty ? ids : dirty ? [...ids, id] : ids.filter((x) => x !== id)))
  }, [])
  const hasUnsaved = unsaved.length > 0
  const blocker = useBlocker(hasUnsaved)
  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])
  const patientQuery = usePatient(order?.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const backTo = safeReturn(params.get('retour'), order ? `/patients/${order.patient_id}` : '/patients')
  // Tant que l'état du paiement n'est pas connu, on ne propose pas l'annulation.
  const billed = !billing.isSuccess || (billing.data.status !== 'NOT_BILLED' && billing.data.status !== 'DEFERRED')
  // Pas d'annulation sans savoir de quel patient il s'agit.
  const canCancel = patient !== undefined && order?.status === 'REQUESTED' && (canRequest || canPerform)
  const payment = order && billing.data ? paymentDisplay(billing.data.status, order.items) : undefined
  const hasPending = order?.items.some((i) => i.status === 'PENDING') ?? false
  const patientLine = patient ? `${patientFullName(patient)}, ${patient.patient_number}, ${patientSexAge(patient)}` : ''
  const payable = order?.priority === 'URGENT' || isCleared(billing.data?.status)
  const waitingReason = billing.isPending ? 'Vérification du paiement…'
    : billing.isError ? 'Paiement impossible à vérifier : rechargez la page.'
      : billing.data.status === 'WAIVER_PENDING' ? 'Dispense de paiement demandée : attendez la réponse du responsable.'
        : 'Pas encore payé : le patient passe d’abord à la caisse.'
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
          {blocker.state === 'blocked' && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title" className="max-w-md space-y-3 rounded-sm bg-white p-5"
                onKeyDown={(e) => { if (e.key === 'Escape') blocker.reset() }}>
                <p id="unsaved-title" className="font-semibold text-slate-900">{unsaved.some((x) => !x.endsWith(':files'))
                  ? `Le compte rendu n’est pas enregistré${unsaved.some((x) => x.endsWith(':files')) ? ' et des fichiers choisis ne sont pas encore joints' : ''}. Si vous quittez, votre texte sera perdu.`
                  : 'Les fichiers choisis ne sont pas encore tous joints au dossier. Si vous quittez, l’envoi s’arrête.'}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="module" autoFocus onClick={() => blocker.reset()}>{unsaved.some((x) => !x.endsWith(':files')) ? 'Rester et enregistrer' : 'Rester sur la page'}</Button>
                  <Button variant="outline" onClick={() => blocker.proceed()}>{unsaved.some((x) => !x.endsWith(':files')) ? 'Quitter sans enregistrer' : 'Quitter sans joindre'}</Button>
                </div>
              </div>
            </div>
          )}
          {isError && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-red-800">
              Demande non actualisée, elle a peut-être changé : {error.message}
              <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>Réessayer</Button>
            </p>
          )}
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
            {order.status !== 'CANCELLED' && itemsToRead(order.items).length > 0 && (
              <Link to={imagingReportPath(order.id, imagingOrderPath(order.id, backTo))} className="text-sm underline">Imprimer le compte rendu</Link>
            )}
          </div>
          <dl className="grid grid-cols-[12rem_1fr] gap-y-1 text-sm">
            <dt className="text-slate-600">Demandée le</dt>
            <dd>{formatFullDayTime(order.requested_at)}{order.prescriber_name ? ` par ${order.prescriber_name}` : ''}</dd>
            {order.external_contact && (<><dt className="text-slate-600">Téléphone du prescripteur</dt><dd>{order.external_contact}</dd></>)}
            <dt className="text-slate-600">Motif</dt>
            <dd className="whitespace-pre-line">{order.clinical_info}</dd>
            {order.scheduled_at && !(canPerform && hasPending) && (
              <><dt className="text-slate-600">Rendez-vous</dt>
                <dd>{formatFullDayTime(order.scheduled_at)}{order.schedule_note ? ` : ${order.schedule_note}` : ''}</dd></>
            )}
            {order.status === 'CANCELLED' ? (
              <><dt className="text-slate-600">Annulée le</dt>
                <dd>{order.cancelled_at ? formatFullDayTime(order.cancelled_at) : ''} : {order.cancel_reason}</dd></>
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

          {canPerform && patient && order.status !== 'CANCELLED' && hasPending && (
            <ScheduleSection orderId={order.id} updatedAt={order.updated_at} scheduledAt={order.scheduled_at} note={order.schedule_note} />
          )}

          <section aria-labelledby="imaging-items">
            <h3 id="imaging-items" className="mb-1 font-semibold text-(--mod)">Examens demandés</h3>
            <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
              {order.items.map((i) => (
                <ItemCard key={i.id} item={i} patientId={order.patient_id} facilityId={order.facility_id} patientLine={patientLine}
                  clinicalInfo={order.clinical_info} onDirty={onDirty} payable={payable} waitingReason={waitingReason}
                  // Aucun geste sur l'examen sans savoir de quel patient il s'agit.
                  active={order.status !== 'CANCELLED' && patient !== undefined} />
              ))}
            </ul>
          </section>

          {patient && <SeenPanel key={order.id} order={order} />}

          {hasPending && order.status !== 'CANCELLED' && toPay && (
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
