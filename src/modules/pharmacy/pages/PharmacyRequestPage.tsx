import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { Badge, RequestStatusBadge, UrgentBadge } from '../components/Parts'
import { PharmacistPanel } from '../components/PharmacistPanel'
import { PharmacyNav } from '../components/PharmacyNav'
import { EDITABLE_REQUEST_STATUSES as EDITABLE } from '../components/pharmacyChecks'
import { DECISION_LABELS, formatQty, patientLabel } from '../components/pharmacyDisplay'
import { useCancelRequest, useRequest } from '../hooks/usePharmacy'
import type { PharmacyRequest, RequestDetail } from '../types'

const CANCELLABLE = ['SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED']

function CancelForm({ request, onDone }: { request: PharmacyRequest; onDone: () => void }) {
  const cancel = useCancelRequest()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const conflict = cancel.error instanceof ServiceError && cancel.error.code === '40001'
  return (
    <form noValidate aria-label="Annuler la demande" className="max-w-xl space-y-2 rounded-sm border border-red-200 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!reason.trim()) return setError('Indiquez pourquoi vous annulez la demande.')
      setError(null)
      inFlight.current = true
      cancel.mutateAsync({ id: request.id, reason, expectedUpdatedAt: request.updated_at }).then(onDone, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <TextField label="Motif de l’annulation" value={reason} maxLength={300} disabled={cancel.isPending}
        placeholder="ex. patient sorti, demande faite en double" onChange={(e) => setReason(e.target.value)} />
      {(error ?? cancel.error?.message) && (
        <p role="alert" className="text-sm text-red-800">
          {error ?? cancel.error?.message}{conflict && ' La page vient d’être rechargée : vérifiez la demande avant de réessayer.'}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={cancel.isPending}>{cancel.isPending ? 'Envoi…' : 'Annuler la demande'}</Button>
        {!cancel.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Items({ detail }: { detail: RequestDetail }) {
  const reviewed = detail.items.some((i) => i.decision !== 'PENDING')
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Produit</th>
          <th className="py-2 pr-3 text-right font-medium">Demandé</th>
          {reviewed && <th className="py-2 pr-3 text-right font-medium">Autorisé</th>}
          {reviewed && <th className="py-2 pr-3 text-right font-medium">Remis</th>}
          <th className="py-2 font-medium">{reviewed ? 'Décision' : 'Remarque'}</th>
        </tr>
      </thead>
      <tbody>
        {detail.items.map((i) => (
          <tr key={i.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">{i.product_name}<div className="text-xs text-slate-600">{i.product_code}</div></td>
            <td className="py-1.5 pr-3 text-right">{formatQty(i.quantity_requested, i.dispensing_unit)}</td>
            {reviewed && <td className="py-1.5 pr-3 text-right">{i.quantity_authorized == null ? '—' : formatQty(i.quantity_authorized, i.dispensing_unit)}</td>}
            {reviewed && <td className="py-1.5 pr-3 text-right">{formatQty(i.quantity_served, i.dispensing_unit)}</td>}
            <td className="py-1.5">
              {reviewed && i.decision !== 'PENDING' && (
                <Badge tone={i.decision === 'APPROVED' ? 'green' : i.decision === 'PARTIAL' ? 'amber' : 'red'}>{DECISION_LABELS[i.decision] ?? i.decision}</Badge>
              )}
              {i.decision_note && <div className="text-xs text-slate-700">{i.decision_note}</div>}
              {i.note && <div className="text-xs text-slate-600">Demandeur : {i.note}</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Handovers({ detail }: { detail: RequestDetail }) {
  if (detail.handovers.length === 0) return null
  const name = (itemId: string | null) => detail.items.find((i) => i.id === itemId)
  return (
    <section aria-labelledby="handovers" className="space-y-2">
      <h2 id="handovers" className="font-semibold text-(--mod)">Remises au service</h2>
      <ul className="space-y-2 text-sm">
        {detail.handovers.map((h) => (
          <li key={h.id} className="rounded-sm border border-slate-200 p-3">
            <strong>{h.handover_number}</strong> le {formatDayTime(h.handed_at)} : remis par {h.handed_by_name ?? '—'} à {h.received_by_name ?? '—'}.
            {h.lines.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">
                {h.lines.map((l, k) => {
                  const item = name(l.request_item_id)
                  return (
                    <li key={k}>
                      {item?.product_name} : {formatQty(l.quantity, item?.dispensing_unit)}, lot {l.batch_number} (périme le {formatDate(l.expiry_date)})
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Returns({ detail }: { detail: RequestDetail }) {
  if (detail.returns.length === 0) return null
  const item = (itemId: string) => detail.items.find((i) => i.id === itemId)
  return (
    <section aria-labelledby="returns" className="space-y-2">
      <h2 id="returns" className="font-semibold text-(--mod)">Retours à la pharmacie</h2>
      <ul className="space-y-1 text-sm">
        {detail.returns.map((rt) => {
          const i = item(rt.request_item_id)
          return (
            <li key={rt.id} className="rounded-sm border border-slate-200 p-2">
              <strong>{rt.return_number}</strong> le {formatDayTime(rt.returned_at)} : {i?.product_name} {formatQty(rt.quantity, i?.dispensing_unit)}
              {rt.batch_number && `, lot ${rt.batch_number}`}, rapporté par {rt.returned_by_name ?? '—'}, contrôlé par {rt.received_by_name ?? '—'}.{' '}
              {rt.decision === 'ACCEPTED'
                ? <Badge tone="green">Remis en stock</Badge>
                : <><Badge tone="red">Refusé, à détruire</Badge> <span className="text-slate-700">{rt.reason}</span></>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Détail d'une demande : lignes, décisions, remises ; le demandeur la modifie ou l'annule. */
export function PharmacyRequestPage() {
  const { requestId = '' } = useParams()
  const { user } = useAuth()
  const canRequest = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const worksThere = useCan('pharmacy.view') || canDispense
  const detail = useRequest(requestId)
  const [cancelling, setCancelling] = useState(false)
  const r = detail.data?.request
  const mine = !!r && r.requested_by === user?.userId && canRequest
  // Le pharmacien n'examine ni ne sert jamais sa propre demande (règle de la base).
  const pharmacist = !!r && canDispense && r.requested_by !== user?.userId

  return (
    <ModulePage color="pharmacy" icon="pill" title={r ? `Pharmacie : demande ${r.request_number}` : 'Pharmacie : demande'}>
      <PharmacyNav />
      {detail.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : detail.isError ? (
        <p role="alert" className="text-red-800">{detail.error.message}</p>
      ) : r && (
        <div className="max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <RequestStatusBadge status={r.status} />
            {r.priority === 'URGENT' && <UrgentBadge />}
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-600">Service</dt><dd>{r.service_name}</dd></div>
            <div><dt className="text-xs text-slate-600">Demandée par</dt><dd>{r.requested_by_name}, {formatDayTime(r.requested_at)}</dd></div>
            <div>
              <dt className="text-xs text-slate-600">Pour</dt>
              <dd>
                {r.patient ? <Link className="text-(--mod) underline" to={`/patients/${r.patient.id}`}>{patientLabel(r.patient)}</Link> : 'Le service'}
                {r.surgery_id && <> · <Link className="underline" to={`/bloc/${r.surgery_id}`}>intervention</Link></>}
                {r.delivery_id && <> · <Link className="underline" to={`/maternite/accouchements/${r.delivery_id}`}>accouchement</Link></>}
              </dd>
            </div>
            <div className="sm:col-span-3"><dt className="text-xs text-slate-600">Motif</dt><dd>{r.reason}</dd></div>
            {r.review_note && (
              <div className="sm:col-span-3">
                <dt className="text-xs text-slate-600">Avis du pharmacien ({r.reviewed_by_name}{r.reviewed_at ? `, ${formatDayTime(r.reviewed_at)}` : ''})</dt>
                <dd>{r.review_note}</dd>
              </div>
            )}
            {r.close_reason && (
              <div className="sm:col-span-3">
                <dt className="text-xs text-slate-600">{r.status === 'CANCELLED' ? 'Annulée' : 'Close'} par {r.closed_by_name}{r.closed_at ? `, ${formatDayTime(r.closed_at)}` : ''}</dt>
                <dd>{r.close_reason}</dd>
              </div>
            )}
          </dl>

          {r.status === 'CHANGES_REQUESTED' && mine && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              Le pharmacien vous demande de revoir cette demande : modifiez-la puis renvoyez-la, ou annulez-la.
            </p>
          )}

          <Items detail={detail.data} />
          <Handovers detail={detail.data} />
          <Returns detail={detail.data} />
          {pharmacist && <PharmacistPanel detail={detail.data} />}

          {mine && (EDITABLE.includes(r.status) || CANCELLABLE.includes(r.status)) && !cancelling && (
            <div className="flex flex-wrap gap-2">
              {EDITABLE.includes(r.status) && (
                <Link to={`/pharmacie/demandes/${r.id}/modifier`} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">
                  Modifier la demande
                </Link>
              )}
              {CANCELLABLE.includes(r.status) && <Button variant="outline" onClick={() => setCancelling(true)}>Annuler la demande…</Button>}
            </div>
          )}
          {cancelling && <CancelForm request={r} onDone={() => setCancelling(false)} />}

          <p><Link className="text-sm underline" to={worksThere ? '/pharmacie/demandes' : '/demandes'}>← Toutes les demandes</Link></p>
        </div>
      )}
    </ModulePage>
  )
}
