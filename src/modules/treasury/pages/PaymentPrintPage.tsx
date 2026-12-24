import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { PaymentSheet } from '../components/PaymentSheet'
import { METHOD_LABELS, REFERENCE_LABELS } from '../components/treasuryChecks'
import { usePayment } from '../hooks/useTreasury'

/** Bon de paiement à imprimer, à classer avec les factures. */
export function PaymentPrintPage() {
  const { paymentId = '' } = useParams()
  const { user } = useAuth()
  const payment = usePayment(user?.facilityId ?? '', paymentId)
  const p = payment.data
  const ready = p !== undefined && (p.status === 'TO_PAY' || p.status === 'PAID')
  return (
    <ModulePage color="treasury" icon="bank" title="Bon à imprimer"
      actions={ready ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={`/tresorerie/paiements/${paymentId}`} className="text-sm font-medium text-(--mod) underline">Retour au paiement</Link>}>
      <Loaded query={payment}>
        {(d) => !ready ? <p className="text-slate-700">Ce paiement n’est pas signé, ou il est refusé ou annulé : rien à imprimer.</p> : (
          <PaymentSheet sheet={{
            title: d.method === 'CASH' ? 'Bon de sortie de caisse' : 'Ordre de paiement', number: d.payment_number, facility: user?.facilityName ?? '', supplier: d.supplier_name, amount: d.amount,
            facts: [
              ['Moyen', METHOD_LABELS[d.method]],
              ...(d.account_name ? [['Compte qui paie', d.account_name] as [string, string]] : []),
              ...(d.reference && d.method !== 'CASH' ? [[REFERENCE_LABELS[d.method], d.reference] as [string, string]] : []),
              ...(d.beneficiary ? [['Personne qui reçoit', d.beneficiary] as [string, string]] : []),
              ...(d.fees > 0 ? [['Frais en plus', formatFcfa(d.fees)] as [string, string]] : []),
              ['Payé le', d.paid_on ? formatDate(d.paid_on) : 'pas encore'],
              ['Préparé par', `${d.recorded_by_name ?? '—'}, le ${formatDayTime(d.recorded_at)}`],
              ...(d.finance_at ? [['Directeur financier', `${d.finance_by_name ?? '—'}, le ${formatDayTime(d.finance_at)}`] as [string, string]] : []),
              ...(d.direction_at ? [['Directeur', `${d.direction_by_name ?? '—'}, le ${formatDayTime(d.direction_at)}`] as [string, string]] : []),
              ...(d.notes ? [['Remarques', d.notes] as [string, string]] : []),
            ],
            invoices: d.lines.map((l) => ({ reference: `${l.supplier_reference} (${l.invoice_number})`, date: l.invoice_date, amount: l.amount })),
            signatures: d.method === 'CASH' ? ['Le comptable', 'Le caissier', 'Reçu par le fournisseur'] : d.direction_required ? ['Le directeur financier', 'Le directeur', 'Reçu par le fournisseur'] : ['Le comptable', 'Signature autorisée', 'Reçu par le fournisseur'],
          }} />
        )}
      </Loaded>
    </ModulePage>
  )
}
