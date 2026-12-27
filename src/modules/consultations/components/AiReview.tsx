import { ServiceError } from '@/core/data/serviceError'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useDecideRemark, useReviewState, useRequestReview, useReviewEnabled } from '../hooks/useReview'
import type { Decision, ReviewRemark } from '../services/reviewService'

const KINDS: Record<string, string> = { OMISSION: 'Oubli possible', INCONSISTENCY: 'À vérifier' }
const SECTIONS: Record<string, string> = {
  REASON: 'Motif ou histoire', NOTES: 'Observation', DIAGNOSIS: 'Diagnostics', PRESCRIPTION: 'Ordonnance ou soins', PLAN: 'Conduite à tenir',
}

function Remark({ remark, disabled, onDecide }: {
  remark: ReviewRemark
  disabled: boolean
  onDecide: (decision: Decision) => void
}) {
  const dismissed = remark.decision === 'DISMISSED'
  return (
    <li className={`space-y-2 rounded-sm border border-slate-200 p-3 ${dismissed ? 'bg-slate-50' : 'bg-white'}`}>
      <p className="text-xs font-semibold text-slate-600">{KINDS[remark.kind] ?? remark.kind} · {SECTIONS[remark.section] ?? remark.section}</p>
      <p className={dismissed ? 'text-slate-600' : 'font-medium text-slate-900'}>{remark.message}</p>
      <p className="text-sm text-slate-700">Pourquoi : {remark.explanation}</p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Votre avis : ${remark.message}`}>
        <Button variant={remark.decision === 'ACCEPTED' ? 'module' : 'outline'} aria-pressed={remark.decision === 'ACCEPTED'}
          disabled={disabled} onClick={() => onDecide('ACCEPTED')}>
          J’en tiens compte
        </Button>
        <Button variant={dismissed ? 'dark' : 'outline'} aria-pressed={dismissed} disabled={disabled} onClick={() => onDecide('DISMISSED')}>
          J’écarte
        </Button>
      </div>
    </li>
  )
}

/**
 * Relecture du brouillon par l'IA, à la demande du médecin et avant la signature.
 * Elle ne modifie jamais la saisie et n'empêche jamais de signer.
 */
export function AiReview({ consultationId, facilityId, version, dirty, disabled, prepare, onReload }: {
  consultationId: string
  facilityId: string
  /** Version enregistrée du brouillon affiché. */
  version: string
  /** Vrai si la saisie a changé depuis l'enregistrement. */
  dirty: boolean
  disabled: boolean
  /** Enregistre la saisie s'il le faut ; rend la version à relire, ou null si l'enregistrement est refusé. */
  prepare: () => Promise<string | null>
  /** Recharge la consultation, quand elle a changé ailleurs. */
  onReload: () => void
}) {
  const { data: enabled = false } = useReviewEnabled(facilityId)
  const state = useReviewState(consultationId, enabled)
  const request = useRequestReview(consultationId, prepare)
  const decide = useDecideRemark(consultationId)
  if (!enabled) return null

  const review = state.data?.last
  const pending = request.isPending || !!state.data?.pending
  const outdated = !!review && (dirty || review.consultation_updated_at !== version)
  const problem = request.error ?? decide.error ?? state.error

  return (
    <section aria-label="Relecture par l’IA" className="space-y-3 rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold text-slate-800">Relecture par l’IA</h3>
        <Button variant="outline" disabled={disabled} aria-disabled={pending} onClick={() => { if (!pending) request.mutate() }}>
          {pending ? 'Relecture en cours…' : review ? 'Relire à nouveau' : 'Relire avec l’IA'}
        </Button>
      </div>
      <p className="text-sm text-slate-700">
        L’IA cherche des oublis et des incohérences. Elle peut se tromper et ne voit pas tout : la décision reste la vôtre.
        Les noms et numéros connus du dossier sont masqués avant l’envoi : évitez d’en écrire d’autres dans le texte.
      </p>
      <div role="status" className="text-sm text-slate-800">
        {pending && <p>La relecture peut prendre jusqu’à deux minutes. Vous pouvez continuer à travailler.</p>}
        {review && (
          <p>
            {pending ? 'Relecture précédente' : 'Relue'} le {formatDayTime(review.requested_at)}, avec les données connues à ce moment.{' '}
            {review.remarks.length === 0
              ? 'L’IA n’a rien signalé. Cela ne garantit pas que tout est juste.'
              : `${review.remarks.length} ${review.remarks.length > 1 ? 'remarques' : 'remarque'}.`}
            {outdated && <strong className="font-semibold text-amber-900"> La consultation a changé depuis cette relecture.</strong>}
          </p>
        )}
      </div>
      {problem && (
        <div role="alert" className="text-sm text-red-800">
          <p>{problem.message}</p>
          {problem instanceof ServiceError && problem.code === '40001' && (
            <Button className="mt-2" variant="outline" onClick={onReload}>Recharger la consultation</Button>
          )}
        </div>
      )}
      {review && review.remarks.length > 0 && (
        <ol className="space-y-2">
          {review.remarks.map((remark) => (
            <Remark key={remark.id} remark={remark} disabled={disabled}
              onDecide={(decision) => { if (!decide.isPending) decide.mutate({ remarkId: remark.id, decision }) }} />
          ))}
        </ol>
      )}
    </section>
  )
}
