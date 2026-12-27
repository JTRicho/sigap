import { TextField } from '@/core/ui/TextField'
import type { PaymentMethod } from '../types'
import { formatFcfa, parseAmount } from './money'
import type { PaymentDraft } from './paymentDraft'

/** Mode de paiement, puis montant remis (espèces) ou référence. `amount` null : pas de montant remis à saisir. */
export function PaymentMethodFields({ name, legend = 'Mode de paiement', methods, draft, amount, onChange }: {
  name: string
  legend?: string
  methods: PaymentMethod[]
  draft: PaymentDraft
  amount: number | null
  onChange: (draft: PaymentDraft) => void
}) {
  const method = methods.find((m) => m.id === draft.methodId)
  const received = parseAmount(draft.receivedText)
  return (
    <>
      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-(--mod)">{legend}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {methods.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name={name} value={m.id} checked={m.id === draft.methodId} onChange={() => onChange({ ...draft, methodId: m.id })} className="accent-(--mod)" />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>
      {method?.method_type === 'CASH' && amount !== null ? (
        <div className="space-y-1">
          <TextField label="Montant remis (FCFA)" inputMode="numeric" autoComplete="off" value={draft.receivedText} onChange={(e) => onChange({ ...draft, receivedText: e.target.value })} />
          <p aria-live="polite" className="min-h-5 text-sm font-semibold">
            {received !== null && amount > 0 && received >= amount ? `Monnaie à rendre : ${formatFcfa(received - amount)}` : ''}
          </p>
        </div>
      ) : method?.requires_reference ? (
        <TextField label="Référence de la transaction" autoComplete="off" maxLength={100} value={draft.reference} onChange={(e) => onChange({ ...draft, reference: e.target.value })} />
      ) : null}
    </>
  )
}
