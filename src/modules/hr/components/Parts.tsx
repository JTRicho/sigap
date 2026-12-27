import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { HR_PERMISSIONS } from '@/core/navigation/modules'
import { ModulePage } from '@/core/ui/ModulePage'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { useAlerts, useProposals } from '../hooks/useHr'
import { useLeaves } from '../hooks/useLeave'
import { usePayrolls } from '../hooks/usePayroll'
import { useAdvances, useStaffPayments } from '../hooks/useStaffPay'
import { useTeam } from '../hooks/useSchedule'

const LINKS = [
  { to: '/personnel/mon-dossier', label: 'Mon dossier', anyOf: ['hr.self'] },
  { to: '/personnel/planning', label: 'Planning', anyOf: ['hr.self'] },
  { to: '/personnel/pointage', label: 'Pointage', anyOf: ['hr.self'] },
  { to: '/personnel/annuaire', label: 'Annuaire', anyOf: ['hr.self'] },
  { to: '/personnel/presences', label: 'Présences', anyOf: ['hr.view'] },
  { to: '/personnel/heures-sup', label: 'Heures sup.', anyOf: ['hr.view'] },
  { to: '/personnel/conges', label: 'Congés', anyOf: ['hr.self'] },
  { to: '/personnel/dossiers', label: 'Dossiers', anyOf: ['hr.view', 'hr.view_salary'] },
  { to: '/personnel/contrats', label: 'Contrats à valider', anyOf: ['hr.view_salary'] },
  { to: '/personnel/paie', label: 'Paie', anyOf: ['hr.view_salary'] },
  { to: '/personnel/avances', label: 'Avances', anyOf: ['hr.self'] },
  { to: '/personnel/paiements', label: 'Paiements', anyOf: ['hr.view_salary', 'hr.pay_salaries'] },
  { to: '/personnel/prestataires', label: 'Prestataires', anyOf: ['hr.view_salary', 'hr.pay_salaries'] },
  { to: '/personnel/etats', label: 'États CNSS et impôts', anyOf: ['hr.view_salary', 'hr.pay_salaries'] },
  { to: '/personnel/alertes', label: 'À faire', anyOf: ['hr.view'] },
  { to: '/personnel/reglages', label: 'Réglages', anyOf: ['hr.view'] },
]

/** Ouverts aussi au responsable d'une équipe. */
const TEAM_LINKS = ['/personnel/presences', '/personnel/heures-sup']

function HrNav() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const can = (code: string) => user?.permissions.includes(code) ?? false
  // Chacun ne voit compter que ce qui attend sa propre action.
  const proposals = useProposals(facilityId, can('hr.validate'))
  // Un responsable d'équipe n'a pas de rôle à part : c'est le dossier de ses agents qui le désigne.
  const team = useTeam(facilityId)
  const leaves = useLeaves(facilityId, { from: addDays(todayIso(), -365), to: addDays(todayIso(), 370) }, false)
  const alerts = useAlerts(facilityId, can('hr.manage'))
  const payrolls = usePayrolls(facilityId, can('hr.validate_payroll') || can('hr.prepare_payroll'))
  const advances = useAdvances(facilityId, can('hr.grant_advances'))
  const payments = useStaffPayments(facilityId, can('treasury.sign') || can('treasury.sign_direction') || can('hr.pay_salaries'))
  const notes: Record<string, number> = {
    '/personnel/contrats': proposals.data?.filter((p) => !p.is_mine && p.recorded_by !== user?.userId).length ?? 0, '/personnel/alertes': alerts.data?.length ?? 0,
    '/personnel/conges': leaves.data?.filter((l) => l.can_answer).length ?? 0, '/personnel/paie': payrolls.data?.filter((r) => r.can_validate || (r.status === 'DRAFT' && r.return_note !== null && can('hr.prepare_payroll'))).length ?? 0,
    '/personnel/avances': advances.data?.filter((a) => a.can_decide).length ?? 0, '/personnel/paiements': payments.data?.filter((p) => p.can_sign || p.can_complete).length ?? 0,
  }
  return (
    <nav aria-label="Personnel" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.filter((l) => l.anyOf.some(can) || (TEAM_LINKS.includes(l.to) && (team.data?.length ?? 0) > 0)).map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {notes[l.to] > 0 && <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{notes[l.to]}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/** Cadre commun des écrans du personnel : bandeau et onglets. Sans droit de gestion, tout s'y lit comme « Mon dossier ». */
export function HrPage({ title, children }: { title: string; children: ReactNode }) {
  const { user } = useAuth()
  const manages = HR_PERMISSIONS.some((code) => user?.permissions.includes(code))
  return (
    <ModulePage color="hr" icon={manages ? 'id-card' : 'user'} title={title === 'mon dossier' ? 'Mon dossier' : `${manages ? 'Personnel' : 'Mon dossier'} : ${title}`}>
      <HrNav />
      {children}
    </ModulePage>
  )
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium">{children || '—'}</dd></div>
}

export function Section({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3"><h2 id={id} className="font-semibold text-(--mod)">{title}</h2>{action}</div>
      {children}
    </section>
  )
}

export const FORM = 'max-w-4xl space-y-3 rounded-sm border border-slate-300 p-3'

/** Formulaire ouvert depuis une ligne d'une longue liste : la page remonte jusqu'à lui, le clavier aussi, à chaque nouvel `on`. */
export function Reveal({ on, children }: { on: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.scrollIntoView?.({ block: 'center' })
  }, [on])
  return <div ref={ref} tabIndex={-1} className="outline-none">{children}</div>
}
