import { Link, useParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { Loaded } from '@/modules/accounting/components/Parts'
import { PayslipSheet } from '../components/PayslipSheet'
import { usePayslip } from '../hooks/usePayroll'

/** Bulletin à lire et à imprimer ; la base ne donne que le sien, sauf droit de lire les salaires. */
export function PayslipPage() {
  const { payslipId = '' } = useParams()
  const canRead = useCan('hr.view_salary')
  const query = usePayslip(payslipId)
  return (
    <ModulePage color="hr" icon="id-card" title="Bulletin de paie"
      actions={query.data?.validated_at ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={canRead ? `/personnel/paie${query.data ? `/${query.data.run_id}` : ''}` : '/personnel/mon-dossier'} className="text-sm font-medium text-(--mod) underline">{canRead ? 'Retour à la paie' : 'Retour à mon dossier'}</Link>}>
      <Loaded query={query}>{(s) => (s ? <PayslipSheet slip={s} /> : <p className="text-slate-700">Ce bulletin est introuvable, ou il ne vous est pas ouvert.</p>)}</Loaded>
    </ModulePage>
  )
}
