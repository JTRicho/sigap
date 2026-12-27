import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useDeliveryAdvances, useForfaitsToComplete, usePaymentMethods, useTakeDeliveryAdvance } from '../hooks/useCash'
import type { DeliveryAdvance, PaymentMethod } from '../types'
import { invoiceDuePath } from './cashPaths'
import { formatFcfa, parseAmount } from './money'
import { PaymentMethodFields } from './PaymentMethodFields'
import { firstDraft, paymentDraftError } from './paymentDraft'

/** Forfaits commencés à payer. Rien ne s'affiche s'il n'y en a pas. */
export function ForfaitsToComplete({ facilityId }: { facilityId: string }) {
  const { data, error } = useForfaitsToComplete(facilityId)
  if (error) return <p role="alert" className="text-red-800">Forfaits à compléter : {error.message}</p>
  if (!data || data.length === 0) return null
  return (
    <section aria-labelledby="forfaits-a-completer">
      <h2 id="forfaits-a-completer" className="mb-2 font-semibold text-(--mod)">Forfaits payés en partie</h2>
      <ul className="divide-y divide-slate-100 text-sm">
        {data.map((f) => (
          <li key={f.invoice_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <span>{f.patient_name} <span className="font-mono text-xs text-slate-600">{f.patient_number}</span></span>
            <span className="text-slate-700">{f.service_name}, facture {f.invoice_number} du {formatDate(f.invoice_date)}</span>
            <span className="ml-auto">reste <strong className="font-mono">{formatFcfa(f.balance_due)}</strong> sur {formatFcfa(f.patient_amount)}</span>
            {f.surgery_cancelled ? <span className="font-semibold text-amber-900">Intervention annulée : n’encaissez rien, le directeur financier doit faire rembourser</span> : <Link to={invoiceDuePath(f.invoice_id, undefined, null, '/caisse')} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95">
              Encaisser<span className="sr-only"> le reste de {f.patient_name}</span>
            </Link>}
          </li>
        ))}
      </ul>
    </section>
  )
}

interface Taken { id: string; number: string; text: string }

function AdvanceForm({ row: current, methods, onDone, onBack }: { row: DeliveryAdvance; methods: PaymentMethod[]; onDone: (taken: Taken) => void; onBack: () => void }) {
  // Après une coupure, le nouvel essai repart de la même saisie : la base rend l'avance déjà enregistrée.
  const [row] = useState(current)
  const [requestId] = useState(() => crypto.randomUUID())
  const take = useTakeDeliveryAdvance()
  const [amountText, setAmountText] = useState('')
  const [draft, setDraft] = useState(() => firstDraft(methods))
  const [localError, setLocalError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const max = Math.max(0, (row.advance_limit ?? 0) - row.advance_paid)
  const amount = parseAmount(amountText)
  const isCash = methods.find((m) => m.id === draft.methodId)?.method_type === 'CASH'

  function submit(e: FormEvent) {
    e.preventDefault()
    if (inFlight.current) return
    if (amount === null || amount < 1 || amount > max) return setLocalError(`Indiquez une avance entre 1 et ${formatFcfa(max)}.`)
    const error = paymentDraftError(draft, methods, amount)
    if (error) return setLocalError(error)
    setLocalError(null)
    inFlight.current = true
    const received = isCash ? (parseAmount(draft.receivedText) ?? undefined) : undefined
    take
      .mutateAsync({ deliveryId: row.delivery_id, paymentMethodId: draft.methodId, amount, expectedPaid: row.advance_paid, amountReceived: received, reference: isCash ? undefined : draft.reference, requestId })
      .then((p) => onDone({ id: p.id, number: p.payment_number, text: `Avance de ${formatFcfa(amount)} enregistrée pour ${row.patient_name} (${p.payment_number}).${received && received > amount ? ` Monnaie à rendre : ${formatFcfa(received - amount)}.` : ''} Elle sera déduite du forfait.` }))
      .catch(() => undefined)
      .finally(() => { inFlight.current = false })
  }

  const message = localError ?? take.error?.message
  return (
    <form noValidate onSubmit={submit} aria-label={`Avance de ${row.patient_name}`} className="my-2 max-w-xl space-y-3 rounded-sm border border-slate-300 p-3">
      <TextField label={`Avance versée aujourd’hui (FCFA, jusqu’à ${formatFcfa(max)})`} autoFocus inputMode="numeric" autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
      <PaymentMethodFields name={`advance-${row.delivery_id}`} methods={methods} draft={draft} amount={amount ?? 0} onChange={setDraft} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={take.isPending}>{take.isPending ? 'Envoi…' : 'Encaisser l’avance'}</Button>
        {!take.isPending && <Button variant="outline" onClick={onBack}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Accouchements en cours : la famille peut verser une avance sur le forfait. Rien ne s'affiche s'il n'y en a pas. */
export function DeliveryAdvances({ facilityId }: { facilityId: string }) {
  const { data, error } = useDeliveryAdvances(facilityId)
  const methods = usePaymentMethods()
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<Taken | null>(null)
  if (error) return <p role="alert" className="text-red-800">Avances en maternité : {error.message}</p>
  const rows = (data ?? []).filter((d) => d.status === 'IN_LABOR')
  if (rows.length === 0 && !notice) return null
  return (
    <section aria-labelledby="avances-maternite">
      <h2 id="avances-maternite" className="font-semibold text-(--mod)">Accouchements en cours : avance sur le forfait</h2>
      <p className="mb-1 text-sm text-slate-600">L’avance est facultative. Elle sera déduite du forfait après la naissance.</p>
      {notice && <p role="status" className="rounded-sm border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-900">{notice.text} <Link to={`/caisse/avances/${notice.id}`} className="font-medium underline">Imprimer le reçu {notice.number}</Link></p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((d) => (
          <li key={d.delivery_id} className="py-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>{d.patient_name} <span className="font-mono text-xs text-slate-600">{d.patient_number}</span></span>
              <span className="text-slate-700">admise le {formatDayTime(d.admitted_at)}</span>
              <span className="ml-auto">{d.advance_paid > 0 ? <>déjà versé <strong className="font-mono">{formatFcfa(d.advance_paid)}</strong></> : 'aucune avance'}</span>
              {d.advance_limit === null ? <span className="text-xs">Forfait absent du catalogue</span>
                : d.advance_paid < d.advance_limit && open !== d.delivery_id && methods.data && (
                  <Button variant="outline" aria-label={`Encaisser une avance pour ${d.patient_name}`} onClick={() => { setNotice(null); setOpen(d.delivery_id) }}>Encaisser une avance</Button>
                )}
            </div>
            {open === d.delivery_id && methods.data && (
              <AdvanceForm row={d} methods={methods.data} onBack={() => setOpen(null)} onDone={(taken) => { setOpen(null); setNotice(taken) }} />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
