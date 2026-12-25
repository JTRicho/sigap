import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { HrPage } from '../components/Parts'
import { monthText, openableMonths, PAYROLL_STATUS, PAYROLL_TONES } from '../components/payrollDisplay'
import { useOpenPayroll, usePayrolls } from '../hooks/usePayroll'
import type { PayrollRun } from '../types'

function OpenPayroll({ facilityId, runs }: { facilityId: string; runs: PayrollRun[] }) {
  const months = openableMonths(runs, todayIso())
  const [chosen, setMonth] = useState('')
  const open = useOpenPayroll()
  const navigate = useNavigate()
  if (months.length === 0) return <p className="text-sm text-slate-600">{runs.some((r) => r.status !== 'VALIDATED') ? 'Une paie est déjà en cours : la suivante s’ouvrira après sa validation.' : 'La paie suivante s’ouvrira au début du mois prochain.'}</p>
  const month = months.includes(chosen) ? chosen : months[0]
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        {months.length > 1 && <SelectField label="Première paie faite dans SIGAP" placeholder={null} value={month} options={months.map((m) => ({ value: m, label: monthText(m) }))} onChange={(e) => setMonth(e.target.value)} />}
        <Button variant="module" disabled={open.isPending} onClick={() => open.mutate({ facilityId, month }, { onSuccess: (id) => navigate(`/personnel/paie/${id}`) })}>{open.isPending ? 'Calcul…' : `Préparer la paie de ${monthText(month)}`}</Button>
      </div>
      {open.isError && <ErrorText>{open.error.message}</ErrorText>}
    </div>
  )
}

/** Les paies, mois par mois. */
export function PayrollPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canPrepare = useCan('hr.prepare_payroll')
  const query = usePayrolls(facilityId)
  return (
    <HrPage title="paie">
      <div className="space-y-4">
        <Hint>
          <p>Les ressources humaines préparent la paie du mois, le directeur financier la valide. SIGAP la calcule d’après les contrats, les absences et les heures supplémentaires acceptées.</p>
          <p>Une paie validée ne change plus : une correction passe dans la paie du mois suivant. Les prestataires n’y sont pas, ils présentent des factures.</p>
        </Hint>
        <p><Link to="/personnel/paie/taux" className="font-medium text-(--mod) underline">Réglages de la paie : CNSS, impôt, redevance</Link></p>
        <Loaded query={query}>
          {(runs) => (
            <>
              {canPrepare && <OpenPayroll facilityId={facilityId} runs={runs} />}
              {runs.length === 0 ? <p className="text-slate-600">Aucune paie pour le moment.</p> : (
                <div className="overflow-x-auto">
                  <table aria-label="Paies" className="w-full max-w-5xl text-left text-sm">
                    <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-2 pr-3 font-medium">Mois</th><th className="py-2 pr-3 font-medium">État</th>{['Agents', 'Brut', 'Net à payer', 'Coût total'].map((h) => <th key={h} className="py-2 pr-3 text-right font-medium">{h}</th>)}</tr></thead>
                    <tbody>
                      {runs.map((r) => (
                        <tr key={r.id} className="border-b border-slate-100">
                          <th scope="row" className="py-1.5 pr-3 font-normal"><Link to={`/personnel/paie/${r.id}`} className="font-medium text-(--mod) underline">{monthText(r.month)}</Link></th>
                          <td className="py-1.5 pr-3"><Badge tone={PAYROLL_TONES[r.status]}>{PAYROLL_STATUS[r.status]}</Badge></td><td className="py-1.5 pr-3 text-right">{r.employees}</td>
                          {[r.gross, r.net, r.gross + r.employer_cost].map((n, i) => <td key={i} className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(n)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Loaded>
      </div>
    </HrPage>
  )
}
