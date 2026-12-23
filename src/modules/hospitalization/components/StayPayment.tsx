import { useStayBilling } from '../hooks/useHospitalization'
import { billingText } from './stayPaymentText'

/** Paiement du séjour, pour orienter le patient ; il n'empêche jamais la sortie. */
export function StayPayment({ admissionId }: { admissionId: string }) {
  const billing = useStayBilling(admissionId)
  return (
    <p className="text-sm text-slate-700">
      <span className="font-semibold">Paiement : </span>
      {billing.data ? billingText(billing.data) : billing.isError ? 'état illisible pour l’instant' : 'chargement…'}
      <span className="text-xs text-slate-600"> (n’empêche jamais la sortie)</span>
    </p>
  )
}
