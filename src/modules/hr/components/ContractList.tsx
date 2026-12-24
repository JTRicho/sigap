import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useCancelTerm } from '../hooks/useHr'
import type { Contract, Term } from '../types'
import { CONTRACT_LABELS, CONTRACT_STATUS, contractPeriod, salaryText, TERM_STATUS } from './hrDisplay'

const TONES = { TO_VALIDATE: 'amber', ACTIVE: 'green', ENDED: 'slate', REFUSED: 'red', CANCELLED: 'slate' } as const

function TermLine({ contract: c, term: t, onCancel }: { contract: Contract; term: Term; onCancel: (() => void) | null }) {
  const total = t.base_salary + t.allowances.reduce((sum, a) => sum + a.amount, 0)
  return (
    <li>
      À partir du {formatDate(t.effective_date)} : <strong className="font-semibold">{salaryText(c.contract_type, t.base_salary)}</strong>
      {t.weekly_hours !== null && `, ${String(t.weekly_hours).replace('.', ',')} h par semaine`}
      {t.allowances.length > 0 && ` ; primes : ${t.allowances.map((a) => `${a.name} ${formatFcfa(a.amount)}`).join(', ')} ; total ${formatFcfa(total)}`}.
      {t.reason && ` Motif : ${t.reason}.`}
      {t.term_number > 1 && t.status !== 'ACTIVE' && <> <Badge tone={TONES[t.status]}>{t.cancelled_by ? 'Annulé' : TERM_STATUS[t.status]}</Badge></>}
      <span className="block text-xs text-slate-600">
        {t.recorded_by_name && `Proposé par ${t.recorded_by_name}. `}
        {t.decided_by_name && `${t.status === 'REFUSED' ? 'Refusé' : 'Accepté'} par ${t.decided_by_name}. `}
        {t.decision_note && `« ${t.decision_note} ». `}
        {t.cancel_reason && `Annulé par ${t.cancelled_by_name ?? 'un responsable'} : « ${t.cancel_reason} ».`}
      </span>
      {onCancel && <button type="button" className="text-(--mod) underline" onClick={onCancel}>{t.term_number === 1 ? 'Accepté par erreur : annuler ce contrat' : 'Accepté par erreur : annuler ce salaire'}</button>}
    </li>
  )
}

/** Arrêt déjà prévu, mais le contrat court encore. */
const isRunning = (c: Contract) => c.status === 'ENDED' && c.ended_on !== null && c.ended_on >= todayIso()

/** Contrats d'un agent, du plus récent au plus ancien, avec l'historique des salaires. `canCancel` : annuler ce qui a été accepté par erreur. */
export function ContractList({ contracts, canCancel = false }: { contracts: Contract[]; canCancel?: boolean }) {
  const [cancelling, setCancelling] = useState<string | null>(null)
  const cancel = useCancelTerm()
  if (contracts.length === 0) return <p className="text-slate-600">Aucun contrat.</p>
  const pending = contracts.some((c) => c.terms.some((t) => t.status === 'TO_VALIDATE'))
  return (
    <>
    {cancel.isError && <ErrorText>{cancel.error.message}</ErrorText>}
    <ul aria-label="Contrats" className="max-w-4xl space-y-3">
      {contracts.map((c) => {
        const last = canCancel && !pending && c.status === 'ACTIVE' ? c.terms.filter((t) => t.status === 'ACTIVE').at(-1) : undefined
        return (
          <li key={c.id} className="space-y-1 rounded-sm border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-semibold">{CONTRACT_LABELS[c.contract_type]} {contractPeriod(c.start_date, c.end_date)}</span>
              <span className="text-slate-600">{c.contract_number}</span>
              {isRunning(c) ? <Badge tone="green">En cours</Badge> : <Badge tone={TONES[c.status]}>{CONTRACT_STATUS[c.status]}</Badge>}
            </div>
            {c.trial_end_date && <p>Période d’essai jusqu’au {formatDate(c.trial_end_date)}.</p>}
            {c.ended_on && <p>{isRunning(c) ? 'S’arrêtera' : 'Arrêté'} le {formatDate(c.ended_on)}{c.end_reason && ` : ${c.end_reason}`}.</p>}
            <ul className="space-y-1">{[...c.terms].reverse().map((t) => <TermLine key={t.id} contract={c} term={t} onCancel={t.id === last?.id && cancelling !== last.id ? () => setCancelling(t.id) : null} />)}</ul>
            {last && cancelling === last.id && (
              <ReasonForm title="Annuler ce qui a été accepté" label="Pourquoi" placeholder="ex. un zéro de trop" submitLabel="Annuler" missing="Indiquez pourquoi vous annulez."
                warning={last.term_number === 1 ? 'Ce contrat ne comptera plus. S’il en remplaçait un autre, l’ancien reprend.' : 'Ce salaire ne comptera plus : le précédent continue.'} onDone={() => setCancelling(null)}
                action={{ mutateAsync: (reason) => cancel.mutateAsync({ termId: last.id, reason }), isPending: cancel.isPending, error: null }} />
            )}
          </li>
        )
      })}
    </ul>
    </>
  )
}
