import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Badge, ErrorText, PurchasingPage } from '../components/Parts'
import { addDays } from '../components/purchasingChecks'
import { formatNumber } from '../components/purchasingDisplay'
import { ReasonForm } from '../components/ReasonForm'
import { useCancelPurchaseReceipt, useDeliveries, useRecentReceipts } from '../hooks/useOrders'
import type { Delivery, RecentReceipt } from '../types'

const RECENT_DAYS = 30

function Expected({ delivery: d, today }: { delivery: Delivery; today: string }) {
  return (
    <li className="space-y-1 rounded-sm border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <strong>{d.supplier_name}</strong>, commande {d.order_number}
          {d.expected_on && d.expected_on < today && <> <Badge tone="amber">En retard</Badge></>}
        </p>
        {d.can_receive && (
          <Link to={`/magasin/livraisons/${d.order_id}`} aria-label={`Noter la livraison de ${d.order_number}`}
            className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 font-medium text-white">Noter la livraison</Link>
        )}
      </div>
      <p className="text-xs text-slate-600">
        Pour {d.requester_name}. {d.expected_on ? `Prévue le ${formatDate(d.expected_on)}` : 'Pas de date prévue'}, commandée le {formatDate(d.order_date)}.
      </p>
      <ul className="list-disc pl-5">
        {d.lines.filter((l) => l.quantity_left > 0).map((l) => (
          <li key={l.order_item_id}>
            {l.description} : {l.quantity_received > 0 && 'reste '}{formatNumber(l.quantity_left)} × {l.unit_label}{l.quantity_received > 0 && ` sur ${formatNumber(l.quantity_ordered)}`}
          </li>
        ))}
      </ul>
    </li>
  )
}

function Noted({ receipt: r, onCancel }: { receipt: RecentReceipt; onCancel?: () => void }) {
  return (
    <li className="space-y-1 rounded-sm border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <strong>{r.receipt_number}</strong>, {r.supplier_name}, commande {r.order_number}
          {r.cancelled_at && <> <Badge tone="red">Annulée</Badge> <span className="text-slate-700">{r.cancel_reason}</span></>}
        </p>
        {onCancel && <button type="button" className="text-red-800 underline" aria-label={`Annuler la réception ${r.receipt_number}`} onClick={onCancel}>Annuler</button>}
      </div>
      <p className="text-xs text-slate-600">
        Reçue le {formatDate(r.received_on)}, notée par {r.received_by_name}{r.delivery_note_number && `, bon de livraison ${r.delivery_note_number}`}.{r.notes && ` ${r.notes}`}
      </p>
      <ul className="list-disc pl-5">
        {r.lines.map((l, i) => (
          <li key={i}>
            {l.description} : {formatNumber(l.quantity_received)} × {l.unit_label}
            {l.quantity_rejected > 0 && `, ${formatNumber(l.quantity_rejected)} refusé${l.quantity_rejected > 1 ? 's' : ''} (${l.reject_reason})`}
          </li>
        ))}
      </ul>
    </li>
  )
}

/** Livraisons de matériel et d'articles hors stock : ce qu'on attend, ce qui vient d'être noté (refus compris). Aucun prix. */
export function PurchaseDeliveriesPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const today = todayIso()
  const all = useCan('store.receive')
  const canView = useCan('purchasing.view')
  const expected = useDeliveries(facilityId)
  const recent = useRecentReceipts(facilityId, addDays(today, -RECENT_DAYS))
  const cancel = useCancelPurchaseReceipt()
  const [cancelling, setCancelling] = useState<string | null>(null)
  return (
    <PurchasingPage title="Achats : livraisons">
      <div className="max-w-4xl space-y-6">
        <p className="text-xs text-slate-600">
          {all || canView ? 'Matériel et articles qui ne sont pas tenus en stock, et tout ce qui a été refusé à la livraison.' : 'Les livraisons de ce que vous avez demandé.'} Tout arrive au magasin : le magasinier note la livraison.
        </p>
        <section aria-labelledby="attendues" className="space-y-2">
          <h2 id="attendues" className="font-semibold text-(--mod)">Attendues</h2>
          {expected.isPending ? <p className="text-slate-600">Chargement…</p>
            : expected.isError ? <ErrorText>{expected.error.message}</ErrorText>
              : expected.data.length === 0 ? <p className="text-sm text-slate-600">Aucune livraison attendue.</p>
                : <ul className="space-y-2">{expected.data.map((d) => <Expected key={d.order_id} delivery={d} today={today} />)}</ul>}
        </section>
        <section aria-labelledby="notees" className="space-y-2">
          <h2 id="notees" className="font-semibold text-(--mod)">Notées depuis {RECENT_DAYS} jours</h2>
          {recent.isPending ? <p className="text-slate-600">Chargement…</p>
            : recent.isError ? <ErrorText>{recent.error.message}</ErrorText>
              : recent.data.length === 0 ? <p className="text-sm text-slate-600">Aucune livraison notée.</p> : (
                <ul className="space-y-2">
                  {recent.data.map((r) => (cancelling === r.receipt_id ? (
                    <li key={r.receipt_id}>
                      <ReasonForm title={`Annuler la réception ${r.receipt_number}`} label="Pourquoi l’annuler" placeholder="ex. mauvaise quantité saisie"
                        submitLabel="Annuler la réception" missing="Indiquez pourquoi vous annulez cette réception."
                        warning={`La réception ${r.receipt_number} (${r.supplier_name}) ne comptera plus. Vous pourrez ensuite noter la bonne quantité depuis « Magasin », « Livraisons ».`}
                        action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: r.receipt_id, reason }), isPending: cancel.isPending, error: cancel.error }}
                        onDone={() => setCancelling(null)} />
                    </li>
                  ) : <Noted key={r.receipt_id} receipt={r} onCancel={r.can_cancel && !cancel.isPending ? () => { cancel.reset(); setCancelling(r.receipt_id) } : undefined} />))}
                </ul>
              )}
        </section>
      </div>
    </PurchasingPage>
  )
}
