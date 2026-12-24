import { Link } from 'react-router'
import { formatDate, todayIso } from '@/core/format/dates'
import type { SupplierInvoice } from '../types'
import { invoiceAwaitingText, isOverdue, isPaid } from './invoiceChecks'
import { Badge } from './Parts'
import { formatFcfa } from './purchasingDisplay'

export function InvoiceStatusBadge({ invoice }: { invoice: Pick<SupplierInvoice, 'status' | 'due_date' | 'total_amount' | 'paid_amount'> }) {
  if (invoice.status === 'REFUSED') return <Badge tone="red">Refusée</Badge>
  if (invoice.status === 'CANCELLED') return <Badge tone="slate">Annulée</Badge>
  if (isPaid(invoice)) return <Badge tone="green">Payée</Badge>
  return <>{invoice.status === 'TO_APPROVE' ? <Badge tone="amber">À valider</Badge> : <Badge tone="green">Bon à payer</Badge>}{isOverdue(invoice, todayIso()) && <> <Badge tone="red">Échéance passée</Badge></>}</>
}

export function InvoicesTable({ invoices, withOrder = true }: { invoices: SupplierInvoice[]; withOrder?: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">N°</th>
          <th className="py-2 pr-3 font-medium">Fournisseur et sa facture</th>
          {withOrder && <th className="py-2 pr-3 font-medium">Pour quoi</th>}
          <th className="py-2 pr-3 font-medium">À payer au plus tard le</th>
          <th className="py-2 pr-3 text-right font-medium">Total</th>
          <th className="py-2 font-medium">État</th>
        </tr>
      </thead>
      <tbody>
        {invoices.map((i) => (
          <tr key={i.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3 whitespace-nowrap"><Link className="font-medium text-(--mod) underline" to={`/achats/factures/${i.id}`}>{i.invoice_number}</Link></td>
            <td className="py-1.5 pr-3">{i.supplier_name}<div className="text-xs text-slate-600">{i.supplier_reference} du {formatDate(i.invoice_date)}</div></td>
            {withOrder && <td className="py-1.5 pr-3">{i.subject ?? `Commande ${i.order_number ?? '—'}`}{i.subject && i.order_number && <div className="text-xs text-slate-600">{i.order_number}</div>}</td>}
            <td className="py-1.5 pr-3">{formatDate(i.due_date)}</td>
            <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(i.total_amount)}</td>
            <td className="py-1.5">
              <InvoiceStatusBadge invoice={i} />
              {i.status === 'APPROVED' && !isPaid(i) && i.paid_amount > 0 && <div className="text-xs text-slate-600">déjà payé : {formatFcfa(i.paid_amount)}</div>}
              {i.status === 'APPROVED' && i.in_progress_amount > 0 && <div className="text-xs text-slate-600">paiement en cours : {formatFcfa(i.in_progress_amount)}</div>}
              {i.issues.length > 0 && !isPaid(i) && <> <Badge tone="amber">{`${i.issues.length} écart${i.issues.length > 1 ? 's' : ''}`}</Badge></>}
              {i.status === 'TO_APPROVE' && <div className="text-xs text-slate-600">attend {invoiceAwaitingText(i.missing)}</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
