import { Link } from 'react-router'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { useEmployeePayslips } from '../hooks/usePayroll'
import { Section } from './Parts'
import { monthText } from './payrollDisplay'

/** Bulletins définitifs d'un agent. */
export function PayslipList({ employeeId, title }: { employeeId: string; title: string }) {
  const query = useEmployeePayslips(employeeId)
  return (
    <Section id="bulletins" title={title}>
      <Loaded query={query}>
        {(rows) => (rows.length === 0 ? <p className="text-slate-600">Aucun bulletin validé pour le moment.</p> : (
          <ul aria-label={title} className="max-w-xl text-sm">
            {rows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-slate-100 py-1.5">
                <Link to={`/personnel/bulletins/${p.id}`} className="font-medium text-(--mod) underline">{monthText(p.month)}</Link>
                <span className="text-slate-600">{p.payslip_number}</span><span className="ml-auto whitespace-nowrap">Net : {formatFcfa(p.data.net)}</span>
              </li>
            ))}
          </ul>
        ))}
      </Loaded>
    </Section>
  )
}
