import { formatDate } from '@/core/format/dates'
import { Badge } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { Contract, Term } from '../types'
import { CONTRACT_LABELS, CONTRACT_STATUS, contractPeriod, salaryText, TERM_STATUS } from './hrDisplay'

const TONES = { TO_VALIDATE: 'amber', ACTIVE: 'green', ENDED: 'slate', REFUSED: 'red', CANCELLED: 'slate' } as const

function TermLine({ contract: c, term: t }: { contract: Contract; term: Term }) {
  const total = t.base_salary + t.allowances.reduce((sum, a) => sum + a.amount, 0)
  return (
    <li>
      À partir du {formatDate(t.effective_date)} : <strong className="font-semibold">{salaryText(c.contract_type, t.base_salary)}</strong>
      {t.weekly_hours !== null && `, ${String(t.weekly_hours).replace('.', ',')} h par semaine`}
      {t.allowances.length > 0 && ` ; primes : ${t.allowances.map((a) => `${a.name} ${formatFcfa(a.amount)}`).join(', ')} ; total ${formatFcfa(total)}`}.
      {t.reason && ` Motif : ${t.reason}.`}
      {t.term_number > 1 && t.status !== 'ACTIVE' && <> <Badge tone={TONES[t.status]}>{TERM_STATUS[t.status]}</Badge></>}
      <span className="block text-xs text-slate-600">
        {t.recorded_by_name && `Proposé par ${t.recorded_by_name}. `}
        {t.decided_by_name && `${t.status === 'REFUSED' ? 'Refusé' : 'Accepté'} par ${t.decided_by_name}. `}
        {t.decision_note && `« ${t.decision_note} »`}
      </span>
    </li>
  )
}

/** Contrats d'un agent, du plus récent au plus ancien, avec l'historique des salaires. */
export function ContractList({ contracts }: { contracts: Contract[] }) {
  if (contracts.length === 0) return <p className="text-slate-600">Aucun contrat.</p>
  return (
    <ul aria-label="Contrats" className="max-w-4xl space-y-3">
      {contracts.map((c) => (
        <li key={c.id} className="space-y-1 rounded-sm border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className="font-semibold">{CONTRACT_LABELS[c.contract_type]} {contractPeriod(c.start_date, c.end_date)}</span>
            <span className="text-slate-600">{c.contract_number}</span>
            <Badge tone={TONES[c.status]}>{CONTRACT_STATUS[c.status]}</Badge>
          </div>
          {c.trial_end_date && <p>Période d’essai jusqu’au {formatDate(c.trial_end_date)}.</p>}
          {c.ended_on && <p>Arrêté le {formatDate(c.ended_on)}{c.end_reason && ` : ${c.end_reason}`}.</p>}
          <ul className="space-y-1">{[...c.terms].reverse().map((t) => <TermLine key={t.id} contract={c} term={t} />)}</ul>
        </li>
      ))}
    </ul>
  )
}
