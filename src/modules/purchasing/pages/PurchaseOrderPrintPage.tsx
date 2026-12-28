import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { inPurchaseUnits, isPrintable } from '../components/orderChecks'
import { ErrorText } from '../components/Parts'
import { formatFcfa, formatNumber, paymentDaysLabel } from '../components/purchasingDisplay'
import { useOrder } from '../hooks/useOrders'
import type { OrderDetail } from '../types'

/** Bon de commande à remettre au fournisseur. */
export function PurchaseOrderPrintPage() {
  const { orderId = '' } = useParams()
  const { user } = useAuth()
  const { data, isPending, isError, isFetching, error, refetch, dataUpdatedAt } = useOrder(orderId, true)
  // Avant d'imprimer, on relit la commande : elle a pu être annulée. L'impression part une fois la relecture affichée.
  const [wanted, setWanted] = useState(0)
  const printed = useRef(0)
  const correcting = data?.order.correctable === true
  const ready = data !== undefined && isPrintable(data.order) && !correcting && !isError

  useEffect(() => {
    if (!ready || isFetching || wanted === 0 || printed.current === wanted || dataUpdatedAt < wanted) return
    printed.current = wanted
    window.print()
  }, [ready, isFetching, wanted, dataUpdatedAt])

  async function onPrint() {
    const fresh = await refetch()
    if (fresh.isSuccess && isPrintable(fresh.data.order) && !fresh.data.order.correctable) setWanted(fresh.dataUpdatedAt)
  }

  return (
    <ModulePage color="purchasing" icon="cart" title="Bon de commande"
      actions={ready ? <Button variant="ghost" disabled={isFetching} onClick={() => void onPrint()}>Imprimer</Button> : undefined}
      footer={<Link to={`/achats/commandes/${orderId}`} className="text-sm font-medium text-(--mod) underline">Retour à la commande</Link>}>
      {isPending ? <p className="text-slate-600">Chargement…</p>
        : isError ? <ErrorText>{error.message}</ErrorText>
          : correcting ? <p className="text-slate-700">Une réception annulée est à ressaisir : le bon s’imprimera ensuite, avec les bonnes quantités livrées.</p>
          : !ready ? <p className="text-slate-700">Cette commande n’est pas passée au fournisseur (pas encore signée, refusée ou annulée avant la signature) : rien à imprimer.</p>
            : <OrderSheet detail={data} printedBy={user?.displayName ?? ''} at={dataUpdatedAt} />}
    </ModulePage>
  )
}

function OrderSheet({ detail, printedBy, at }: { detail: OrderDetail; printedBy: string; at: number }) {
  const { order: o, items, supplier: s, facility: f, quote } = detail
  const stopped = o.status === 'CLOSED'
  const cancelled = o.status === 'CANCELLED'
  return (
    <article className="sigap-print mx-auto max-w-3xl space-y-4 text-sm text-slate-900">
      <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div>
          <p className="text-base font-semibold">{f?.legal_name ?? f?.name ?? '—'}</p>
          {f?.legal_name && f.legal_name !== f.name && <p className="text-xs text-slate-700">{f.name}</p>}
          {f?.address && <p className="text-xs text-slate-700">{f.address}</p>}
          {f?.phone && <p className="text-xs text-slate-700">Tél. {f.phone}</p>}
          {(f?.tax_id || f?.registration_number) && (
            <p className="text-xs text-slate-700">{[f.tax_id && `IFU : ${f.tax_id}`, f.registration_number && `RCCM : ${f.registration_number}`].filter(Boolean).join(' · ')}</p>
          )}
          {f?.email && <p className="text-xs text-slate-700">{f.email}</p>}
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">{cancelled ? 'Annulation du bon de commande' : 'Bon de commande'}</p>
          <p className="font-mono">{o.order_number}</p>
          <p>du {formatDate(o.order_date)}</p>
        </div>
      </header>
      {(stopped || cancelled) && o.ended_at && (
        <p className="border-2 border-slate-800 px-2 py-1 font-semibold">
          {cancelled
            ? `Commande annulée le ${formatTimestampDate(o.ended_at)} : ne livrez rien. Ce document annule le bon déjà reçu.`
            : `Commande arrêtée le ${formatTimestampDate(o.ended_at)} : ce qui n’a pas été livré est annulé, ne le livrez plus.`}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <p className="text-xs text-slate-600">Fournisseur</p>
          <p className="font-semibold">{o.supplier_name}</p>
          {s?.address && <p>{s.address}</p>}
          {s?.phone && <p>Tél. {s.phone}</p>}
          {s?.contact_name && <p>À l’attention de {s.contact_name}{s.contact_phone && `, ${s.contact_phone}`}</p>}
          {s?.tax_id && <p>IFU : {s.tax_id}</p>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 gap-y-0.5">
          <dt className="text-slate-600">Livraison souhaitée</dt><dd>{o.expected_on ? formatDate(o.expected_on) : 'dès que possible'}</dd>
          <dt className="text-slate-600">Lieu de livraison</dt><dd>Magasin, {f?.address ?? f?.name ?? '—'}</dd>
          {quote && <><dt className="text-slate-600">Votre devis</dt><dd>{quote.quote_reference && `${quote.quote_reference}, `}du {formatDate(quote.quoted_on)}</dd></>}
          <dt className="text-slate-600">Paiement</dt><dd>{o.payment_days == null ? 'à convenir' : o.payment_days === 0 ? 'comptant' : `à ${paymentDaysLabel(o.payment_days)}`}</dd>
          <dt className="text-slate-600">Préparé par</dt><dd>{o.ordered_by_name ?? '—'}</dd>
        </dl>
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-y border-slate-800">
            <th className="py-1 pr-3 font-semibold">Article</th>
            <th className="py-1 pr-3 text-right font-semibold">Quantité</th>
            {stopped && <th className="py-1 pr-3 text-right font-semibold">Livré</th>}
            <th className="py-1 pr-3 text-right font-semibold">Prix hors taxes</th>
            <th className="py-1 pr-3 text-right font-semibold">TVA</th>
            <th className="py-1 text-right font-semibold">Total hors taxes</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="break-inside-avoid border-b border-slate-300 align-top">
              <td className="py-1 pr-3">{i.description}{i.asked_notes && <div className="text-xs">{i.asked_notes}</div>}</td>
              <td className="py-1 pr-3 text-right">{formatNumber(i.quantity)} × {i.unit_label}</td>
              {stopped && <td className="py-1 pr-3 text-right">{inPurchaseUnits(i.units_received, i.units_per_unit)}</td>}
              <td className="py-1 pr-3 text-right whitespace-nowrap">{formatFcfa(i.unit_price)}</td>
              <td className="py-1 pr-3 text-right">{String(i.tax_rate).replace('.', ',')} %</td>
              <td className="py-1 text-right whitespace-nowrap">{formatFcfa(i.line_subtotal ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto grid w-fit break-inside-avoid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5">
        <dt>Total hors taxes</dt><dd className="text-right">{formatFcfa(o.subtotal)}</dd>
        <dt>TVA</dt><dd className="text-right">{formatFcfa(o.tax_amount)}</dd>
        {o.delivery_fee > 0 && <><dt>Livraison, taxes comprises</dt><dd className="text-right">{formatFcfa(o.delivery_fee)}</dd></>}
        <dt className="font-semibold">{stopped ? 'Total de la commande initiale' : cancelled ? 'Total annulé' : 'Total à payer'}</dt><dd className="text-right font-semibold">{formatFcfa(o.total_amount)}</dd>
      </dl>
      {o.notes && <p className="whitespace-pre-line">{o.notes}</p>}
      {!cancelled && <p>Merci d’écrire le numéro {o.order_number} sur le bon de livraison et sur la facture.</p>}
      <p className="break-inside-avoid pt-2 pb-16 text-right">{o.signed_at ? `Pour la clinique : ${o.signed_by_name ?? '—'}, accord donné le ${formatTimestampDate(o.signed_at)}. Signature et cachet` : 'Pour la clinique : nom, signature et cachet'}</p>
      <footer className="border-t border-slate-400 pt-2 text-xs text-slate-700">
        État de la commande au {formatFullDayTime(new Date(at).toISOString())}{printedBy && `, imprimé par ${printedBy}`}.
      </footer>
    </article>
  )
}
