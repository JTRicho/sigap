import { useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { formatDate } from '@/core/format/dates'
import { TextField } from '@/core/ui/TextField'
import { useLastPrices, usePriceRequest, useReturnRequest } from '../hooks/usePurchasing'
import type { PurchaseRequest, RequestItem } from '../types'
import { ErrorText } from './Parts'
import { checkPrices, lineTotal, numberInput, parseWhole } from './purchasingChecks'
import { formatFcfa, formatNumber } from './purchasingDisplay'
import { ReasonForm } from './ReasonForm'

interface Props {
  request: PurchaseRequest
  items: RequestItem[]
  /** Le directeur financier a déjà donné son avis sur les prix actuels. */
  partlyApproved: boolean
  /** Prix enregistrés, ou correction abandonnée. */
  onDone: () => void
}

/**
 * Prix estimés, saisis par le responsable des achats. Si le demandeur change ses articles entre-temps, la
 * saisie repart de zéro, et on le dit ; un simple avis donné entre-temps la laisse en place.
 */
export function PricingPanel(props: Props) {
  const articles = props.items.map((i) => i.id).join()
  const [opened] = useState(articles)
  return (
    <>
      {opened !== articles && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Le demandeur vient de modifier sa demande : vos prix n’ont pas été enregistrés. Relisez les articles puis indiquez les prix.
        </p>
      )}
      <PricingForm key={articles} {...props} />
    </>
  )
}

function PricingForm({ request, items, partlyApproved, onDone }: Props) {
  const save = usePriceRequest()
  const back = useReturnRequest()
  const lastPrices = useLastPrices(request.id)
  const inFlight = useRef(false)
  const [prices, setPrices] = useState(() => items.map((i) => (i.estimated_unit_price == null ? '' : String(i.estimated_unit_price))))
  const [returning, setReturning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (n: number, text: string) => setPrices((all) => all.map((p, m) => (m === n ? text : p)))
  const next = request.missing[0] === 'MEDICAL' ? 'au médecin-chef pour avis, puis au directeur' : request.missing[0] === 'FINANCE' ? 'au directeur financier pour avis, puis au directeur' : 'au directeur'
  const first = request.status === 'TO_PRICE'
  const total = items.reduce((sum, i, n) => sum + (lineTotal({ quantity: String(i.quantity), price: prices[n] }) ?? 0), 0)
  const message = error ?? save.error?.message

  function send() {
    if (inFlight.current) return
    const problem = checkPrices(items, prices)
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    save.mutateAsync({
      id: request.id, expectedUpdatedAt: request.updated_at,
      prices: items.map((i, n) => ({ itemId: i.id, unitPrice: parseWhole(prices[n]) ?? 0 })),
      // Seulement après un échec : enregistrés, les prix ne repartent pas pendant la relecture.
    }).then(onDone, () => { inFlight.current = false })
  }

  // Enregistrés : l'écran se relit ; si la relecture échoue, on ne laisse pas croire que rien n'est parti.
  if (save.isSuccess) return <p role="status" className="text-sm">Prix enregistrés : la demande poursuit son circuit.</p>
  if (returning) {
    return (
      <ReasonForm title="Renvoyer la demande" label="Ce que le demandeur doit préciser" placeholder="ex. quel modèle, quelles dimensions ?"
        submitLabel="Renvoyer au demandeur" missing="Indiquez le motif, le demandeur le lira."
        warning="Le demandeur précisera sa demande, puis elle vous reviendra."
        action={{
          mutateAsync: (reason) => back.mutateAsync({ id: request.id, reason, expectedUpdatedAt: request.updated_at }),
          isPending: back.isPending, error: back.error,
        }}
        onDone={() => setReturning(false)} />
    )
  }
  return (
    <section aria-labelledby="prix" className="space-y-3 rounded-sm border-2 border-(--mod) p-4">
      <h2 id="prix" className="font-semibold text-(--mod)">{first ? 'Indiquer les prix' : 'Corriger les prix'}</h2>
      <p className="text-sm">Prix estimés en FCFA, taxes comprises. La demande ira ensuite {next}.</p>
      <form noValidate aria-label="Prix de la demande" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        {items.map((i, n) => {
          const last = lastPrices.data?.find((p) => p.request_item_id === i.id)
          const price = parseWhole(prices[n])
          return (
          <div key={i.id} className="grid items-end gap-x-4 gap-y-1 text-sm sm:grid-cols-12">
            <p className="sm:col-span-6 sm:pb-2">
              <strong>{i.description}</strong>, {formatNumber(i.quantity)} × {i.unit_label}
              {i.notes && <span className="block text-xs text-slate-600">{i.notes}</span>}
            </p>
            <TextField label={`Prix pour 1 ${i.unit_label}`} aria-label={`Prix pour 1 ${i.unit_label} de « ${i.description} »`} className="sm:col-span-3"
              inputMode="numeric" value={prices[n]} disabled={save.isPending} placeholder="FCFA estimé"
              onChange={(e) => set(n, numberInput(e.target.value))} />
            {last && (
              <p className="text-xs text-slate-600 sm:col-span-12">
                Dernier prix payé : {formatFcfa(last.unit_price)}, le {formatDate(last.order_date)} chez {last.supplier_name}.{' '}
                {!prices[n] && <button type="button" className="text-(--mod) underline" aria-label={`Reprendre le dernier prix de « ${i.description} »`} onClick={() => set(n, String(last.unit_price))}>Reprendre ce prix</button>}
                {price !== null && price > 3 * last.unit_price && (
                  <strong className="block text-amber-900">Ce prix dépasse trois fois le dernier : est-ce bien le prix pour 1 {i.unit_label} ?</strong>
                )}
              </p>
            )}
          </div>
          )
        })}
        <p className="rounded-sm bg-slate-50 p-3 text-sm">Total estimé, taxes comprises : <strong>{formatFcfa(total)}</strong></p>
        {partlyApproved && <p className="text-xs text-slate-700">Corriger les prix annule l’avis déjà donné par le directeur financier.</p>}
        {message && <ErrorText>{message}</ErrorText>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer les prix'}</Button>
          {first && !save.isPending && <Button variant="outline" onClick={() => { back.reset(); setReturning(true) }}>Renvoyer au demandeur…</Button>}
          {!first && !save.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
        </div>
      </form>
    </section>
  )
}
