import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { CollectSection } from '../components/CollectSection'
import { ItemCard, type LabPatientInfo } from '../components/ItemCard'
import { isCleared, paymentDisplay } from '../components/labDisplay'
import { labReportPath, safeReturn } from '../components/labPaths'
import { isCritical } from '../components/labResults'
import { OrderStatusBadge, PriorityBadge } from '../components/Parts'
import { SamplesSection } from '../components/SamplesSection'
import { HandoverSection } from '../components/HandoverSection'
import { SeenPanel } from '../components/SeenPanel'
import { TextAreaField } from '../components/TextAreaField'
import { useCancelLabOrder, useLabOrderBilling, useOrderDetail } from '../hooks/useLab'
import type { LabOrderRow, LabOrderStatus, LabPriority } from '../types'

function CancelForm({ order, onDone }: { order: LabOrderRow; onDone: () => void }) {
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

/**
 * Détail d'une demande d'examens. Prescripteur : examens, paiement, résultats validés, annulation
 * avant prélèvement. Laboratoire : prélèvement, refus d'un tube, saisie, validation, correction.
 */
export function LabOrderPage() {
  const { orderId = '' } = useParams()
  const [params] = useSearchParams()
  const { data, isPending, isError, error } = useOrderDetail(orderId)
  const order = data?.order
  const billing = useLabOrderBilling(orderId, order !== undefined)
  const canRequest = useCan('lab.request')
  const canCollect = useCan('lab.collect')
  const canCancel = canRequest || canCollect
  const [cancelling, setCancelling] = useState(false)
  const patient = usePatient(order?.patient_id ?? '').data?.patient
  const backTo = safeReturn(params.get('retour'), order ? `/patients/${order.patient_id}` : '/patients')
  const items = data?.items ?? []
  const cancellable = order?.status === 'REQUESTED' && items.every((i) => i.status === 'PENDING')
  const payment = billing.isSuccess
    ? paymentDisplay(billing.data.status, items.length > 0 && items.every((i) => i.status === 'NOT_DONE')) : undefined
  // Tant que l'état du paiement n'est pas connu, on ne propose ni l'annulation ni le prélèvement.
  const billed = !billing.isSuccess || (billing.data.status !== 'NOT_BILLED' && billing.data.status !== 'DEFERRED')
  const paid = billing.isSuccess && isCleared(billing.data.status)
  const active = order !== undefined && order.status !== 'CANCELLED'
  const patientInfo: LabPatientInfo = {
    name: patient ? patientFullName(patient) : '…',
    number: patient?.patient_number ?? '',
    sexAge: patient ? patientSexAge(patient) : '',
    gender: patient?.gender ?? null,
    birthDate: patient?.birth_date ?? null,
    // Ordonnance extérieure : le médecin extérieur (son téléphone s'il est connu), à défaut le patient.
    prescriberName: order?.external_prescriber
      ? `${order.external_prescriber}${order.external_contact ? ` au ${order.external_contact}` : ''}, ou à défaut le patient${patient?.phone ? ` au ${patient.phone}` : ''},`
      : (data?.prescriber_name ?? null),
    callName: order?.external_prescriber ?? data?.prescriber_name ?? '',
  }
  const sampleTimes = new Map((data?.samples ?? []).map((s) => [s.id, s.collected_at]))
  const criticalTests = items.filter((i) => i.status === 'VALIDATED'
    && i.results.some((r) => r.version === i.version && isCritical(r.flag))).map((i) => i.test.name)
  // Le patient reste dans le bandeau pendant la saisie : pas de résultat sur le mauvais dossier.
  const title = order ? `Demande ${order.order_number}${patient ? ` — ${patientFullName(patient)} (${patientSexAge(patient)})` : ''}` : 'Demande d’examens'

  return (
    <ModulePage color="lab" title={title} icon="flask">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !order ? (
        <p className="text-slate-700">Cette demande d’examens est introuvable.</p>
      ) : (
        <div className="max-w-4xl space-y-4">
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
          {criticalTests.length > 0 && (
            <p role="status" className="rounded-sm bg-red-700 px-3 py-2 text-sm font-semibold text-white">
              Valeur critique : {criticalTests.join(', ')}.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status as LabOrderStatus} />
            <PriorityBadge priority={order.priority as LabPriority} />
            {items.some((i) => i.status === 'VALIDATED' || i.status === 'NOT_DONE') && (
              <Link to={labReportPath(order.id, params.get('retour') ?? undefined)}
                className="ml-auto text-sm text-(--mod) underline">Compte rendu à imprimer</Link>
            )}
            <Link to={backTo} className={`${items.some((i) => i.status === 'VALIDATED' || i.status === 'NOT_DONE') ? '' : 'ml-auto '}text-sm underline`}>Retour</Link>
          </div>
          <dl className="grid grid-cols-[12rem_1fr] gap-y-1 text-sm">
            <dt className="text-slate-600">Demandée le</dt>
            <dd>{formatDayTime(order.requested_at)}{data.prescriber_name ? ` par ${data.prescriber_name}` : ''}</dd>
            {order.external_contact && (<><dt className="text-slate-600">Téléphone du prescripteur</dt><dd>{order.external_contact}</dd></>)}
            {order.clinical_info && (<><dt className="text-slate-600">Renseignements cliniques</dt><dd className="whitespace-pre-line">{order.clinical_info}</dd></>)}
            {order.status !== 'CANCELLED' && (
              <>
                <dt className="text-slate-600">Paiement</dt>
                <dd>
                  {billing.isPending ? '…' : billing.isError ? <span className="text-red-800">{billing.error.message}</span>
                    : (
                      <span className={payment?.toPay ? 'font-semibold text-amber-900' : ''}>
                        {payment?.label}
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

          <SeenPanel order={order} items={items} seenByName={data.seen_by_name} prescriberName={data.prescriber_name} />

          {canCollect && active && billing.isSuccess && (
            <CollectSection
              orderId={order.id}
              patientLine={patient ? `${patientFullName(patient)}, ${patient.patient_number}, ${patientSexAge(patient)}` : ''}
              items={items}
              canCollect={order.priority === 'URGENT' || paid}
              waitingReason={billing.data.status === 'WAIVER_PENDING'
                ? 'Dispense demandée, en attente de la décision : prélèvement après la décision.'
                : 'Pas encore payée : le patient passe d’abord à la caisse.'}
            />
          )}

          <SamplesSection samples={data.samples} items={items} canReject={canCollect && active} />

          <section aria-labelledby="lab-items">
            <h3 id="lab-items" className="mb-1 font-semibold text-(--mod)">Examens demandés</h3>
            <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
              {items.map((i) => (
                <ItemCard key={i.id} item={i} patient={patientInfo} active={active}
                  collectedAt={i.sample_id ? (sampleTimes.get(i.sample_id) ?? null) : null} />
              ))}
            </ul>
            {active && order.status !== 'COMPLETED' && (
              <p className="mt-1 text-xs text-slate-600">
                {order.prescriber_id
                  ? 'Les résultats s’affichent pour le prescripteur dès qu’ils sont validés.'
                  : 'Ordonnance extérieure : le compte rendu sera remis au patient.'}
              </p>
            )}
          </section>

          <HandoverSection orderId={order.id} handovers={data.handovers} canRecord={canCollect && active}
            validatedCount={items.filter((i) => i.status === 'VALIDATED').length} external={order.prescriber_id === null} />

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
