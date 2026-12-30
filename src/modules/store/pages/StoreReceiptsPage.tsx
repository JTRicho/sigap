import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty, formatUnitCost } from '@/modules/pharmacy/components/pharmacyDisplay'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { DeliveryNoted, Info, StorePage } from '../components/Parts'
import { PERIODS, withinCancelDays } from '../components/storeDisplay'
import { countedText } from '../components/units'
import { useCancelReceipt, useReceipt, useReceipts } from '../hooks/useStore'
import type { Receipt } from '../types'

const TH = 'py-2 pr-3 font-medium'
const TD = 'py-1.5 pr-3'

const origin = (r: Receipt) => (r.kind === 'OPENING' ? `Stock de départ${r.supplier_name ? ` (${r.supplier_name})` : ''}` : (r.supplier_name ?? '—'))
const papers = (r: Receipt) => [r.order_number && `Commande ${r.order_number}`, r.invoice_number && `Facture ${r.invoice_number}`, r.delivery_note_number && `Bon de livraison ${r.delivery_note_number}`]
  .filter(Boolean).join(' · ') || '—'

/** Entrées au magasin, les plus récentes d'abord. */
export function StoreReceiptsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canReceive = useCan('store.receive')
  const [days, setDays] = useState('30')
  const list = useReceipts(user?.facilityId ?? '', addDays(todayIso(), -Number(days || 30)))
  return (
    <StorePage title="entrées">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {canReceive && <Button variant="module" icon="plus" onClick={() => navigate('/magasin/entrees/nouvelle')}>Nouvelle entrée</Button>}
          <SelectField label="Période" className="w-56" value={days} placeholder={null} options={PERIODS} onChange={(e) => setDays(e.target.value)} />
        </div>
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : list.isError ? <p role="alert" className="text-red-800">{list.error.message}</p>
            : list.data.length === 0 ? <p className="text-slate-600">Aucune entrée sur cette période.</p> : (
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-slate-600">
                  <th className={TH}>N°</th><th className={TH}>Reçu le</th><th className={TH}>Origine</th><th className={TH}>Commande, facture ou bon</th>
                  <th className={TH}>Articles</th><th className={TH}>Reçu par</th><th className={TH}>État</th>
                </tr></thead>
                <tbody>
                  {list.data.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 align-top">
                      <td className={TD}><Link className="font-medium text-(--mod) underline" to={`/magasin/entrees/${r.id}`}>{r.receipt_number}</Link></td>
                      <td className={TD}>{formatDate(r.received_on)}</td>
                      <td className={TD}>{origin(r)}</td>
                      <td className={TD}>{papers(r)}</td>
                      <td className={TD}>{r.line_count}</td>
                      <td className={TD}>{r.received_by_name ?? '—'}</td>
                      <td className={TD}>{r.cancelled_at ? <Badge tone="red">Annulée</Badge> : <Badge tone="green">Enregistrée</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
      </div>
    </StorePage>
  )
}

/** Détail d'une entrée ; elle s'annule dans les 7 jours si rien n'en est sorti. */
export function StoreReceiptPage() {
  const { receiptId = '' } = useParams()
  const detail = useReceipt(receiptId)
  const cancel = useCancelReceipt()
  const canReceive = useCan('store.receive')
  const [cancelling, setCancelling] = useState(false)
  const [now] = useState(() => Date.now())
  const receipt = detail.data?.receipt
  const lines = detail.data?.lines ?? []
  const total = lines.reduce((sum, l) => sum + (l.unit_cost ?? 0) * l.quantity_received, 0)
  const cancellable = !!receipt && !receipt.cancelled_at && withinCancelDays(receipt.created_at, now)
    && lines.every((l) => l.quantity_available === l.quantity_received)
  return (
    <StorePage title={receipt ? `entrée ${receipt.receipt_number}` : 'entrée'}>
      {detail.isPending ? <p className="text-slate-600">Chargement…</p>
        : detail.isError ? <p role="alert" className="text-red-800">{detail.error.message}</p> : receipt && (
          <div className="max-w-5xl space-y-4">
            <DeliveryNoted />
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
              <Info label="Origine">{origin(receipt)}</Info>
              <Info label="Reçu le">{formatDate(receipt.received_on)}</Info>
              <Info label="Commande, facture ou bon">{papers(receipt)}</Info>
              <Info label="Enregistré par">{receipt.received_by_name ?? '—'}, {formatDayTime(receipt.created_at)}</Info>
              {receipt.notes && <Info label="Remarques">{receipt.notes}</Info>}
            </dl>
            {receipt.cancelled_at && (
              <p role="status" className="text-sm"><Badge tone="red">Annulée</Badge> le {formatDayTime(receipt.cancelled_at)} par {receipt.cancelled_by_name ?? '—'} : {receipt.cancel_reason}</p>
            )}
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200 text-slate-600">
                <th className={TH}>Article</th><th className={TH}>Lot</th><th className={TH}>Péremption</th><th className={TH}>Rangé à</th><th className={`${TH} text-right`}>Reçu</th>
                <th className={`${TH} text-right`}>Coût unitaire</th><th className={`${TH} text-right`}>Encore en stock</th>
              </tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100">
                    <td className={TD}><Link className="text-(--mod) underline" to={`/magasin/articles/${l.item_id}`}>{l.item_name}</Link></td>
                    <td className={TD}>{l.batch_number ?? '—'}</td>
                    <td className={TD}>{l.expiry_date ? formatDate(l.expiry_date) : '—'}</td>
                    <td className={TD}>{l.entry_code ? <span className="font-mono text-xs">{l.entry_code}</span> : 'entré sans emplacement'}</td>
                    <td className={`${TD} text-right`}>{receipt.cancelled_at ? '—' : countedText(l.quantity_received, l.unit_label, l.counted_unit, l.counted_factor)}</td>
                    <td className={`${TD} text-right`}>{l.unit_cost == null ? '—' : formatUnitCost(l.unit_cost)}</td>
                    <td className={`${TD} text-right`}>{formatQty(l.quantity_available, l.unit_label)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {total > 0 && <p className="text-sm">Valeur d’achat : <strong>{formatFcfa(Math.round(total))}</strong></p>}
            {canReceive && cancellable && (cancelling ? (
              <ReasonForm title="Annuler l’entrée" label="Motif de l’annulation" placeholder="ex. mauvaise quantité saisie" submitLabel="Annuler l’entrée"
                missing="Indiquez pourquoi vous annulez cette entrée." onDone={() => setCancelling(false)}
                warning={receipt.order_number
                  ? 'Tous ses articles sortent du stock, définitivement. Les refus et le matériel notés dans la même livraison sont annulés aussi. La commande attendra tout de nouveau : vous noterez alors la bonne livraison.'
                  : 'Tous ses articles sortent du stock, définitivement. Vous saisirez ensuite la bonne entrée.'}
                action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: receipt.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
            ) : <Button variant="outline" onClick={() => setCancelling(true)}>Annuler cette entrée…</Button>)}
            <p><Link className="text-sm underline" to="/magasin/entrees">← Toutes les entrées</Link></p>
          </div>
        )}
    </StorePage>
  )
}
