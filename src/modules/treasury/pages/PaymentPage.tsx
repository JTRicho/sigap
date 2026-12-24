import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { PaymentBadge, TreasuryPage } from '../components/Parts'
import { METHOD_LABELS, nextStep, REFERENCE_LABELS } from '../components/treasuryChecks'
import { useCancelPayment, useCompletePayment, usePayment, useSignPayment } from '../hooks/useTreasury'
import type { SupplierPayment } from '../types'

/** Directeur financier ou directeur : signer ou refuser. */
function SignPanel({ payment: p }: { payment: SupplierPayment }) {
  const sign = useSignPayment()
  const [refusing, setRefusing] = useState(false)
  const inFlight = useRef(false)
  if (refusing) {
    return <ReasonForm title="Refuser ce paiement" label="Motif du refus" placeholder="ex. attendre la fin du mois" submitLabel="Refuser" missing="Indiquez le motif du refus."
      warning="Le paiement ne partira pas. Les factures redeviennent à payer."
      action={{ mutateAsync: (reason) => sign.mutateAsync({ id: p.id, decision: 'REFUSED', reason }), isPending: sign.isPending, error: sign.error }} onDone={() => setRefusing(false)} />
  }
  return (
    <section aria-label="Votre signature" className="max-w-2xl space-y-2 rounded-sm border border-slate-300 p-3">
      <p className="text-sm">Vérifiez le fournisseur, les factures et le montant. En signant, vous autorisez le paiement de <strong>{formatFcfa(p.amount)}</strong> à {p.supplier_name}.
        {p.direction_required && ' Ce montant demande deux signatures : le directeur financier et le directeur.'}</p>
      {sign.error && <ErrorText>{sign.error.message}</ErrorText>}
      <div className="flex gap-2">
        <Button variant="module" disabled={sign.isPending} onClick={() => {
          if (inFlight.current) return
          inFlight.current = true
          sign.mutateAsync({ id: p.id, decision: 'SIGNED' }).catch(() => undefined).finally(() => { inFlight.current = false })
        }}>{sign.isPending ? 'Envoi…' : 'Signer ce paiement'}</Button>
        <Button variant="outline" disabled={sign.isPending} onClick={() => { sign.reset(); setRefusing(true) }}>Refuser…</Button>
      </div>
    </section>
  )
}

/** Comptable : le chèque est remis, le virement est parti. */
function CompleteForm({ payment: p }: { payment: SupplierPayment }) {
  const complete = useCompletePayment()
  const [date, setDate] = useState(todayIso())
  const [reference, setReference] = useState(p.reference ?? '')
  const [feesText, setFeesText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const message = error ?? complete.error?.message
  if (p.method === 'CASH') return null
  return (
    <form noValidate aria-label="Noter le paiement" className="max-w-2xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!date) return setError('Indiquez la date du paiement.')
      if (!reference.trim()) return setError(`Indiquez : ${REFERENCE_LABELS[p.method as 'CHEQUE'].toLowerCase()}.`)
      const fees = feesText.trim() === '' ? 0 : parseWhole(feesText)
      if (fees === null || fees > 1_000_000) return setError('Indiquez des frais en FCFA, sans virgule, 1 000 000 au plus.')
      setError(null)
      inFlight.current = true
      complete.mutateAsync({ id: p.id, paidOn: date, reference, fees }).catch(() => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">{p.method === 'CHEQUE' ? 'Le chèque est remis au fournisseur ? Notez-le ici.' : 'Le paiement est parti ? Notez-le ici.'} L’écriture passera ensuite toute seule en comptabilité.{p.method === 'CHEQUE' && ' Si le numéro du chèque a changé, annulez ce paiement et préparez-en un autre.'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Date du paiement" type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={REFERENCE_LABELS[p.method]} value={reference} maxLength={60} readOnly={p.method === 'CHEQUE'} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Frais pris en plus (FCFA, sinon vide)" inputMode="numeric" autoComplete="off" value={feesText} onChange={(e) => setFeesText(numberInput(e.target.value))} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <Button type="submit" variant="module" disabled={complete.isPending}>{complete.isPending ? 'Envoi…' : 'Le paiement est fait'}</Button>
    </form>
  )
}

function Details({ payment: p }: { payment: SupplierPayment }) {
  const { user } = useAuth()
  const records = useCan('treasury.record')
  const finance = useCan('treasury.sign')
  const seesInvoices = useCan('purchasing.view')
  const cancel = useCancelPayment()
  const [cancelling, setCancelling] = useState(false)
  const paid = p.status === 'PAID'
  const open = p.status === 'TO_SIGN' || p.status === 'TO_PAY'
  // Qui peut encore signer refuse, plutôt que d'annuler.
  const canCancel = open ? !p.can_sign && (records || finance) : paid && finance && p.recorded_by !== user?.userId && (p.method !== 'CASH' || p.session_open)
  const steps: [string, string | null, string | null][] = [
    ['Préparé', p.recorded_by_name, p.recorded_at], ['Signé par le directeur financier', p.finance_by_name, p.finance_at], ['Signé par le directeur', p.direction_by_name, p.direction_at],
  ]
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <PaymentBadge status={p.status} />
        <span className="text-lg font-semibold">{formatFcfa(p.amount)}</span>
        <span>à {p.supplier_name}</span>
        {nextStep(p) && <span className="text-sm text-slate-700">{nextStep(p)}</span>}
      </div>
      {p.ended_at && (
        <p role="status" className="rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
          {p.status === 'REFUSED' ? 'Refusé' : 'Annulé'} par {p.ended_by_name ?? '—'} le {formatDayTime(p.ended_at)} : {p.end_reason}
        </p>
      )}
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-slate-600">Moyen</dt><dd>{METHOD_LABELS[p.method]}</dd></div>
        {p.account_name && <div><dt className="text-xs text-slate-600">Compte qui paie</dt><dd>{p.account_name}</dd></div>}
        {p.reference && p.method !== 'CASH' && <div><dt className="text-xs text-slate-600">{REFERENCE_LABELS[p.method]}</dt><dd>{p.reference}</dd></div>}
        {p.fees > 0 && <div><dt className="text-xs text-slate-600">Frais en plus</dt><dd>{formatFcfa(p.fees)}</dd></div>}
        {p.beneficiary && <div><dt className="text-xs text-slate-600">{p.paid_on ? 'Espèces reçues par' : 'Viendra à la caisse'}</dt><dd>{p.beneficiary}</dd></div>}
        {p.paid_on && <div><dt className="text-xs text-slate-600">Payé le</dt><dd>{formatDate(p.paid_on)}{p.paid_by_name && ` (noté par ${p.paid_by_name})`}</dd></div>}
        {p.notes && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Remarques</dt><dd>{p.notes}</dd></div>}
      </dl>
      <table aria-label="Factures de ce paiement" className="w-full max-w-2xl text-left text-sm">
        <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-1.5 pr-3 font-medium">Facture</th><th className="py-1.5 pr-3 text-right font-medium">Total de la facture</th><th className="py-1.5 text-right font-medium">Payé ici</th></tr></thead>
        <tbody>
          {p.lines.map((l) => (
            <tr key={l.invoice_id} className="border-b border-slate-100">
              <td className="py-1.5 pr-3">{seesInvoices ? <Link className="text-(--mod) underline" to={`/achats/factures/${l.invoice_id}`}>{l.supplier_reference}</Link> : l.supplier_reference} du {formatDate(l.invoice_date)} <span className="text-xs text-slate-600">{l.invoice_number}</span></td>
              <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(l.total_amount)}</td>
              <td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section aria-labelledby="etapes" className="text-sm">
        <h2 id="etapes" className="font-semibold text-(--mod)">Étapes</h2>
        <ul>{steps.filter(([, , at]) => at).map(([label, who, at]) => <li key={label}>{label} : {who ?? '—'}, le {formatDayTime(at as string)}</li>)}</ul>
      </section>
      {p.can_sign && <SignPanel payment={p} />}
      {p.status === 'TO_PAY' && records && !cancelling && <CompleteForm payment={p} />}
      {cancelling && canCancel ? (
        <ReasonForm title="Annuler ce paiement" label="Motif" placeholder={paid ? 'ex. chèque rejeté par la banque' : 'ex. mauvais compte'} submitLabel="Annuler ce paiement" missing="Indiquez le motif."
          warning={paid && p.method === 'CASH' ? 'Le caissier doit avoir remis l’argent dans son tiroir. Les factures redeviennent à payer.'
            : paid ? `À faire seulement si l’argent n’est pas arrivé au fournisseur. Les factures redeviennent à payer.${p.fees > 0 ? ' Les frais sont annulés aussi : si la banque les a gardés, le comptable les saisit avec le modèle « Frais bancaires ».' : ''}` : 'Le paiement ne partira pas. Les factures redeviennent à payer.'}
          action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: p.id, reason }), isPending: cancel.isPending, error: cancel.error }} onDone={() => setCancelling(false)} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {(p.status === 'TO_PAY' || paid) && <Link className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 px-3 py-2 text-sm font-medium" to={`/tresorerie/paiements/${p.id}/imprimer`}>Bon à imprimer</Link>}
          {canCancel && <Button variant="outline" onClick={() => { cancel.reset(); setCancelling(true) }}>Annuler ce paiement…</Button>}
        </div>
      )}
      {paid && finance && p.method === 'CASH' && !p.session_open && <p className="text-xs text-slate-600">La caisse qui a payé ce bon est clôturée : il ne s’annule plus. Si le fournisseur rend l’argent, le comptable passe une écriture.</p>}
    </div>
  )
}

/** Un paiement : signature, départ, annulation. */
export function PaymentPage() {
  const { paymentId = '' } = useParams()
  const { user } = useAuth()
  const payment = usePayment(user?.facilityId ?? '', paymentId)
  return (
    <TreasuryPage title={`paiement ${payment.data?.payment_number ?? ''}`}>
      <Loaded query={payment}>{(p) => <Details key={p.id} payment={p} />}</Loaded>
      <p className="mt-4"><Link className="text-sm underline" to="/tresorerie/paiements">← Tous les paiements</Link></p>
    </TreasuryPage>
  )
}
