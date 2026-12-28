import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { refundObject } from '@/modules/cash/components/paymentDraft'
import { OrderRefundForm } from '@/modules/cash/components/Refunds'
import { useCancelRefund, useDeliveryAdvances, useRefunds, useRefundsToOrder, useVisitOverpayments } from '@/modules/cash/hooks/useCash'
import type { Refund } from '@/modules/cash/types'
import { FinanceTabs } from '../components/FinanceTabs'
import { Notice } from '../components/Notice'

function WithdrawForm({ refund, onDone, onBack }: { refund: Refund; onDone: (text: string) => void; onBack: () => void }) {
  const cancel = useCancelRefund()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif.')
    setLocalError(null)
    cancel.mutateAsync({ refundId: refund.id, reason }).then(() => onDone(`Remboursement ${refund.refund_number} retiré : l’argent ne sera pas rendu.`)).catch(() => undefined)
  }
  const message = localError ?? cancel.error?.message
  return (
    <form onSubmit={submit} noValidate className="mt-2 max-w-lg space-y-2">
      <TextField label={`Pourquoi retirer ${refund.refund_number} ?`} autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={cancel.isPending}>Retirer l’ordre</Button>
        <Button variant="outline" onClick={onBack}>Retour</Button>
      </div>
    </form>
  )
}

/** Remboursements ordonnés par le directeur financier : en attente, rendus ou retirés, et avances à rendre. */
export function RefundsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const refunds = useRefunds(facilityId)
  const advances = useDeliveryAdvances(facilityId)
  const cancelled = useRefundsToOrder(facilityId)
  const overpaid = useVisitOverpayments(facilityId)
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const done = (text: string) => { setOpen(null); setNotice(text) }
  const waiting = (refunds.data ?? []).filter((r) => r.status === 'ORDERED')
  const past = (refunds.data ?? []).filter((r) => r.status !== 'ORDERED')
  const unused = (advances.data ?? []).filter((d) => d.payments.length > 0)
  return (
    <ModulePage color="finance" title="Remboursements" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-6">
        <p className="text-sm text-slate-700">
          Pour rembourser une facture dont la caisse est clôturée, ouvrez la session de caisse ou la facture elle-même, puis « Faire rembourser ».
          Si la caisse est encore ouverte, annulez simplement la facture.
        </p>
        <Notice text={notice} />
        {overpaid.isError && <p role="alert" className="text-red-800">{overpaid.error.message}</p>}
        {(overpaid.data ?? []).length > 0 && (
          <section aria-labelledby="trop-paye">
            <h2 id="trop-paye" className="mb-1 font-semibold text-(--mod)">Trop payé après une réorientation</h2>
            <p className="mb-2 text-sm text-slate-700">
              Ces patients ont payé, puis ont été envoyés vers une consultation moins chère. À vous de décider : pour rendre l’argent, ouvrez leur dossier, puis la facture concernée.
            </p>
            <ul className="divide-y divide-slate-100 text-sm">
              {(overpaid.data ?? []).map((o) => (
                <li key={o.encounter_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <Link to={`/patients/${o.patient_id}`} className="font-medium underline">{o.patient_name}</Link>
                  <span className="font-mono text-xs text-slate-600">{o.patient_number}</span>
                  <span>vers « {o.visit_type_name} », le {formatDayTime(o.changed_at)}</span>
                  <span className="ml-auto font-mono">{formatFcfa(o.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {refunds.isPending ? <p className="text-slate-600">Chargement…</p> : refunds.isError ? <p role="alert" className="text-red-800">{refunds.error.message}</p> : (
          <>
            <section aria-labelledby="attente">
              <h2 id="attente" className="mb-2 font-semibold text-(--mod)">En attente d’un caissier ({waiting.length})</h2>
              {waiting.length === 0 ? <p className="text-slate-600">Aucun remboursement en attente.</p> : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {waiting.map((r) => (
                    <li key={r.id} className="py-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-mono">{r.refund_number}</span>
                        <span>{r.patient_name}, {refundObject(r)}</span>
                        <span className="text-slate-600">« {r.reason} », ordonné par {r.ordered_by_name} le {formatDayTime(r.ordered_at)}</span>
                        <span className="ml-auto font-mono">{formatFcfa(r.amount)}</span>
                        {open !== r.id && <Button variant="outline" aria-label={`Retirer ${r.refund_number}`} onClick={() => setOpen(r.id)}>Retirer</Button>}
                      </div>
                      {open === r.id && <WithdrawForm refund={r} onDone={done} onBack={() => setOpen(null)} />}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {cancelled.isError && <p role="alert" className="text-red-800">À faire rembourser : {cancelled.error.message}</p>}
            {(cancelled.data ?? []).length > 0 && (
              <section aria-labelledby="annulees">
                <h2 id="annulees" className="mb-2 font-semibold text-(--mod)">Payé, puis annulé : à rembourser</h2>
                <ul className="divide-y divide-slate-100 text-sm">
                  {cancelled.data?.map((r) => (
                    <li key={r.invoice_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                      <span>
                        {r.patient_name}, {r.document_number ? `document médical ${r.document_number}` : `intervention ${r.surgery_number}`}, facture {r.invoice_number}
                        {r.document_number && r.is_grouped && <span className="block text-slate-600">Si cette facture couvre d’autres prestations, refacturez-les après le remboursement.</span>}
                      </span>
                      <span className="ml-auto">versé <span className="font-mono">{formatFcfa(r.paid)}</span></span>
                      <Link to={`/caisse/recu/${r.invoice_id}?retour=/finances/remboursements`} className="font-medium text-(--mod) underline">Ouvrir la facture<span className="sr-only"> {r.invoice_number}</span></Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {advances.isError && <p role="alert" className="text-red-800">Avances : {advances.error.message}</p>}
            {unused.length > 0 && (
              <section aria-labelledby="avances">
                <h2 id="avances" className="font-semibold text-(--mod)">Avances de maternité pas encore utilisées</h2>
                <p className="mb-2 text-sm text-slate-600">Tant que le forfait reste à facturer, l’avance en sera déduite. Rendez-la seulement en cas d’erreur de saisie, de départ sans accouchement, ou si l’assurance prend tout en charge.</p>
                <ul className="divide-y divide-slate-100 text-sm">
                  {unused.flatMap((d) => d.payments.map((p) => (
                    <li key={p.id} className="py-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-mono">{p.payment_number}</span>
                        <span>{d.patient_name}, accouchement {d.delivery_number}{d.status === 'CANCELLED' ? ' (terminé sans accouchement ici)' : d.status === 'IN_LABOR' ? ' (en cours : l’avance va servir)' : ''}</span>
                        <span className="ml-auto font-mono">{formatFcfa(p.available)}</span>
                        {open !== p.id && <Button variant="outline" aria-label={`Faire rembourser ${p.payment_number}`} onClick={() => setOpen(p.id)}>Faire rembourser</Button>}
                      </div>
                      {open === p.id && <OrderRefundForm target={{ advanceId: p.id }} label={`l’avance de ${d.patient_name}`} amount={p.available} onDone={done} onBack={() => setOpen(null)} />}
                    </li>
                  )))}
                </ul>
              </section>
            )}
            <section aria-labelledby="faits">
              <h2 id="faits" className="mb-2 font-semibold text-(--mod)">Rendus ou retirés, 12 derniers mois</h2>
              {past.length === 0 ? <p className="text-slate-600">Aucun remboursement.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-600">
                    <tr>{['Numéro', 'Patient', 'Motif', 'Suite'].map((h) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}
                      <th scope="col" className="py-1.5 text-right font-medium">Montant</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {past.map((r) => (
                      <tr key={r.id} className={`align-top ${r.status === 'CANCELLED' ? 'text-slate-500' : ''}`}>
                        <td className="py-1.5 pr-3 font-mono">{r.refund_number}</td>
                        <td className="py-1.5 pr-3">{r.patient_name}<span className="block text-xs">{refundObject(r)}</span></td>
                        <td className="py-1.5 pr-3">{r.reason}<span className="block text-xs">{r.ordered_by_name}, {formatDayTime(r.ordered_at)}</span></td>
                        <td className="py-1.5 pr-3">
                          {r.status === 'PAID'
                            ? <>Rendu à {r.received_by} par {r.method_name}{r.reference ? ` (réf. ${r.reference})` : ''}<span className="block text-xs">{r.paid_by_name}, {r.paid_at ? formatDayTime(r.paid_at) : ''}</span></>
                            : <>Retiré : {r.cancel_reason}<span className="block text-xs">{r.cancelled_by_name}, {r.cancelled_at ? formatDayTime(r.cancelled_at) : ''}</span></>}
                        </td>
                        <td className="py-1.5 text-right font-mono">{r.status === 'CANCELLED' ? <s>{formatFcfa(r.amount)}</s> : formatFcfa(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </ModulePage>
  )
}
