import { useState } from 'react'
import { useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { ChangeForm, ContractForm } from '../components/ContractForms'
import { ContractList } from '../components/ContractList'
import { AccountForm, AssignmentForm, CancelDepartureForm, DepartureForm, HireDateForm, IdentityForm } from '../components/EmployeeActions'
import { DEPARTURE_LABELS, EVENT_LABELS, PROFILE_LABELS, seniorityText } from '../components/hrDisplay'
import { IdentityFacts } from '../components/IdentityFacts'
import { Fact, HrPage, Section } from '../components/Parts'
import { PayslipList } from '../components/PayslipList'
import { Qualifications } from '../components/Qualifications'
import { useContracts, useEmployee, useHistory, useStaffRow, useWithdrawTerm } from '../hooks/useHr'
import type { Contract, Employee, StaffRow } from '../types'

function Contracts({ row, canManage }: { row: StaffRow; canManage: boolean }) {
  const canValidate = useCan('hr.validate')
  const query = useContracts(row.employee_id)
  const [open, setOpen] = useState<'NEW' | 'CHANGE' | null>(null)
  const withdraw = useWithdrawTerm()
  const content = (contracts: Contract[]) => {
    const current = contracts.find((c) => c.status === 'ACTIVE') ?? null
    const last = current?.terms.filter((t) => t.status === 'ACTIVE').at(-1)
    const pending = contracts.flatMap((c) => c.terms).find((t) => t.status === 'TO_VALIDATE')
    const free = canManage && row.departure_date === null && open === null
    return (
      <>
        {free && !pending && (
          <div className="flex gap-2">
            {last && <Button variant="outline" onClick={() => setOpen('CHANGE')}>Changer le salaire ou les primes</Button>}
            <Button variant="outline" onClick={() => setOpen('NEW')}>Proposer un {current && 'nouveau '}contrat</Button>
          </div>
        )}
        {free && pending && (
          <p className="flex flex-wrap items-center gap-3 text-sm">
            Une proposition attend la réponse du directeur ou du directeur financier.
            <Button variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(pending.id)}>Retirer la proposition</Button>
          </p>
        )}
        {withdraw.isError && <ErrorText>{withdraw.error.message}</ErrorText>}
        {open === 'NEW' && <ContractForm employeeId={row.employee_id} profile={row.pay_profile} category={row.category} hireDate={row.hire_date} current={current} onDone={() => setOpen(null)} />}
        {open === 'CHANGE' && current && last && <ChangeForm contract={current} last={last} onDone={() => setOpen(null)} />}
        <ContractList contracts={contracts} canCancel={canValidate} />
      </>
    )
  }
  return <Section id="contrats" title="Contrats et salaires"><Loaded query={query}>{content}</Loaded></Section>
}

function History({ employeeId }: { employeeId: string }) {
  const query = useHistory(employeeId)
  return (
    <Section id="historique" title="Historique">
      <Loaded query={query}>
        {(rows) => (
          <ul className="max-w-4xl space-y-1 text-sm">
            {rows.map((h) => (
              <li key={h.id}>
                {formatDate(h.event_date)} : <span className="font-medium">{EVENT_LABELS[h.event]}</span>
                {h.account_name && `, ${h.account_name}`}
                {['HIRED', 'ASSIGNMENT', 'RETURN'].includes(h.event) && `, ${[h.position_name, h.service_name, h.manager_name && `responsable : ${h.manager_name}`].filter(Boolean).join(', ')}`}
                {h.note && ` (${h.note})`}
                <span className="text-xs text-slate-600"> noté le {formatTimestampDate(h.created_at)}{h.created_by_name && ` par ${h.created_by_name}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  )
}

type Action = 'IDENTITY' | 'HIRE_DATE' | 'ASSIGNMENT' | 'ACCOUNT' | 'DEPARTURE' | 'CANCEL' | 'REHIRE'

/** Identité et actions : seulement pour qui lit les dossiers (hr.view). */
function PrivateRecord({ employee: e, row, canManage }: { employee: Employee; row: StaffRow; canManage: boolean }) {
  const [action, setAction] = useState<Action | null>(null)
  const done = () => setAction(null)
  const actions: [Action, string][] = [
    ['IDENTITY', 'Corriger le dossier'], ['HIRE_DATE', 'Corriger la date d’embauche'], ...(row.is_gone ? [] : [['ASSIGNMENT', 'Changer d’affectation']] as [Action, string][]), ['ACCOUNT', 'Compte SIGAP'],
    ...((e.departure_date ? [['CANCEL', 'Annuler le départ'], ...(row.is_gone ? [['REHIRE', 'Retour']] : [])] : [['DEPARTURE', 'Noter un départ']]) as [Action, string][]),
  ]
  return (
    <>
      {canManage && action === null && <div className="flex flex-wrap gap-2">{actions.map(([key, label]) => <Button key={key} variant="outline" onClick={() => setAction(key)}>{label}</Button>)}</div>}
      {action === 'IDENTITY' && <IdentityForm employee={e} onDone={done} />}
      {action === 'HIRE_DATE' && <HireDateForm employee={e} onDone={done} />}
      {action === 'ASSIGNMENT' && <AssignmentForm employee={e} row={row} mode="CHANGE" onDone={done} />}
      {action === 'REHIRE' && <AssignmentForm employee={e} row={row} mode="REHIRE" onDone={done} />}
      {action === 'ACCOUNT' && <AccountForm employee={e} onDone={done} />}
      {action === 'DEPARTURE' && <DepartureForm employee={e} onDone={done} />}
      {action === 'CANCEL' && <CancelDepartureForm employee={e} onDone={done} />}
      {e.departure_reason && <p className="text-sm">Raison du départ : {DEPARTURE_LABELS[e.departure_reason]}.</p>}
      <Section id="identite" title="Identité et coordonnées"><IdentityFacts employee={e} /></Section>
    </>
  )
}

function Record({ row }: { row: StaffRow }) {
  const canView = useCan('hr.view')
  const canManage = useCan('hr.manage')
  const canSalary = useCan('hr.view_salary')
  const employee = useEmployee(row.employee_id, canView)
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <strong className="text-lg">{row.first_name} {row.last_name}</strong><span>{row.employee_number}</span>
          {row.departure_date && <Badge tone={row.is_gone ? 'slate' : 'amber'}>{`${row.is_gone ? 'Parti' : 'Part'} le ${formatDate(row.departure_date)}`}</Badge>}
        </p>
        <dl className="grid max-w-5xl grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
          <Fact label="Profil">{PROFILE_LABELS[row.pay_profile]}</Fact><Fact label="Poste">{row.position_name}</Fact><Fact label="Service">{row.service_name}</Fact><Fact label="Responsable direct">{row.manager_name}</Fact>
          <Fact label="Embauche">{formatDate(row.hire_date)} ({seniorityText(row.hire_date, row.is_gone && row.departure_date ? row.departure_date : todayIso())})</Fact>
          {canView && <Fact label="Compte SIGAP">{employee.data ? employee.data.account_name ?? 'Aucun' : ''}</Fact>}
        </dl>
      </div>
      {canView && <Loaded query={employee}>{(e) => <PrivateRecord employee={e} row={row} canManage={canManage} />}</Loaded>}
      {canSalary && <Contracts row={row} canManage={canManage} />}
      {canSalary && <PayslipList employeeId={row.employee_id} title="Bulletins de paie" />}
      {canView && <Qualifications employeeId={row.employee_id} canManage={canManage} />}
      {canView && <History employeeId={row.employee_id} />}
    </div>
  )
}

/** Dossier d'un agent. Sans droit sur l'identité (directeur financier), seulement son poste et ses contrats. */
export function EmployeePage() {
  const { employeeId = '' } = useParams()
  const { user } = useAuth()
  const row = useStaffRow(user?.facilityId ?? '', employeeId)
  return <HrPage title="dossier"><Loaded query={row}>{(r) => <Record key={r.employee_id} row={r} />}</Loaded></HrPage>
}
