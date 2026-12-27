import type { ReactNode } from 'react'
import { formatDate } from '@/core/format/dates'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'

export interface SheetData {
  title: string
  number: string
  facility: string
  supplier: string
  /** Salaire ou avance d'un agent, et non facture d'un fournisseur. */
  staff?: boolean
  /** Remboursement d'un patient. */
  refund?: boolean
  amount: number
  facts: [string, string][]
  /** Factures payées, avec leur montant quand il est connu. */
  invoices: { reference: string; date: string | null; amount: number | null }[]
  /** Cases de signature. */
  signatures: string[]
}

/** Bon à imprimer et à faire signer : ordre de paiement, ou reçu des espèces remises. */
export function PaymentSheet({ sheet: s, children }: { sheet: SheetData; children?: ReactNode }) {
  return (
    <article className="sigap-print mx-auto max-w-3xl space-y-4 text-sm text-slate-900">
      <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <p className="text-base font-semibold">{s.facility}</p>
        <div className="text-right"><p className="text-lg font-semibold">{s.title}</p><p className="font-mono">{s.number}</p></div>
      </header>
      {children}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-slate-600">{s.refund ? 'Patient' : s.staff ? 'Agent' : 'Fournisseur'}</dt><dd className="font-semibold">{s.supplier}</dd>
        <dt className="text-slate-600">Montant</dt><dd className="text-lg font-semibold">{formatFcfa(s.amount)}</dd>
        {s.facts.map(([label, value]) => <div key={label} className="contents"><dt className="text-slate-600">{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <section>
        <h2 className="font-semibold">{s.staff || s.refund ? 'Objet' : 'Factures payées'}</h2>
        <ul>{s.invoices.map((i) => <li key={i.reference}>{i.reference}{i.date && ` du ${formatDate(i.date)}`}{i.amount !== null && ` : ${formatFcfa(i.amount)}`}</li>)}</ul>
      </section>
      <div className="grid break-inside-avoid grid-cols-3 gap-4 pt-4">
        {s.signatures.map((who) => <div key={who} className="h-28 border border-slate-400 p-2 text-xs">{who}</div>)}
      </div>
    </article>
  )
}
