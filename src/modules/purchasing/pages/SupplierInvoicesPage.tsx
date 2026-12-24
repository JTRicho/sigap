import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { InvoicesTable } from '../components/InvoiceParts'
import { Badge, ErrorText, PurchasingPage, ViewSwitch } from '../components/Parts'
import { addDays, fold } from '../components/purchasingChecks'
import { formatFcfa } from '../components/purchasingDisplay'
import { useBalances, useInvoices, useOrdersToInvoice } from '../hooks/useInvoices'
import { INVOICES_LIMIT } from '../services/invoicesService'
import type { InvoiceView } from '../types'

const PERIODS = [
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
  { value: '730', label: '2 dernières années' },
]

const EMPTY: Record<InvoiceView, string> = {
  TO_DECIDE: 'Aucune facture n’attend votre décision.',
  REFUSED: 'Aucune facture refusée.',
  WAITING: 'Aucune facture n’attend de bon à payer.',
  DUE: 'Aucune facture à payer.',
  ALL: 'Aucune facture sur cette période.',
}

/** Ce que la clinique doit à chaque fournisseur. */
function Balances({ facilityId }: { facilityId: string }) {
  const balances = useBalances(facilityId, true)
  const seesTreasury = useCan('treasury.view')
  if (balances.isPending) return <p className="text-slate-600">Chargement…</p>
  if (balances.isError) return <ErrorText>{balances.error.message}</ErrorText>
  const due = balances.data.filter((b) => b.approved_count > 0)
  const waiting = balances.data.reduce((sum, b) => sum + b.waiting_amount, 0)
  const more = waiting > 0 && <p className="text-sm">En plus, {formatFcfa(waiting)} attendent encore un bon à payer.</p>
  if (due.length === 0) return more || null
  const total = due.reduce((sum, b) => sum + b.approved_amount, 0)
  return (
    <section aria-labelledby="dues" className="max-w-3xl space-y-1">
      <h2 id="dues" className="font-semibold text-(--mod)">Sommes à payer par fournisseur : {formatFcfa(total)}</h2>
      {more}
      <p className="text-xs text-slate-600">Ce qui est déjà payé est déduit.{seesTreasury && <> Pour payer : <Link className="underline" to="/tresorerie/paiements">Trésorerie</Link>.</>}</p>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-600">
            <th className="py-2 pr-3 font-medium">Fournisseur</th>
            <th className="py-2 pr-3 text-right font-medium">Factures</th>
            <th className="py-2 pr-3 text-right font-medium">À payer</th>
            <th className="py-2 pr-3 text-right font-medium">Échéance passée</th>
            <th className="py-2 font-medium">Première date limite</th>
          </tr>
        </thead>
        <tbody>
          {due.map((b) => (
            <tr key={b.supplier_id} className="border-b border-slate-100">
              <td className="py-1.5 pr-3">{b.supplier_name}</td>
              <td className="py-1.5 pr-3 text-right">{b.approved_count}</td>
              <td className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">{formatFcfa(b.approved_amount)}</td>
              <td className="py-1.5 pr-3 text-right whitespace-nowrap">{b.overdue_amount > 0 ? <Badge tone="red">{formatFcfa(b.overdue_amount)}</Badge> : '—'}</td>
              <td className="py-1.5">{formatDate(b.next_due_date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Commandes livrées dont le comptable attend la facture. */
function ToInvoice({ facilityId }: { facilityId: string }) {
  const orders = useOrdersToInvoice(facilityId)
  if (orders.isError) return <ErrorText>Commandes à facturer : {orders.error.message}</ErrorText>
  const delivered = orders.data?.filter((o) => o.delivered) ?? []
  if (delivered.length === 0) return null
  return (
    <section aria-labelledby="a-saisir" className="max-w-3xl space-y-1">
      <h2 id="a-saisir" className="font-semibold text-(--mod)">Livrées, facture pas encore saisie</h2>
      <ul className="space-y-1 text-sm">
        {delivered.map((o) => (
          <li key={o.order_id} className="flex flex-wrap items-baseline gap-x-3">
            <Link className="font-medium text-(--mod) underline" to={`/achats/factures/nouvelle?commande=${o.order_id}`}>Saisir la facture de {o.order_number}</Link>
            <span>{o.supplier_name}, commandée le {formatDate(o.order_date)}, environ {formatFcfa(o.amount_to_invoice)} attendus</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Refus des deux derniers mois que le comptable n'a pas encore corrigés. */
function RefusedInvoices({ facilityId }: { facilityId: string }) {
  const refused = useInvoices(facilityId, 'REFUSED', addDays(todayIso(), -60))
  if (refused.isError) return <ErrorText>Factures refusées : {refused.error.message}</ErrorText>
  const open = refused.data?.filter((i) => !i.replaced) ?? []
  if (open.length === 0) return null
  return (
    <section aria-labelledby="refusees" className="max-w-3xl space-y-1">
      <h2 id="refusees" className="font-semibold text-(--mod)">Refusées depuis moins de deux mois, à régler avec le fournisseur</h2>
      <ul className="space-y-1 text-sm">
        {open.map((i) => (
          <li key={i.id}><Link className="font-medium text-(--mod) underline" to={`/achats/factures/${i.id}`}>{i.invoice_number}</Link> {i.supplier_name}, {formatFcfa(i.total_amount)} : « {i.end_reason} »</li>
        ))}
      </ul>
    </section>
  )
}

/** Factures des fournisseurs : à valider, en attente, à payer, et toutes les autres par période. */
export function SupplierInvoicesPage() {
  const { user } = useAuth()
  const finance = useCan('purchasing.approve_invoice')
  const direction = useCan('purchasing.approve_high')
  const canRecord = useCan('purchasing.record_invoice')
  const decider = finance || direction
  const facilityId = user?.facilityId ?? ''
  const [view, setView] = useState<InvoiceView>(decider ? 'TO_DECIDE' : 'WAITING')
  const [days, setDays] = useState('90')
  const [search, setSearch] = useState('')
  const list = useInvoices(facilityId, view, addDays(todayIso(), -Number(days || 90)))
  const q = fold(search.trim())
  const shown = view === 'TO_DECIDE' ? list.data?.filter((i) => i.can_decide) : list.data
  const rows = shown?.filter((i) => !q || fold(`${i.invoice_number} ${i.supplier_reference} ${i.supplier_name} ${i.order_number ?? ''} ${i.subject ?? ''}`).includes(q))

  return (
    <PurchasingPage title="Achats : factures des fournisseurs">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Factures à afficher" value={view} onChange={setView} options={[
            ...(decider ? [{ value: 'TO_DECIDE' as const, label: 'À valider par moi' }] : []),
            { value: 'WAITING', label: 'En attente' },
            { value: 'DUE', label: 'À payer' },
            { value: 'ALL', label: 'Toutes' },
          ]} />
          {view === 'ALL' && <SelectField label="Datées depuis" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
          <TextField label="Chercher" type="search" className="w-64" value={search} placeholder="n°, fournisseur, commande, objet" onChange={(e) => setSearch(e.target.value)} />
          {canRecord && <Link to="/achats/factures/nouvelle" className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">Saisir une autre facture</Link>}
        </div>
        {canRecord && view === 'WAITING' && <RefusedInvoices facilityId={facilityId} />}
        {canRecord && view === 'WAITING' && <ToInvoice facilityId={facilityId} />}
        {view === 'DUE' && <Balances facilityId={facilityId} />}
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : list.isError ? <ErrorText>{list.error.message}</ErrorText>
            : !rows || rows.length === 0 ? <p className="text-slate-600">{q ? 'Aucune facture trouvée dans cette liste.' : EMPTY[view]}</p>
              : <InvoicesTable invoices={rows} />}
        {(list.data?.length ?? 0) >= INVOICES_LIMIT && (
          <p className="text-xs text-slate-600">Seules {INVOICES_LIMIT} factures ont été lues{view === 'ALL' ? ' : réduisez la période' : ''}.</p>
        )}
      </div>
    </PurchasingPage>
  )
}
