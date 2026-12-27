import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { PaymentSheet } from '@/modules/treasury/components/PaymentSheet'
import { useSessionPayouts } from '@/modules/treasury/hooks/useTreasury'

/** Bon de sortie de caisse, à faire signer par celui qui a reçu les espèces. */
export function PayoutReceiptPage() {
  const { sessionId = '', paymentId = '' } = useParams()
  const { user } = useAuth()
  const payouts = useSessionPayouts(sessionId)
  const p = payouts.data?.find((x) => x.id === paymentId && x.status === 'PAID')
  return (
    <ModulePage color="cash" icon="cash" title="Bon de sortie de caisse"
      actions={p ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to="/caisse" className="text-sm font-medium text-(--mod) underline">Retour à la caisse</Link>}>
      {payouts.isError ? <p role="alert" className="text-red-800">{payouts.error.message}</p>
        : payouts.isPending ? <p className="text-slate-600">Chargement…</p>
          : !p ? <p className="text-slate-700">Ce bon est introuvable ou annulé : rien à imprimer.</p>
            : <PaymentSheet sheet={{
              title: 'Bon de sortie de caisse', number: p.payment_number, facility: user?.facilityName ?? '', supplier: p.supplier_name, staff: p.kind === 'STAFF', refund: p.kind === 'REFUND', amount: p.amount,
              facts: p.method_type === 'CASH' ? [['Espèces reçues par', p.beneficiary], ['Remises le', formatDayTime(p.paid_at)], ['Caissier', p.paid_by_name]]
                : [['Reçu par', p.beneficiary], ['Envoyé par', `${p.method_name}${p.reference ? ` (réf. ${p.reference})` : ''}`], ['Envoyé le', formatDayTime(p.paid_at)], ['Caissier', p.paid_by_name]],
              invoices: [{ reference: p.invoices, date: null, amount: null }],
              signatures: p.kind === 'REFUND' ? ['Le directeur financier', 'Le caissier', 'Reçu par le patient ou sa famille']
                : ['Le comptable', 'Le caissier', p.kind === 'STAFF' ? 'Reçu par l’agent' : 'Reçu par le fournisseur'],
            }} />}
    </ModulePage>
  )
}
