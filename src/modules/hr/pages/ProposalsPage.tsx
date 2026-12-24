import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { MINIMUM_WAGE } from '../components/hrChecks'
import { CONTRACT_LABELS, contractPeriod, salaryText } from '../components/hrDisplay'
import { HrPage } from '../components/Parts'
import { useDecideTerm, useProposals } from '../hooks/useHr'
import type { Proposal } from '../types'

function ProposalCard({ proposal: p, decide }: { proposal: Proposal; decide: ReturnType<typeof useDecideTerm> }) {
  const { user } = useAuth()
  const canValidate = useCan('hr.validate')
  const [refusing, setRefusing] = useState(false)
  const isNew = p.term_number === 1
  const allowances = p.allowances.reduce((sum, a) => sum + a.amount, 0)
  const blocked = p.is_mine ? 'C’est votre propre contrat : un autre responsable répond.' : p.recorded_by === user?.userId ? 'Vous avez fait cette proposition : un autre responsable répond.' : null
  return (
    <li className="max-w-4xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <Link className="font-semibold text-(--mod) underline" to={`/personnel/dossiers/${p.employee_id}`}>{p.employee_name}</Link><span>{p.position_name}{p.pay_profile === 'PROVIDER' && ', prestataire payé sur facture'}</span>
        <span className="ml-auto font-medium">{isNew ? 'Nouveau contrat' : 'Changement de salaire'}</span>
      </p>
      <p>
        {isNew ? `${CONTRACT_LABELS[p.contract_type]} ${contractPeriod(p.start_date, p.end_date)}` : `Contrat ${p.contract_number} (${CONTRACT_LABELS[p.contract_type]}), à partir du ${formatDate(p.effective_date)}`}
        {isNew && p.trial_end_date && `, essai jusqu’au ${formatDate(p.trial_end_date)}`} : <strong className="font-semibold">{salaryText(p.contract_type, p.base_salary)}</strong>
        {p.weekly_hours !== null && `, ${String(p.weekly_hours).replace('.', ',')} h par semaine`}.
        {p.allowances.length > 0 && ` Primes : ${p.allowances.map((a) => `${a.name} ${formatFcfa(a.amount)}`).join(', ')}, soit ${formatFcfa(p.base_salary + allowances)} en tout.`}
      </p>
      {p.previous_salary !== null && <p>Avant : {salaryText(p.previous_type ?? p.contract_type, p.previous_salary)}{p.previous_allowances ? `, plus ${formatFcfa(p.previous_allowances)} de primes` : ''}.</p>}
      {p.reason && <p>Motif : {p.reason}.</p>}
      {p.below_minimum && <p className="text-amber-900">Attention : c’est moins que le minimum légal ({formatFcfa(MINIMUM_WAGE)} par mois pour 40 heures par semaine).</p>}
      <p className="text-xs text-slate-600">Proposé par {p.recorded_by_name ?? 'un collègue'} le {formatFullDayTime(p.recorded_at)}.</p>
      {canValidate && blocked && <p>{blocked}</p>}
      {canValidate && !blocked && !refusing && (
        <div className="flex gap-2">
          <Button variant="module" aria-label={`Accepter la proposition pour ${p.employee_name}`} disabled={decide.isPending} onClick={() => decide.mutate({ termId: p.term_id, accept: true, reason: '' })}>{decide.isPending ? 'Envoi…' : 'Accepter'}</Button>
          <Button variant="outline" aria-label={`Refuser la proposition pour ${p.employee_name}`} disabled={decide.isPending} onClick={() => setRefusing(true)}>Refuser</Button>
        </div>
      )}
      {refusing && (
        <ReasonForm title="Refuser la proposition" label="Motif du refus" placeholder="ex. montant à revoir" submitLabel="Refuser" missing="Indiquez le motif du refus." warning="Rien ne change pour cette personne. Les ressources humaines verront le motif et pourront proposer autre chose."
          onDone={() => setRefusing(false)} action={{ mutateAsync: (reason) => decide.mutateAsync({ termId: p.term_id, accept: false, reason }), isPending: decide.isPending, error: null }} />
      )}
    </li>
  )
}

/** Contrats et salaires qui attendent la réponse du directeur ou du directeur financier. */
export function ProposalsPage() {
  const { user } = useAuth()
  const query = useProposals(user?.facilityId ?? '')
  // Tenu ici : si un collègue a déjà répondu, la proposition quitte la liste mais le message reste.
  const decide = useDecideTerm()
  return (
    <HrPage title="contrats à valider">
      <div className="space-y-4">
        <Hint><p>Les ressources humaines proposent, le directeur ou le directeur financier répond : une seule réponse suffit. Un contrat ou un salaire ne compte qu’une fois accepté. Personne ne répond pour son propre contrat.</p></Hint>
        {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
        <Loaded query={query}>
          {(rows) => (rows.length === 0 ? <p className="text-slate-600">Aucune proposition n’attend de réponse.</p>
            : <ul aria-label="Propositions" className="space-y-3">{rows.map((p) => <ProposalCard key={p.term_id} proposal={p} decide={decide} />)}</ul>)}
        </Loaded>
      </div>
    </HrPage>
  )
}
