import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge, BatchStatusBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { formatQty, formatUnitCost } from '../components/pharmacyDisplay'
import { useCancelReceipt, useReceipt } from '../hooks/usePharmacy'
import type { BatchStatus, Receipt, ReceiptLine } from '../types'

const CANCEL_DAYS = 7

/** Rien n'a été pris dans les lots ? (indicatif : la base vérifie aussi qu'aucun autre mouvement n'a eu lieu) */
function linesIntact(lines: ReceiptLine[]): boolean {
  return lines.every((l) => l.batch_available != null && l.batch_available >= l.quantity)
}

function CancelForm({ receipt, onDone }: { receipt: Receipt; onDone: () => void }) {
  const cancel = useCancelReceipt()
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Annuler la réception" className="max-w-xl space-y-2 rounded-sm border border-red-200 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (!reason.trim()) return setError('Indiquez pourquoi vous annulez cette réception.')
      setError(null)
      setConfirming(true)
    }}>
      <TextField label="Motif de l’annulation" value={reason} maxLength={300} disabled={cancel.isPending || confirming}
        placeholder="ex. mauvaise quantité saisie" onChange={(e) => setReason(e.target.value)} />
      {(error ?? cancel.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? cancel.error?.message}</p>}
      {confirming ? (
        <div role="alertdialog" aria-label="Confirmer l’annulation" className="space-y-2 rounded-sm border border-red-300 bg-red-50 p-3">
          <p className="text-sm text-red-900">
            Tous les lots de la réception {receipt.receipt_number} sortent du stock. C’est définitif : vous saisirez ensuite la bonne réception.
          </p>
          <div className="flex gap-2">
            <Button variant="dark" disabled={cancel.isPending}
              onClick={() => cancel.mutateAsync({ receiptId: receipt.id, reason }).then(onDone, () => setConfirming(false))}>
              {cancel.isPending ? 'Envoi…' : 'Oui, annuler la réception'}
            </Button>
            {!cancel.isPending && <Button variant="outline" onClick={() => setConfirming(false)}>Revenir</Button>}
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="submit" variant="dark">Annuler la réception</Button>
          <Button variant="outline" onClick={onDone}>Fermer</Button>
        </div>
      )}
    </form>
  )
}

/** Détail d'une réception : pièces, lots reçus, annulation possible pendant 7 jours. */
export function PharmacyReceiptPage() {
  const { receiptId = '' } = useParams()
  const detail = useReceipt(receiptId)
  const canReceive = useCan('pharmacy.receive')
  const [cancelling, setCancelling] = useState(false)
  const [now] = useState(() => Date.now())

  const receipt = detail.data?.receipt
  const title = receipt ? `Pharmacie : réception ${receipt.receipt_number}` : 'Pharmacie : réception'
  const withinDelay = !!receipt && now - new Date(receipt.created_at).getTime() < CANCEL_DAYS * 86400000
  const total = detail.data?.lines.reduce<number | null>((s, l) => (s == null || l.unit_cost == null ? null : s + l.unit_cost * l.quantity), 0)

  return (
    <ModulePage color="pharmacy" icon="pill" title={title}>
      <PharmacyNav />
      {detail.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : detail.isError ? (
        <p role="alert" className="text-red-800">{detail.error.message}</p>
      ) : receipt && (
        <div className="max-w-5xl space-y-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-600">Fournisseur</dt><dd>{receipt.supplier_name ?? '—'}</dd></div>
            <div><dt className="text-xs text-slate-600">Reçu le</dt><dd>{formatDate(receipt.received_on)}</dd></div>
            <div><dt className="text-xs text-slate-600">Enregistré par</dt><dd>{receipt.received_by_name ?? '—'}, {formatDayTime(receipt.created_at)}</dd></div>
            <div><dt className="text-xs text-slate-600">Facture</dt><dd>{receipt.invoice_number ?? '—'}</dd></div>
            <div><dt className="text-xs text-slate-600">Bon de livraison</dt><dd>{receipt.delivery_note_number ?? '—'}</dd></div>
            <div><dt className="text-xs text-slate-600">Commande</dt><dd>{receipt.order_reference ?? '—'}</dd></div>
            {receipt.notes && <div className="sm:col-span-3"><dt className="text-xs text-slate-600">Remarques</dt><dd>{receipt.notes}</dd></div>}
          </dl>

          {receipt.cancelled_at && (
            <p role="status" className="text-sm">
              <Badge tone="red">Annulée</Badge> le {formatDayTime(receipt.cancelled_at)} par {receipt.cancelled_by_name ?? '—'} : {receipt.cancel_reason}
            </p>
          )}

          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-medium">Produit</th>
                <th className="py-2 pr-3 font-medium">Lot</th>
                <th className="py-2 pr-3 font-medium">Péremption</th>
                <th className="py-2 pr-3 text-right font-medium">Reçu</th>
                <th className="py-2 pr-3 text-right font-medium">Coût unitaire</th>
                <th className="py-2 font-medium">Lot aujourd’hui</th>
              </tr>
            </thead>
            <tbody>
              {detail.data.lines.map((l) => (
                <tr key={l.id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3">
                    <Link className="text-(--mod) underline" to={`/pharmacie/produits/${l.product_id}`}>{l.product_name ?? '—'}</Link>
                    <div className="text-xs text-slate-600">{l.product_code}</div>
                  </td>
                  <td className="py-1.5 pr-3">{l.batch_number}</td>
                  <td className="py-1.5 pr-3">
                    {formatDate(l.expiry_date)}
                    {l.manufactured_on && <div className="text-xs text-slate-600">fabriqué le {formatDate(l.manufactured_on)}</div>}
                  </td>
                  <td className="py-1.5 pr-3 text-right">{formatQty(l.quantity, l.dispensing_unit)}</td>
                  <td className="py-1.5 pr-3 text-right">{l.unit_cost == null ? '—' : formatUnitCost(l.unit_cost)}</td>
                  <td className="py-1.5">
                    {l.batch_status && <BatchStatusBadge status={l.batch_status as BatchStatus} />}
                    {l.batch_available != null && <div className="text-xs text-slate-600">en stock : {formatQty(l.batch_available, l.dispensing_unit)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {total != null && total > 0 && <p className="text-sm">Valeur d’achat de la réception : <strong>{formatFcfa(Math.round(total))}</strong></p>}

          {canReceive && !receipt.cancelled_at && (
            withinDelay && linesIntact(detail.data.lines) ? (
              cancelling
                ? <CancelForm receipt={receipt} onDone={() => setCancelling(false)} />
                : <Button variant="outline" onClick={() => setCancelling(true)}>Annuler cette réception…</Button>
            ) : (
              <p className="text-xs text-slate-600">
                {withinDelay
                  ? 'Des produits ont déjà été pris dans ces lots : la réception ne s’annule plus. Corrigez par une sortie ou à l’inventaire.'
                  : `Une réception ne s’annule que dans les ${CANCEL_DAYS} jours : corrigez par une sortie ou à l’inventaire.`}
              </p>
            )
          )}
          <p><Link className="text-sm underline" to="/pharmacie/receptions">← Toutes les réceptions</Link></p>
        </div>
      )}
    </ModulePage>
  )
}
