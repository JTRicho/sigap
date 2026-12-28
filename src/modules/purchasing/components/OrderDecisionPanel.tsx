import { useRef, useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useDecideOrder } from '../hooks/useOrders'
import type { PurchaseOrder } from '../types'
import { ErrorText } from './Parts'
import { formatFcfa } from './purchasingDisplay'
import { orderAwaitingText } from './purchasingChecks'

/** Accord ou refus d'une commande qui dépasse le montant validé de sa demande. */
export function OrderDecisionPanel({ order }: { order: PurchaseOrder }) {
  const { user } = useAuth()
  const finance = useCan('purchasing.approve')
  const direction = useCan('purchasing.approve_high')
  const decide = useDecideOrder()
  const [decision, setDecision] = useState<'APPROVED' | 'REFUSED' | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // On décide sur la version qu'on a lue : si elle change à l'écran, il faut la faire relire.
  const [readVersion, setReadVersion] = useState(order.updated_at)
  const changed = readVersion !== order.updated_at && !decide.isPending
  const inFlight = useRef(false)
  const amount = order.approval_amount ?? order.total_amount
  // Sur sa propre demande, le directeur ne parle qu'au titre de la direction (règle de la base).
  const own = order.requested_by === user?.userId
  const mineIs = finance && !own && order.missing.includes('FINANCE') ? 'FINANCE' : direction ? 'DIRECTION' : null
  const left = order.missing.filter((c) => c !== mineIs)
  const next = left.length > 0 ? orderAwaitingText({ missing: left }) : null
  const message = error ?? decide.error?.message

  function send() {
    if (inFlight.current || changed) return
    if (!decision) return setError('Choisissez votre décision.')
    if (decision === 'REFUSED' && !reason.trim()) return setError('Indiquez le motif du refus.')
    setError(null)
    inFlight.current = true
    decide.mutateAsync({ id: order.id, decision, reason, expectedUpdatedAt: readVersion })
      .catch(() => undefined).finally(() => { inFlight.current = false })
  }

  const choices = [
    { value: 'APPROVED' as const, label: 'Valider', hint: next ? `Il faudra encore ${next}.` : 'La commande pourra partir chez le fournisseur.' },
    { value: 'REFUSED' as const, label: 'Refuser', hint: 'Définitif : le responsable des achats devra faire une autre commande.' },
  ]
  return (
    <section aria-labelledby="decision" className="space-y-3 rounded-sm border-2 border-(--mod) p-4">
      <h2 id="decision" className="font-semibold text-(--mod)">Votre décision</h2>
      <p className="text-sm">
        Vous validez <strong>{formatFcfa(amount)}</strong> pour toutes les commandes de cette demande, au lieu de {formatFcfa(order.request_total)}.
      </p>
      <form noValidate aria-label="Décision sur la commande" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        <fieldset disabled={decide.isPending} className="space-y-1 text-sm">
          <legend className="sr-only">Décision</legend>
          {choices.map((c) => (
            <label key={c.value} className="flex items-baseline gap-2">
              <input type="radio" name="decision" value={c.value} checked={decision === c.value} onChange={() => setDecision(c.value)} />
              <span><strong>{c.label}</strong> <span className="text-slate-600">{c.hint}</span></span>
            </label>
          ))}
        </fieldset>
        <TextAreaField label={decision === 'REFUSED' ? 'Motif du refus' : 'Remarque (facultative pour valider)'} rows={2} maxLength={300} className="max-w-2xl"
          value={reason} disabled={decide.isPending} onChange={(e) => setReason(e.target.value)} />
        {message && !changed && <ErrorText>{message}</ErrorText>}
        {changed ? (
          <div role="status" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>La commande a changé depuis que vous l’avez ouverte. Relisez-la avant de décider.</p>
            <Button variant="outline" onClick={() => { setReadVersion(order.updated_at); setDecision(''); decide.reset() }}>J’ai relu la commande</Button>
          </div>
        ) : (
          <Button type="submit" variant="module" disabled={decide.isPending}>{decide.isPending ? 'Envoi…' : 'Enregistrer ma décision'}</Button>
        )}
      </form>
    </section>
  )
}
