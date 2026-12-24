import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { useCashPayments, usePayOutCash, type useSessionPayouts } from '../hooks/useTreasury'
import type { CashPayment } from '../types'

function PayForm({ payment: p, onDone }: { payment: CashPayment; onDone: () => void }) {
  const pay = usePayOutCash()
  const [name, setName] = useState(p.beneficiary)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const message = error ?? pay.error?.message
  return (
    <form noValidate aria-label={`Payer le bon ${p.payment_number}`} className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!name.trim()) return setError('Indiquez qui a reçu les espèces.')
      setError(null)
      inFlight.current = true
      pay.mutateAsync({ id: p.id, receivedBy: name }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">Vérifiez l’identité de la personne, puis remettez-lui <strong>{formatFcfa(p.amount)}</strong>. Ensuite, ouvrez le bon dans « Espèces remises aux fournisseurs », imprimez-le et faites-le signer.</p>
      <TextField label="Personne qui reçoit les espèces" value={name} maxLength={150} disabled={pay.isPending} onChange={(e) => setName(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={pay.isPending}>{pay.isPending ? 'Envoi…' : 'J’ai remis les espèces'}</Button>
        {!pay.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Caissier : bons préparés par le comptable, à payer en espèces. Rien ne s'affiche s'il n'y en a pas. */
export function CashPaymentsToMake({ facilityId }: { facilityId: string }) {
  const allowed = useCan('cash.pay_out')
  const list = useCashPayments(facilityId, allowed)
  const [paying, setPaying] = useState<string | null>(null)
  if (list.isError) return <ErrorText>Bons à payer : {list.error.message}</ErrorText>
  if (!list.data || list.data.length === 0) return null
  return (
    <section aria-labelledby="bons-a-payer">
      <h2 id="bons-a-payer" className="font-semibold text-(--mod)">Fournisseurs à payer en espèces</h2>
      <p className="mb-2 text-sm text-slate-600">Le comptable a préparé ces bons. L’argent sort de votre tiroir.</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {list.data.map((p) => (
          <li key={p.id} className="space-y-2 py-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-mono">{p.payment_number}</span>
              <span>{p.supplier_name}, facture {p.invoices}</span>
              <span>à remettre à {p.beneficiary}</span>
              <span className="ml-auto font-mono">{formatFcfa(p.amount)}</span>
              {paying !== p.id && <Button variant="module" aria-label={`Payer ${p.payment_number}`} onClick={() => setPaying(p.id)}>Payer</Button>}
            </div>
            {paying === p.id && <PayForm payment={p} onDone={() => setPaying(null)} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Espèces remises aux fournisseurs pendant une session. Rien ne s'affiche s'il n'y en a pas. */
export function SessionPayouts({ sessionId, payouts, printable = false }: { sessionId: string; payouts: ReturnType<typeof useSessionPayouts>; printable?: boolean }) {
  if (payouts.isError) return <ErrorText>Espèces remises aux fournisseurs : {payouts.error.message}</ErrorText>
  if (!payouts.data || payouts.data.length === 0) return null
  return (
    <section aria-labelledby="sorties">
      <h2 id="sorties" className="mb-2 font-semibold text-(--mod)">Espèces remises aux fournisseurs</h2>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-slate-600">
          <tr>
            <th className="py-1.5 pr-3 font-medium">Heure</th>
            <th className="py-1.5 pr-3 font-medium">Bon</th>
            <th className="py-1.5 pr-3 font-medium">Fournisseur</th>
            <th className="py-1.5 pr-3 font-medium">Reçu par</th>
            <th className="py-1.5 text-right font-medium">Montant</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {payouts.data.map((p) => (
            <tr key={p.id} className={p.status === 'CANCELLED' ? 'text-slate-500' : ''}>
              <td className="py-1.5 pr-3">{formatDayTime(p.paid_at)}</td>
              <td className="py-1.5 pr-3 font-mono">
                {printable && p.status === 'PAID' ? <Link className="text-(--mod) underline" to={`/caisse/sorties/${sessionId}/${p.id}`}>{p.payment_number}</Link> : p.payment_number}
              </td>
              <td className="py-1.5 pr-3">{p.supplier_name}{p.status === 'CANCELLED' && <span className="block text-xs">Annulé : {p.end_reason}. L’argent est revenu dans le tiroir.</span>}</td>
              <td className="py-1.5 pr-3">{p.beneficiary}</td>
              <td className="py-1.5 text-right font-mono">{p.status === 'CANCELLED' ? <s>{formatFcfa(p.amount)}</s> : formatFcfa(p.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
