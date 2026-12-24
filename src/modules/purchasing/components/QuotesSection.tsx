import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useQuotes, useRecordQuote, useWithdrawQuote } from '../hooks/useOrders'
import { useSettings, useSuppliers } from '../hooks/usePurchasing'
import type { PurchaseKind, Quote } from '../types'
import { isValidQuote, usableSupplier } from './orderChecks'
import { Badge, ErrorText } from './Parts'
import { addDays, numberInput, parseWhole } from './purchasingChecks'
import { formatFcfa } from './purchasingDisplay'
import { ReasonForm } from './ReasonForm'

function QuoteForm({ requestId, kind, quotes, onDone }: { requestId: string; kind: PurchaseKind; quotes: Quote[]; onDone: () => void }) {
  const suppliers = useSuppliers()
  const record = useRecordQuote()
  const today = todayIso()
  const [supplierId, setSupplierId] = useState('')
  const [total, setTotal] = useState('')
  const [quotedOn, setQuotedOn] = useState(today)
  const [reference, setReference] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [deliveryDays, setDeliveryDays] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const busy = record.isPending
  const usable = (suppliers.data ?? []).filter((s) => usableSupplier(s, kind, today))
  const previous = quotes.find((q) => q.supplier_id === supplierId && q.status === 'ACTIVE')
  const amount = parseWhole(total)
  const message = error ?? record.error?.message ?? suppliers.error?.message

  function send() {
    if (inFlight.current) return
    if (!supplierId) return setError('Choisissez le fournisseur.')
    if (amount == null || amount < 1) return setError('Donnez le montant total du devis, taxes comprises, en FCFA entiers (sans virgule ni point).')
    if (!quotedOn || quotedOn > today || quotedOn < addDays(today, -365)) return setError('Date du devis : dans les 12 derniers mois.')
    if (validUntil && validUntil < quotedOn) return setError('La fin de validité précède la date du devis.')
    const days = deliveryDays.trim() ? parseWhole(deliveryDays) : null
    if (deliveryDays.trim() && (days == null || days > 365)) return setError('Le délai de livraison est un nombre entier de 0 à 365 jours (ou laissez vide).')
    if (previous && amount > previous.total_amount && !notes.trim()) return setError('Ce devis est plus cher que le précédent : écrivez pourquoi dans les remarques.')
    setError(null)
    inFlight.current = true
    record.mutateAsync({ requestId, supplierId, totalAmount: amount, quotedOn, reference, validUntil: validUntil || null, deliveryDays: days, notes })
      .then(onDone, () => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label="Noter un devis" className="max-w-4xl space-y-3 rounded-sm border border-slate-300 p-3"
      onSubmit={(e) => { e.preventDefault(); send() }}>
      <p className="text-sm">Notez le montant total écrit sur le devis, taxes et livraison comprises, pour tout ce que la demande contient.</p>
      <div className="grid items-end gap-3 sm:grid-cols-3">
        <SelectField label="Fournisseur" value={supplierId} disabled={busy} placeholder={suppliers.isPending ? 'Chargement…' : '— choisir —'}
          options={usable.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setSupplierId(e.target.value)} />
        <TextField label="Montant total (FCFA)" inputMode="numeric" value={total} disabled={busy} onChange={(e) => setTotal(numberInput(e.target.value))} />
        <TextField label="Date du devis" type="date" max={today} value={quotedOn} disabled={busy} onChange={(e) => setQuotedOn(e.target.value)} />
        <TextField label="Référence (facultatif)" value={reference} maxLength={50} disabled={busy} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Valable jusqu’au (facultatif)" type="date" value={validUntil} disabled={busy} onChange={(e) => setValidUntil(e.target.value)} />
        <TextField label="Livraison en jours (facultatif)" inputMode="numeric" value={deliveryDays} disabled={busy}
          onChange={(e) => setDeliveryDays(numberInput(e.target.value))} />
        <TextField label="Remarques (facultatif)" className="sm:col-span-3" value={notes} maxLength={500} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {previous && <p className="text-xs text-slate-700">Ce devis remplacera celui de {formatFcfa(previous.total_amount)} déjà noté pour ce fournisseur.</p>}
      {suppliers.isSuccess && usable.length === 0 && <p className="text-xs text-slate-700">Aucun fournisseur utilisable : ajoutez-le d’abord dans « Fournisseurs ».</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer le devis'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function QuoteState({ quote, today, cheapest }: { quote: Quote; today: string; cheapest: number | null }) {
  if (quote.status === 'REPLACED') return <Badge tone="slate">Remplacé</Badge>
  if (quote.status === 'WITHDRAWN') return <><Badge tone="slate">Retiré</Badge><div className="text-xs text-slate-600">{quote.withdraw_reason}</div></>
  if (!isValidQuote(quote, today)) return <Badge tone="amber">Périmé</Badge>
  return quote.total_amount === cheapest ? <Badge tone="green">Le moins cher</Badge> : null
}

function QuotesTable({ quotes, today, onWithdraw }: { quotes: Quote[]; today: string; onWithdraw?: (quote: Quote) => void }) {
  const valid = quotes.filter((q) => isValidQuote(q, today))
  const cheapest = valid.length > 1 ? Math.min(...valid.map((q) => q.total_amount)) : null
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Fournisseur</th>
          <th className="py-2 pr-3 text-right font-medium">Total, taxes comprises</th>
          <th className="py-2 pr-3 font-medium">Date</th>
          <th className="py-2 pr-3 font-medium">Livraison</th>
          <th className="py-2 pr-3 font-medium">État</th>
          {onWithdraw && <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>}
        </tr>
      </thead>
      <tbody>
        {quotes.map((q) => (
          <tr key={q.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">
              {q.supplier_name}
              {(q.quote_reference || q.notes) && <div className="text-xs text-slate-600">{[q.quote_reference && `réf. ${q.quote_reference}`, q.notes].filter(Boolean).join(' · ')}</div>}
            </td>
            <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(q.total_amount)}</td>
            <td className="py-1.5 pr-3">{formatDate(q.quoted_on)}{q.valid_until && <div className="text-xs text-slate-600">valable jusqu’au {formatDate(q.valid_until)}</div>}</td>
            <td className="py-1.5 pr-3">{q.delivery_days == null ? '—' : `${q.delivery_days} jour${q.delivery_days > 1 ? 's' : ''}`}</td>
            <td className="py-1.5 pr-3"><QuoteState quote={q} today={today} cheapest={cheapest} /></td>
            {onWithdraw && (
              <td className="py-1.5 text-right">
                {q.status === 'ACTIVE' && <button type="button" className="text-red-800 underline" aria-label={`Retirer le devis de ${q.supplier_name}`} onClick={() => onWithdraw(q)}>Retirer</button>}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Devis reçus pour une demande. `open` : la demande accepte encore des devis ; `ordered` : une commande s'appuie déjà dessus ;
 * `showEmpty` : dire aussi qu'il n'y en a aucun (pour décider).
 */
export function QuotesSection({ requestId, kind, open, ordered, showEmpty = false }: {
  requestId: string
  kind: PurchaseKind
  open: boolean
  ordered: boolean
  showEmpty?: boolean
}) {
  const quotes = useQuotes(requestId)
  const settings = useSettings()
  const canOrder = useCan('purchasing.order')
  const withdraw = useWithdrawQuote()
  const [adding, setAdding] = useState(false)
  const [withdrawing, setWithdrawing] = useState<Quote | null>(null)
  const today = todayIso()
  const editable = open && canOrder
  const current = quotes.data?.filter((q) => q.status === 'ACTIVE') ?? []
  const past = quotes.data?.filter((q) => q.status !== 'ACTIVE') ?? []
  if (!editable && !showEmpty && quotes.data?.length === 0) return null
  return (
    <section aria-labelledby="devis" className="space-y-2">
      <h2 id="devis" className="font-semibold text-(--mod)">Devis</h2>
      {(editable || showEmpty) && settings.data && (
        <p className="text-xs text-slate-600">
          À partir de {formatFcfa(settings.data.highValueThreshold)}, il faut {settings.data.quotesRequired} devis de fournisseurs différents, ou une raison écrite.
        </p>
      )}
      {quotes.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : quotes.isError ? <ErrorText>{quotes.error.message}</ErrorText>
          : current.length === 0 ? <p className="text-sm text-slate-700">Aucun devis en cours.</p>
            : <QuotesTable quotes={current} today={today} onWithdraw={editable && !ordered && !withdrawing ? (q) => { withdraw.reset(); setAdding(false); setWithdrawing(q) } : undefined} />}
      {past.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-700">Devis remplacés ou retirés ({past.length})</summary>
          <QuotesTable quotes={past} today={today} />
        </details>
      )}
      {withdrawing && (
        <ReasonForm key={withdrawing.id} title="Retirer le devis" label="Pourquoi le retirer" placeholder="ex. montant mal saisi" submitLabel="Retirer le devis"
          missing="Indiquez pourquoi vous retirez ce devis."
          warning={`Le devis de ${withdrawing.supplier_name} (${formatFcfa(withdrawing.total_amount)}) ne comptera plus. Il reste visible au dossier.`}
          action={{ mutateAsync: (reason) => withdraw.mutateAsync({ id: withdrawing.id, reason }), isPending: withdraw.isPending, error: withdraw.error }}
          onDone={() => setWithdrawing(null)} />
      )}
      {editable && quotes.isSuccess && !withdrawing && (adding
        ? <QuoteForm requestId={requestId} kind={kind} quotes={quotes.data} onDone={() => setAdding(false)} />
        : <Button variant="outline" icon="plus" onClick={() => setAdding(true)}>Noter un devis</Button>)}
    </section>
  )
}
