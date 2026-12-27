import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { useSuppliers } from '../hooks/usePharmacy'

/**
 * Fournisseurs qui attendent l'accord de la personne connectée : premier accord du médecin-chef
 * (« à agréer »), second accord du directeur (sauf s'il a donné le premier).
 */
export function SupplierApprovalsNotice({ withLink = false }: { withLink?: boolean }) {
  const { user } = useAuth()
  const canApprove = useCan('pharmacy.supplier_approve')
  const canConfirm = useCan('pharmacy.supplier_confirm')
  const suppliers = useSuppliers(canApprove || canConfirm)
  const me = user?.userId ?? ''
  const waiting = (suppliers.data ?? []).filter((s) => (canApprove && s.status === 'PENDING')
    || (canConfirm && s.status === 'TO_CONFIRM' && s.first_approved_by !== me))
  if (waiting.length === 0) return null
  return (
    <p role="status" className="mb-4 rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {waiting.length === 1 ? '1 fournisseur attend votre accord' : `${waiting.length} fournisseurs attendent votre accord`} :
      {' '}{waiting.map((s) => s.name).join(', ')}.
      {withLink && <> <Link to="/pharmacie/fournisseurs" className="font-medium underline">Voir les fournisseurs</Link></>}
    </p>
  )
}
