import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { saveCsv } from '@/modules/accounting/components/csv'
import { LinkButton, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { inView, type StaffView } from '../components/hrChecks'
import { CATEGORY_LABELS, CONTRACT_LABELS, PROFILE_LABELS } from '../components/hrDisplay'
import { HrPage } from '../components/Parts'
import { useStaff } from '../hooks/useHr'
import type { StaffRow } from '../types'

const VIEWS: { value: StaffView; label: string }[] = [{ value: 'PRESENT', label: 'Présents' }, { value: 'GONE', label: 'Partis' }, { value: 'ALL', label: 'Tous' }]

function exportStaff(rows: StaffRow[], salaries: boolean) {
  saveCsv(`personnel-${todayIso()}`, [
    ['Matricule', (r) => r.employee_number], ['Nom', (r) => r.last_name], ['Prénom', (r) => r.first_name], ['Profil', (r) => PROFILE_LABELS[r.pay_profile]], ['Poste', (r) => r.position_name], ['Catégorie', (r) => CATEGORY_LABELS[r.category]],
    ['Service', (r) => r.service_name], ['Responsable', (r) => r.manager_name], ['Embauche', (r) => formatDate(r.hire_date)], ['Départ', (r) => formatDate(r.departure_date)],
    ['Contrat', (r) => r.contract_type && CONTRACT_LABELS[r.contract_type]], ['Fin du contrat', (r) => formatDate(r.contract_end_date)],
    ...(salaries ? [['Salaire de base', (r: StaffRow) => r.base_salary] as [string, (r: StaffRow) => number | null]] : []),
  ], rows)
}

/** Dossiers du personnel, présents ou partis. */
export function StaffPage() {
  const { user } = useAuth()
  const canManage = useCan('hr.manage')
  const salaries = useCan('hr.view_salary')
  const query = useStaff(user?.facilityId ?? '')
  const [view, setView] = useState<StaffView>('PRESENT')
  const [search, setSearch] = useState('')
  return (
    <HrPage title="dossiers">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Chercher" className="w-72" type="search" placeholder="nom, matricule, poste, service" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ViewSwitch label="Personnel affiché" value={view} options={VIEWS} onChange={setView} />
          {canManage && <LinkButton to="/personnel/dossiers/nouveau">Ajouter un agent</LinkButton>}
        </div>
        <Loaded query={query}>
          {(all) => {
            const rows = all.filter((r) => inView(r, view) && fold([r.employee_number, r.last_name, r.first_name, r.last_name, r.position_name, r.service_name].join(' ')).includes(fold(search.trim())))
            return (
              <>
                <div className="flex items-center gap-3 text-sm">
                  <span>{rows.length} dossier{rows.length > 1 ? 's' : ''}</span>
                  {rows.length > 0 && <Button variant="outline" onClick={() => exportStaff(rows, salaries)}>Exporter pour Excel</Button>}
                </div>
                {rows.length > 0 && (
                  <table aria-label="Dossiers du personnel" className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th className="py-2 pr-3 font-medium">Matricule</th><th className="py-2 pr-3 font-medium">Nom</th><th className="py-2 pr-3 font-medium">Poste</th><th className="py-2 pr-3 font-medium">Service</th>
                        <th className="py-2 pr-3 font-medium">Embauche</th><th className="py-2 pr-3 font-medium">Contrat du jour</th>
                        {salaries && <th className="py-2 text-right font-medium">Salaire de base</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.employee_id} className="border-b border-slate-100">
                          <td className="py-1.5 pr-3 whitespace-nowrap">{r.employee_number}</td>
                          <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/personnel/dossiers/${r.employee_id}`}>{r.last_name} {r.first_name}</Link>{' '}
                            {r.departure_date && <Badge tone={r.is_gone ? 'slate' : 'amber'}>{r.is_gone ? `Parti le ${formatDate(r.departure_date)}` : `Part le ${formatDate(r.departure_date)}`}</Badge>}</td>
                          <td className="py-1.5 pr-3">{r.position_name}</td><td className="py-1.5 pr-3">{r.service_name ?? '—'}</td><td className="py-1.5 pr-3">{formatDate(r.hire_date)}</td>
                          <td className="py-1.5 pr-3">{r.contract_type ? `${CONTRACT_LABELS[r.contract_type]}${r.contract_end_date ? ` jusqu’au ${formatDate(r.contract_end_date)}` : ''}` : 'Aucun'}{r.pay_profile === 'PROVIDER' && ' (prestataire)'} {r.has_pending_term && <Badge tone="amber">Proposition en attente</Badge>}</td>
                          {salaries && <td className="py-1.5 text-right whitespace-nowrap">{r.base_salary === null ? '—' : `${formatNumber(r.base_salary)}${r.contract_type === 'SESSIONAL' ? ' / vacation' : ''}`}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
