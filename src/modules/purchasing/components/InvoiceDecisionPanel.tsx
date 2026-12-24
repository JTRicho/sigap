import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useDecideInvoice } from '../hooks/useInvoices'
import type { SupplierInvoice } from '../types'
import { invoiceAwaitingText } from './invoiceChecks'
import { ErrorText } from './Parts'
import { formatFcfa } from './purchasingDisplay'

/** « Bon à payer » ou refus d'une facture. */
export function InvoiceDecisionPanel({ invoice }: { invoice: SupplierInvoice }) {
  const finance = useCan('purchasing.approve_invoice')
  const decide = useDecideInvoice()
  const [decision, setDecision] = useState<'APPROVED' | 'REFUSED' | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // On décide sur ce qu'on a lu : facture ou écarts différents à l'écran, il faut relire.
  const version = `${invoice.updated_at}|${JSON.stringify(invoice.issues)}`
  const [read, setRead] = useState(version)
  const changed = read !== version && !decide.isPending
  const inFlight = useRef(false)
  const gaps = invoice.issues.length > 0
  const mine = finance && invoice.missing.includes('FINANCE') ? 'FINANCE' : 'DIRECTION'
  const left = invoice.missing.filter((c) => c !== mine)
  const message = error ?? decide.error?.message

  function send() {
    if (inFlight.current || changed) return
    if (!decision) return setError('Choisissez votre décision.')
    if (decision === 'REFUSED' && !reason.trim()) return setError('Indiquez le motif du refus.')
    if (decision === 'APPROVED' && gaps && !reason.trim()) return setError('Cette facture a des écarts : écrivez pourquoi elle peut être payée.')
    setError(null)
    inFlight.current = true
    decide.mutateAsync({ id: invoice.id, decision, reason, expectedUpdatedAt: invoice.updated_at, expectedIssues: invoice.issues })
      .catch(() => undefined).finally(() => { inFlight.current = false })
  }

  const choices = [
    {
      value: 'APPROVED' as const, label: 'Bon à payer',
      hint: left.length > 0 ? `Il faudra encore ${invoiceAwaitingText(left)}.` : 'La facture rejoint les sommes à payer.',
    },
    { value: 'REFUSED' as const, label: 'Refuser', hint: 'Le comptable voit votre motif et règle la question avec le fournisseur.' },
  ]
  return (
    <section aria-labelledby="decision" className="space-y-3 rounded-sm border-2 border-(--mod) p-4">
      <h2 id="decision" className="font-semibold text-(--mod)">Votre décision</h2>
      <p className="text-sm">{invoice.supplier_name} demande <strong>{formatFcfa(invoice.total_amount)}</strong>. Comparez avec la facture papier avant de décider.</p>
      <form noValidate aria-label="Décision sur la facture" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        <fieldset disabled={decide.isPending} className="space-y-1 text-sm">
          <legend className="sr-only">Décision</legend>
          {choices.map((c) => (
            <label key={c.value} className="flex items-baseline gap-2">
              <input type="radio" name="decision" value={c.value} checked={decision === c.value} onChange={() => { setDecision(c.value); setError(null) }} />
              <span><strong>{c.label}</strong> <span className="text-slate-600">{c.hint}</span></span>
            </label>
          ))}
        </fieldset>
        <TextAreaField label={decision === 'REFUSED' ? 'Motif du refus' : gaps ? 'Pourquoi payer malgré les écarts' : 'Remarque (facultative)'} rows={2} maxLength={300}
          className="max-w-2xl" value={reason} disabled={decide.isPending} onChange={(e) => { setReason(e.target.value); setError(null) }} />
        {message && !changed && <ErrorText>{message}</ErrorText>}
        {changed ? (
          <div role="status" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>La facture ou ses écarts ont changé depuis que vous l’avez ouverte. Relisez-la avant de décider.</p>
            <Button variant="outline" onClick={() => { setRead(version); setDecision(''); decide.reset() }}>J’ai relu la facture</Button>
          </div>
        ) : (
          <Button type="submit" variant="module" disabled={decide.isPending}>{decide.isPending ? 'Envoi…' : 'Enregistrer ma décision'}</Button>
        )}
      </form>
    </section>
  )
}
