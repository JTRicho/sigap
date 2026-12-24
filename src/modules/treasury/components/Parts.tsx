import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { Badge } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { usePayments, useSettlements, useTransfers } from '../hooks/useTreasury'
import type { DocumentStatus, PaymentStatus, SupplierPayment } from '../types'
import { METHOD_LABELS, nextStep } from './treasuryChecks'

const LINKS = [
  { to: '/tresorerie/paiements', label: 'Paiements aux fournisseurs' },
  { to: '/tresorerie/assureurs', label: 'Règlements des assureurs' },
  { to: '/tresorerie/mouvements', label: 'Banque et caisse' },
]

function TreasuryNav() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const confirms = useCan('treasury.sign')
  const toSign = usePayments(facilityId, 'TO_SIGN')
  const settlements = useSettlements(facilityId)
  const transfers = useTransfers(facilityId)
  // Chacun ne voit compter que ce qui attend sa propre action.
  const mine = toSign.data?.filter((p) => p.can_sign).length ?? 0
  const waiting = (list: { status: string }[] | undefined) => (confirms ? list?.filter((d) => d.status === 'TO_CONFIRM').length ?? 0 : 0)
  const [insurers, moves] = [waiting(settlements.data), waiting(transfers.data)]
  const notes: Record<string, string> = {
    '/tresorerie/paiements': mine > 0 ? `${mine} à signer` : '',
    '/tresorerie/assureurs': insurers > 0 ? `${insurers} à confirmer` : '',
    '/tresorerie/mouvements': moves > 0 ? `${moves} à confirmer` : '',
  }
  return (
    <nav aria-label="Trésorerie" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {notes[l.to] && <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{notes[l.to]}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/** Cadre commun des écrans de la trésorerie : bandeau et onglets. */
export function TreasuryPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ModulePage color="treasury" icon="bank" title={`Trésorerie : ${title}`}>
      <TreasuryNav />
      {children}
    </ModulePage>
  )
}

const PAYMENT_BADGES: Record<PaymentStatus, ['amber' | 'green' | 'red' | 'slate', string]> = {
  TO_SIGN: ['amber', 'À signer'], TO_PAY: ['amber', 'À payer'], PAID: ['green', 'Payé'], REFUSED: ['red', 'Refusé'], CANCELLED: ['slate', 'Annulé'],
}
export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const [tone, label] = PAYMENT_BADGES[status]
  return <Badge tone={tone}>{label}</Badge>
}

const DOCUMENT_BADGES: Record<DocumentStatus, ['amber' | 'green' | 'red' | 'slate', string]> = {
  TO_CONFIRM: ['amber', 'À confirmer'], CONFIRMED: ['green', 'Confirmé'], REFUSED: ['red', 'Refusé'], CANCELLED: ['slate', 'Annulé'],
}
export function DocumentBadge({ status }: { status: DocumentStatus }) {
  const [tone, label] = DOCUMENT_BADGES[status]
  return <Badge tone={tone}>{label}</Badge>
}

export function PaymentsTable({ payments, withSupplier = true }: { payments: SupplierPayment[]; withSupplier?: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">N°</th>
          {withSupplier && <th className="py-2 pr-3 font-medium">Fournisseur et factures</th>}
          <th className="py-2 pr-3 font-medium">Moyen</th>
          <th className="py-2 pr-3 font-medium">Date</th>
          <th className="py-2 pr-3 text-right font-medium">Montant</th>
          <th className="py-2 font-medium">État</th>
        </tr>
      </thead>
      <tbody>
        {payments.map((p) => (
          <tr key={p.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3 whitespace-nowrap"><Link className="font-medium text-(--mod) underline" to={`/tresorerie/paiements/${p.id}`}>{p.payment_number}</Link></td>
            {withSupplier && <td className="py-1.5 pr-3">{p.supplier_name}<div className="text-xs text-slate-600">{p.lines.map((l) => l.supplier_reference).join(', ')}</div></td>}
            <td className="py-1.5 pr-3">{METHOD_LABELS[p.method]}{p.reference && <div className="text-xs text-slate-600">{p.reference}</div>}</td>
            <td className="py-1.5 pr-3 whitespace-nowrap">{p.paid_on ? `payé le ${formatDate(p.paid_on)}` : `préparé le ${formatTimestampDate(p.recorded_at)}`}</td>
            <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(p.amount)}</td>
            <td className="py-1.5"><PaymentBadge status={p.status} />{nextStep(p) && <div className="text-xs text-slate-600">{nextStep(p)}</div>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
