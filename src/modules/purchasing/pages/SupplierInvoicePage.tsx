import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { PaymentsTable } from '@/modules/treasury/components/Parts'
import { useInvoicePayments } from '@/modules/treasury/hooks/useTreasury'
import { invoiceAwaitingText, isPaid, issueText } from '../components/invoiceChecks'
import { InvoiceDecisionPanel } from '../components/InvoiceDecisionPanel'
import { InvoicesTable, InvoiceStatusBadge } from '../components/InvoiceParts'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { formatFcfa, formatNumber } from '../components/purchasingDisplay'
import { ReasonForm } from '../components/ReasonForm'
import { useCancelInvoice, useInvoice, useSupplierInvoices } from '../hooks/useInvoices'
import type { InvoiceDetail, InvoiceIssue, SupplierInvoice } from '../types'

const decimals = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Une facture de fournisseur : écarts, montants, décision. */
export function SupplierInvoicePage() {
  const { invoiceId = '' } = useParams()
  return <InvoiceScreen key={invoiceId} invoiceId={invoiceId} />
}

function Issues({ invoice: i }: { invoice: SupplierInvoice }) {
  const [approved, ended] = [i.status === 'APPROVED', ['REFUSED', 'CANCELLED'].includes(i.status)]
  // Close : les écarts d'alors ; sinon ceux d'aujourd'hui.
  const issues = ended ? (i.decision_issues as unknown as InvoiceIssue[] | null) ?? [] : i.issues
  if (issues.length === 0) {
    return i.purchase_order_id && !ended
      ? <p className="text-sm text-emerald-900">Aucun écart avec la commande {i.order_number}, ce qui a été reçu et les autres factures.</p> : null
  }
  return (
    <section aria-labelledby="ecarts" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <h2 id="ecarts" className="font-semibold">{ended ? 'Écarts au moment de la décision' : approved ? 'Écarts aujourd’hui' : 'Écarts à vérifier'}</h2>
      <ul className="list-disc pl-5">{issues.map((x, n) => <li key={n}>{issueText(x)}</li>)}</ul>
    </section>
  )
}

function Lines({ detail }: { detail: InvoiceDetail }) {
  const { invoice: i, items } = detail
  const extras: [string, number][] = [['Frais de livraison', i.delivery_fee], ['AIB (acompte sur impôt)', i.aib_amount], ['Remise ou acompte déjà facturé, à déduire', -i.deduction], ['Arrondi du fournisseur', i.rounding]]
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Facturé</th>
          <th className="py-2 pr-3 text-right font-medium">Quantité</th>
          <th className="py-2 pr-3 text-right font-medium">Prix {items[0]?.price_includes_tax ? 'taxes comprises' : 'hors taxes'}</th>
          <th className="py-2 text-right font-medium">Total, taxes comprises</th>
        </tr>
      </thead>
      <tbody>
        {items.map((l) => (
          <tr key={l.id} className="border-b border-slate-100">
            <td className="py-1.5 pr-3">{l.description}</td>
            <td className="py-1.5 pr-3 text-right">{formatNumber(l.quantity)}{l.unit_label && ` × ${l.unit_label}`}</td>
            <td className="py-1.5 pr-3 text-right">{decimals.format(l.unit_price)} FCFA{l.tax_rate > 0 && ` ${l.price_includes_tax ? 'dont TVA' : '+'} ${String(l.tax_rate).replace('.', ',')} %`}</td>
            <td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(l.line_subtotal + l.line_tax)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        {extras.filter(([, amount]) => amount !== 0).map(([label, amount]) => (
          <tr key={label}><td className="py-1.5 pr-3" colSpan={3}>{label}</td><td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(amount)}</td></tr>
        ))}
        <tr className="font-semibold"><td className="py-2 pr-3" colSpan={3}>Total à payer</td><td className="py-2 text-right whitespace-nowrap">{formatFcfa(i.total_amount)}</td></tr>
        <tr className="text-xs text-slate-600"><td className="pr-3" colSpan={3}>dont TVA</td><td className="text-right whitespace-nowrap">{formatFcfa(i.tax_amount)}</td></tr>
      </tfoot>
    </table>
  )
}

function Decisions({ invoice: i }: { invoice: SupplierInvoice }) {
  const given = [
    { who: i.finance_by_name, role: 'directeur financier', at: i.finance_at, note: i.finance_note },
    { who: i.direction_by_name, role: 'directeur', at: i.direction_at, note: i.direction_note },
  ].filter((d) => d.at !== null)
  if (given.length === 0) return null
  return (
    <section aria-labelledby="accords" className="space-y-1 text-sm">
      <h2 id="accords" className="font-semibold text-(--mod)">Accords donnés</h2>
      <ul className="space-y-1">
        {given.map((d) => (
          <li key={d.role}>{d.who ?? '—'} ({d.role}), le {formatDayTime(d.at as string)}{d.note && <div className="text-slate-700">« {d.note} »</div>}</li>
        ))}
      </ul>
    </section>
  )
}

/** Pour celui qui décide : une facture déjà vue sous un autre numéro se repère ici. */
function SameSupplier({ invoice: i }: { invoice: SupplierInvoice }) {
  const others = useSupplierInvoices({ facilityId: i.facility_id, supplierId: i.supplier_id, exceptId: i.id })
  if (others.isError) return <ErrorText>Autres factures de ce fournisseur : {others.error.message}</ErrorText>
  if (!others.data || others.data.length === 0) return null
  return (
    <section aria-labelledby="autres" className="space-y-1">
      <h2 id="autres" className="text-sm font-semibold text-(--mod)">Ses dernières factures</h2>
      <InvoicesTable invoices={others.data} />
    </section>
  )
}

/** Ce qui est payé, en cours et reste à payer ; le détail pour qui lit la trésorerie. */
function Payments({ invoice: i }: { invoice: SupplierInvoice }) {
  const seesTreasury = useCan('treasury.view')
  const prepares = useCan('treasury.record')
  const payments = useInvoicePayments(i.facility_id, i.id, seesTreasury)
  const left = i.total_amount - i.paid_amount - i.in_progress_amount
  const facts: [string, number][] = [['Déjà payé', i.paid_amount], ['Paiement en cours', i.in_progress_amount], ['Reste à payer', left]]
  return (
    <section aria-labelledby="paiements" className="space-y-2">
      <h2 id="paiements" className="text-sm font-semibold text-(--mod)">Paiement</h2>
      <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">{facts.map(([label, amount]) => <div key={label}><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium">{formatFcfa(amount)}</dd></div>)}</dl>
      {payments.isError && <ErrorText>Paiements de cette facture : {payments.error.message}</ErrorText>}
      {payments.data && payments.data.length > 0 && <PaymentsTable payments={payments.data} withSupplier={false} />}
      {prepares && left > 0 && <Link to={`/tresorerie/paiements/nouveau?facture=${i.id}`} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">Payer cette facture</Link>}
    </section>
  )
}

function InvoiceScreen({ invoiceId }: { invoiceId: string }) {
  const { user } = useAuth()
  const canRecord = useCan('purchasing.record_invoice')
  const finance = useCan('purchasing.approve_invoice')
  const detail = useInvoice(invoiceId)
  const cancel = useCancelInvoice()
  const [cancelling, setCancelling] = useState(false)
  const back = <p><Link className="text-sm underline" to="/achats/factures">← Toutes les factures</Link></p>
  if (!detail.data) {
    return (
      <PurchasingPage title="Achats : facture">
        {detail.isError ? <ErrorText>{detail.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
        {back}
      </PurchasingPage>
    )
  }
  const i = detail.data.invoice
  const ended = ['REFUSED', 'CANCELLED'].includes(i.status)
  // Payée, même en partie ou bientôt : le paiement s'annule d'abord.
  const hasPayment = i.paid_amount + i.in_progress_amount > 0
  const canCancel = i.status === 'APPROVED' ? finance && !hasPayment : i.status === 'TO_APPROVE' && canRecord

  return (
    <PurchasingPage title={`Achats : facture ${i.invoice_number}`}>
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <InvoiceStatusBadge invoice={i} />
          {i.status === 'TO_APPROVE' && <span>Attend {invoiceAwaitingText(i.missing)}. Ne la payez pas encore.</span>}
          {i.status === 'APPROVED' && !isPaid(i) && <span>À payer au plus tard le {formatDate(i.due_date)}.</span>}
        </div>
        {ended && (
          <p role="status" className="rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
            {i.status === 'REFUSED' ? 'Refusée' : 'Annulée'} par {i.ended_by_name ?? '—'} le {formatDayTime(i.ended_at as string)} : {i.end_reason}
          </p>
        )}
        {i.replaces && <p className="rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">Corrige la facture {i.replaces}</p>}
        {ended && i.replaced && <p className="text-sm">Une facture corrigée a déjà été saisie à la place de celle-ci.</p>}
        <Issues invoice={i} />
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-600">Fournisseur</dt><dd>{i.supplier_name}</dd></div>
          <div><dt className="text-xs text-slate-600">Sa facture</dt><dd>{i.supplier_reference} du {formatDate(i.invoice_date)}</dd></div>
          <div><dt className="text-xs text-slate-600">À payer au plus tard le</dt><dd>{formatDate(i.due_date)}</dd></div>
          <div><dt className="text-xs text-slate-600">Saisie par</dt><dd>{i.recorded_by_name ?? '—'}, {formatDayTime(i.recorded_at)}</dd></div>
          <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Pour quoi</dt><dd>
            {i.purchase_order_id && <>Commande <Link className="text-(--mod) underline" to={`/achats/commandes/${i.purchase_order_id}`}>{i.order_number}</Link>{i.subject && ', '}</>}{i.subject}
            {!i.purchase_order_id && <span className="block text-xs text-slate-600">
              {i.pharmacy_receipt ? `La pharmacie a noté la réception ${i.pharmacy_receipt}, avec ce numéro de facture. Cela ne prouve pas le montant : comparez avec la facture papier.` : 'Sans bon de commande : vérifiez qu’elle est bien due.'}
            </span>}
          </dd></div>
          {i.notes && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Remarques</dt><dd>{i.notes}</dd></div>}
        </dl>
        <Lines detail={detail.data} />
        <Decisions invoice={i} />
        {i.status === 'APPROVED' && <Payments invoice={i} />}
        {i.can_decide && <SameSupplier invoice={i} />}
        {i.can_decide && <InvoiceDecisionPanel invoice={i} />}
        {i.status === 'APPROVED' && finance && hasPayment && <p className="text-sm text-slate-700">Pour retirer le bon à payer, annulez d’abord le paiement.</p>}
        {i.status === 'TO_APPROVE' && i.recorded_by === user?.userId && <p className="text-sm text-slate-700">Vous avez saisi cette facture : une autre personne donnera le bon à payer.</p>}
        {!cancelling && (
          <div className="flex flex-wrap items-center gap-2">
            {canCancel && <Button variant="outline" onClick={() => { cancel.reset(); setCancelling(true) }}>{i.status === 'APPROVED' ? 'Retirer le bon à payer…' : 'Annuler cette saisie…'}</Button>}
            {ended && !i.replaced && canRecord && <Link to={i.provider ? `/personnel/prestataires?corrige=${i.id}&mois=${i.provider.employee_id}/${i.provider.month}` : `/achats/factures/nouvelle?copie=${i.id}`} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">Saisir de nouveau, corrigée</Link>}
          </div>
        )}
        {cancelling && canCancel && (
          <ReasonForm title="Annuler la facture" label="Motif" placeholder="ex. mauvais montant, facture remplacée par le fournisseur" submitLabel="Annuler la facture"
            missing="Indiquez le motif." warning="La facture ne sera plus à payer. Elle reste visible, et peut être saisie de nouveau avec les bons chiffres."
            action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: i.id, reason }), isPending: cancel.isPending, error: cancel.error }}
            onDone={() => setCancelling(false)} />
        )}
        {back}
      </div>
    </PurchasingPage>
  )
}
