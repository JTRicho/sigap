import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { checkReceivedLines, type ReceivedLineDraft } from '../components/orderChecks'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { numberInput, parseWhole } from '../components/purchasingChecks'
import { formatNumber } from '../components/purchasingDisplay'
import { useDeliveries, useReceiveOrder } from '../hooks/useOrders'
import type { Delivery } from '../types'

const BLANK: ReceivedLineDraft = { received: '', rejected: '', rejectReason: '' }

/** Noter ce que le livreur apporte pour une commande hors pharmacie. */
export function ReceiveOrderPage() {
  const { orderId = '' } = useParams()
  const { user } = useAuth()
  const list = useDeliveries(user?.facilityId ?? '')
  // La saisie part d'une relecture, et reste à l'écran ensuite.
  const [opened, setOpened] = useState<Delivery | null>(null)
  const found = list.isFetchedAfterMount && list.isSuccess && !list.isFetching ? list.data?.find((d) => d.order_id === orderId) : undefined
  if (!opened && found) setOpened(found)
  if (opened?.can_receive) return <ReceiveForm delivery={opened} />
  const loading = list.isFetching && !opened
  return (
    <PurchasingPage title="Achats : noter une livraison">
      {loading ? <p className="text-slate-600">Chargement…</p>
        : list.isError ? <ErrorText>{list.error.message}</ErrorText>
          : <ErrorText>{opened ? 'Celui qui a passé la commande ne note pas la livraison.' : 'Cette commande n’attend plus de livraison, ou elle ne vous concerne pas.'}</ErrorText>}
      <p className="mt-3"><Link className="text-sm underline" to="/achats/livraisons">← Toutes les livraisons</Link></p>
    </PurchasingPage>
  )
}

function ReceiveForm({ delivery }: { delivery: Delivery }) {
  const navigate = useNavigate()
  const receive = useReceiveOrder()
  const today = todayIso()
  const inFlight = useRef(false)
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [receivedOn, setReceivedOn] = useState(today)
  const [deliveryNote, setDeliveryNote] = useState('')
  const [notes, setNotes] = useState('')
  const [drafts, setDrafts] = useState<Record<string, ReceivedLineDraft>>({})
  const [error, setError] = useState<string | null>(null)
  const busy = receive.isPending
  const items = delivery.lines.filter((l) => l.quantity_left > 0)
  const message = error ?? receive.error?.message
  const unsure = !error && receive.error instanceof ServiceError && receive.error.code === null

  function edited() {
    setError(null)
    if (receive.error instanceof ServiceError && receive.error.code !== null) {
      receive.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (!receivedOn || receivedOn > today || receivedOn < delivery.order_date) {
      return setError(`Date de réception : entre la commande (${formatDate(delivery.order_date)}) et aujourd’hui.`)
    }
    const problem = checkReceivedLines(items, drafts)
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    receive.mutateAsync({
      orderId: delivery.order_id, receivedOn, deliveryNoteNumber: deliveryNote, notes, submissionId,
      lines: items.map((i) => {
        const d = drafts[i.order_item_id] ?? BLANK
        return { orderItemId: i.order_item_id, received: parseWhole(d.received) ?? 0, rejected: parseWhole(d.rejected) ?? 0, rejectReason: d.rejectReason }
      }).filter((l) => l.received + l.rejected > 0),
    }).then(() => navigate('/achats/livraisons', { replace: true }), () => { inFlight.current = false })
  }

  return (
    <PurchasingPage title={`Achats : livraison de la commande ${delivery.order_number}`}>
      <form noValidate aria-label="Noter la livraison" className="max-w-4xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
        <p className="text-sm">{delivery.supplier_name}, pour {delivery.requester_name}. Comptez ce qui arrive avant de l’écrire ici.</p>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label="Reçu le" type="date" min={delivery.order_date} max={today} value={receivedOn} disabled={busy} onChange={(e) => setReceivedOn(e.target.value)} />
          <TextField label="N° du bon de livraison (facultatif)" className="sm:col-span-2" value={deliveryNote} maxLength={50} disabled={busy} onChange={(e) => setDeliveryNote(e.target.value)} />
        </div>
        <div className="space-y-3">
          {items.map((i) => {
            const d = drafts[i.order_item_id] ?? BLANK
            const change = (patch: Partial<ReceivedLineDraft>) => setDrafts((all) => ({ ...all, [i.order_item_id]: { ...(all[i.order_item_id] ?? BLANK), ...patch } }))
            return (
              <fieldset key={i.order_item_id} aria-label={i.description} className="space-y-2 rounded-sm border border-slate-200 p-3">
                <legend className="px-1 text-sm font-semibold text-slate-700">{i.description}</legend>
                <p className="text-xs text-slate-600">
                  Attendu : {formatNumber(i.quantity_left)} × {i.unit_label}{i.quantity_received > 0 && `, ${formatNumber(i.quantity_received)} déjà reçus sur ${formatNumber(i.quantity_ordered)}`}
                </p>
                <div className="grid items-end gap-3 sm:grid-cols-4">
                  <TextField label="Reçu en bon état" inputMode="numeric" value={d.received} disabled={busy} onChange={(e) => change({ received: numberInput(e.target.value) })} />
                  <TextField label="Refusé et rendu" inputMode="numeric" value={d.rejected} disabled={busy} onChange={(e) => change({ rejected: numberInput(e.target.value) })} />
                  {(parseWhole(d.rejected) ?? 0) > 0 && (
                    <TextField label="Pourquoi refusé" className="sm:col-span-2" value={d.rejectReason} maxLength={300} disabled={busy} placeholder="ex. écran cassé"
                      onChange={(e) => change({ rejectReason: e.target.value })} />
                  )}
                </div>
              </fieldset>
            )
          })}
        </div>
        <TextField label="Remarques (facultatif)" value={notes} maxLength={500} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
        {message && <ErrorText>{message}{unsure && ' L’envoi est peut-être passé : réessayez sans rien changer, ou regardez d’abord les livraisons déjà notées.'}</ErrorText>}
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer la livraison'}</Button>
          {!busy && <Link to="/achats/livraisons" className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
        </div>
      </form>
    </PurchasingPage>
  )
}
