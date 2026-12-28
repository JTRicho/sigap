import { useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useDecideOrder, useSignOrder } from '../hooks/useOrders'
import type { PurchaseOrder } from '../types'
import { ErrorText } from './Parts'
import { formatFcfa } from './purchasingDisplay'

/** Le directeur accepte un dépassement ; le directeur financier signe le bon avant qu'il parte. */
export function OrderDecisionPanel({ order }: { order: PurchaseOrder }) {
  const signing = order.status === 'TO_SIGN'
  const accept = useDecideOrder()
  const sign = useSignOrder()
  const decide = signing ? sign : accept
  const [decision, setDecision] = useState<'YES' | 'REFUSED' | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // On décide sur la version qu'on a lue : si elle change à l'écran, il faut la faire relire.
  const [readVersion, setReadVersion] = useState(order.updated_at)
  const changed = readVersion !== order.updated_at && !decide.isPending
  const inFlight = useRef(false)
  const message = error ?? decide.error?.message

  function send() {
    if (inFlight.current || changed) return
    if (!decision) return setError('Choisissez votre décision.')
    if (decision === 'REFUSED' && !reason.trim()) return setError('Indiquez le motif du refus.')
    setError(null)
    inFlight.current = true
    const input = { id: order.id, reason, expectedUpdatedAt: readVersion }
    const sent = signing
      ? sign.mutateAsync({ ...input, decision: decision === 'YES' ? 'SIGNED' : 'REFUSED' })
      : accept.mutateAsync({ ...input, decision: decision === 'YES' ? 'APPROVED' : 'REFUSED' })
    sent.catch(() => { inFlight.current = false })
  }

  const choices = [
    signing
      ? { value: 'YES' as const, label: 'Signer', hint: 'Le bon pourra être imprimé et remis au fournisseur.' }
      : { value: 'YES' as const, label: 'Accepter', hint: 'Le directeur financier signera ensuite le bon de commande.' },
    { value: 'REFUSED' as const, label: 'Refuser', hint: 'Définitif : le responsable des achats devra faire une autre commande.' },
  ]
  return (
    <section aria-labelledby="decision" className="space-y-3 rounded-sm border-2 border-(--mod) p-4">
      <h2 id="decision" className="font-semibold text-(--mod)">{signing ? 'Votre signature' : 'Votre décision'}</h2>
      <p className="text-sm">
        {signing
          ? <>Vous signez une commande de <strong>{formatFcfa(order.total_amount)}</strong>, taxes comprises, chez {order.supplier_name}.</>
          : <>Vous acceptez <strong>{formatFcfa(order.approval_amount ?? order.total_amount)}</strong> pour toutes les commandes de cette demande, au lieu de {formatFcfa(order.request_total)}.</>}
      </p>
      <form noValidate aria-label={signing ? 'Signature du bon de commande' : 'Décision sur la commande'} className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        <fieldset disabled={decide.isPending} className="space-y-1 text-sm">
          <legend className="sr-only">Décision</legend>
          {choices.map((c) => (
            <label key={c.value} className="flex items-baseline gap-2">
              <input type="radio" name="decision" value={c.value} checked={decision === c.value} onChange={() => setDecision(c.value)} />
              <span><strong>{c.label}</strong> <span className="text-slate-600">{c.hint}</span></span>
            </label>
          ))}
        </fieldset>
        <TextAreaField label={decision === 'REFUSED' ? 'Motif du refus' : 'Remarque (facultative)'} rows={2} maxLength={300} className="max-w-2xl"
          value={reason} disabled={decide.isPending} onChange={(e) => setReason(e.target.value)} />
        {message && !changed && <ErrorText>{message}</ErrorText>}
        {changed ? (
          <div role="status" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>La commande a changé depuis que vous l’avez ouverte. Relisez-la avant de {signing ? 'signer' : 'décider'}.</p>
            <Button variant="outline" onClick={() => { setReadVersion(order.updated_at); setDecision(''); decide.reset() }}>J’ai relu la commande</Button>
          </div>
        ) : (
          <Button type="submit" variant="module" disabled={decide.isPending}>{decide.isPending ? 'Envoi…' : decision === 'YES' && signing ? 'Signer le bon de commande' : 'Enregistrer ma décision'}</Button>
        )}
      </form>
    </section>
  )
}
