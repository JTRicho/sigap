import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useOrderRefund, usePaymentMethods, usePayRefund, useRefunds } from '../hooks/useCash'
import type { PaymentMethod, Refund } from '../types'
import { formatFcfa } from './money'
import { PaymentMethodFields } from './PaymentMethodFields'
import { firstDraft, paymentDraftError, refundObject } from './paymentDraft'

/** Directeur financier : ordonner un remboursement, motif obligatoire. */
export function OrderRefundForm({ target, label, amount, forSurgery = false, onDone, onBack }: {
  target: { invoiceId: string } | { advanceId: string }
  /** « la facture FAC-… de X ». */
  label: string
  amount?: number
  /** Forfait du bloc : l'intervention a pu être interrompue. */
  forSurgery?: boolean
  onDone: (text: string) => void
  onBack: () => void
}) {
  const order = useOrderRefund()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif du remboursement.')
    setLocalError(null)
    order.mutateAsync({ target, reason })
      .then((r) => onDone(`Remboursement ${r.refund_number} de ${formatFcfa(r.amount)} ordonné. Tout caissier dont la caisse est ouverte peut maintenant rendre l’argent.`))
      .catch(() => undefined) // le refus s'affiche via order.error
  }
  const message = localError ?? order.error?.message
  return (
    <form onSubmit={submit} noValidate className="max-w-lg space-y-2 rounded-sm border border-red-200 bg-red-50 p-3">
      <p className="text-sm text-slate-800">
        Faire rembourser {label}{amount !== undefined && ` (${formatFcfa(amount)})`} ? Un caissier dont la caisse est ouverte rendra l’argent.
        {'invoiceId' in target && ' La facture sera annulée à ce moment-là.'}
      </p>
      {'invoiceId' in target && (
        <p className="text-sm text-slate-700">Carte d’assurance présentée après le paiement : une fois l’argent rendu, la caisse refait la facture au tarif assuré.</p>
      )}
      {forSurgery && (
        <p className="text-sm text-slate-700">Intervention interrompue et remise accordée : une fois l’argent rendu, la caisse refait la facture et demande la remise.</p>
      )}
      <TextField label="Motif du remboursement" autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={order.isPending}>Ordonner le remboursement</Button>
        <Button variant="outline" onClick={onBack}>Retour</Button>
      </div>
    </form>
  )
}

function PayRefundForm({ refund: r, sessionId, methods, onDone }: { refund: Refund; sessionId: string; methods: PaymentMethod[]; onDone: () => void }) {
  const pay = usePayRefund()
  const [draft, setDraft] = useState(() => firstDraft(methods))
  const [name, setName] = useState(r.patient_name)
  const [localError, setLocalError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // Un premier envoi sans réponse a pu être enregistré : l'argent est peut-être déjà parti.
  const [retried, setRetried] = useState(false)
  const inFlight = useRef(false)
  const method = methods.find((m) => m.id === draft.methodId)
  const isCash = method?.method_type === 'CASH'
  if (saved) {
    return (
      <div role="status" className="max-w-xl space-y-2 rounded-sm border border-emerald-700 bg-emerald-50 p-3 text-sm">
        <p>
          Remboursement enregistré. {retried ? 'Si ce n’est pas déjà fait, ' : ''}
          {isCash ? <>{retried ? 'remettez' : 'Remettez maintenant'} <strong>{formatFcfa(r.amount)}</strong> à {name.trim()}, imprimez le bon et faites-le signer.</>
            : <>{retried ? 'vérifiez' : 'Vérifiez'} que <strong>{formatFcfa(r.amount)}</strong> sont bien partis par {method?.name}, imprimez le bon et faites-le signer.</>}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="text-(--mod) underline" to={`/caisse/sorties/${sessionId}/${r.id}`}>Imprimer le bon {r.refund_number}</Link>
          <Button variant="outline" onClick={onDone}>Terminé</Button>
        </div>
      </div>
    )
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (inFlight.current) return
    const error = paymentDraftError(draft, methods, null) ?? (name.trim() ? null : 'Indiquez qui reçoit l’argent.')
    if (error) return setLocalError(error)
    setLocalError(null)
    inFlight.current = true
    pay.mutateAsync({ refundId: r.id, paymentMethodId: draft.methodId, receivedBy: name, reference: isCash ? undefined : draft.reference })
      .then(() => setSaved(true), () => setRetried(true))
      .finally(() => { inFlight.current = false })
  }
  const message = localError ?? pay.error?.message
  return (
    <form noValidate onSubmit={submit} aria-label={`Rembourser ${r.patient_name}`} className="max-w-xl space-y-3 rounded-sm border border-slate-300 p-3">
      <p className="text-sm">{r.refund_number}, {r.patient_name} ({refundObject(r)}) : <strong>{formatFcfa(r.amount)}</strong>. Vérifiez l’identité de la personne et enregistrez. Remettez l’argent seulement après.</p>
      <PaymentMethodFields name={`refund-${r.id}`} legend="Rendu par" methods={methods} draft={draft} amount={null} onChange={setDraft} />
      <TextField label="Personne qui reçoit l’argent" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={pay.isPending}>{pay.isPending ? 'Envoi…' : 'Enregistrer le remboursement'}</Button>
        {!pay.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Caissier : remboursements ordonnés par le directeur financier. Rien ne s'affiche s'il n'y en a pas. */
export function RefundsToPay({ facilityId, sessionId }: { facilityId: string; sessionId: string }) {
  const { data, error } = useRefunds(facilityId, true)
  const methods = usePaymentMethods()
  // Gardé jusqu'à la fin, même s'il quitte la liste : la réponse de la base doit être lue.
  const [paying, setPaying] = useState<Refund | null>(null)
  if (error && !paying) return <p role="alert" className="text-red-800">Remboursements : {error.message}</p>
  const waiting = (data ?? []).filter((r) => r.id !== paying?.id)
  if (!paying && waiting.length === 0) return null
  return (
    <section aria-labelledby="remboursements">
      <h2 id="remboursements" className="font-semibold text-(--mod)">Remboursements à faire</h2>
      <p className="mb-2 text-sm text-slate-600">Le directeur financier les a ordonnés. L’argent sort de votre caisse.</p>
      {paying && <PayRefundForm key={paying.id} refund={paying} sessionId={sessionId} methods={methods.data ?? []} onDone={() => setPaying(null)} />}
      <ul className="divide-y divide-slate-100 text-sm">
        {waiting.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <span className="font-mono">{r.refund_number}</span>
            <span>{r.patient_name}, {refundObject(r)}{r.paid_with ? `, payée par ${r.paid_with}` : ''}</span>
            <span className="text-slate-600">« {r.reason} », {r.ordered_by_name}, {formatDayTime(r.ordered_at)}</span>
            <span className="ml-auto font-mono">{formatFcfa(r.amount)}</span>
            {!paying && methods.data && <Button variant="module" aria-label={`Rembourser ${r.patient_name}`} onClick={() => setPaying(r)}>Rembourser</Button>}
          </li>
        ))}
      </ul>
    </section>
  )
}
