import { useId } from 'react'
import type { WaiverReason } from '../types'
import { WAIVER_COMMENT_MAX, WAIVER_REASON_LABELS, type WaiverDraft } from './waiverDisplay'

/** Motif (urgence / sans ressources) et explication pour le responsable. */
export function WaiverFields({ draft, onChange, disabled, forSurgery = false }: {
  draft: WaiverDraft
  onChange: (d: WaiverDraft) => void
  disabled?: boolean
  /** Forfait du bloc : l'intervention a pu être interrompue. */
  forSurgery?: boolean
}) {
  const commentId = useId()
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="sr-only">Demande de dispense</legend>
      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-(--mod)">Motif de la dispense</legend>
        <div className="space-y-1">
          {(Object.keys(WAIVER_REASON_LABELS) as WaiverReason[]).filter((r) => forSurgery || r !== 'ABORTED_SURGERY').map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm">
              <input type="radio" name="waiver-reason" value={r} checked={draft.reason === r}
                onChange={() => onChange({ ...draft, reason: r })} className="accent-(--mod)" />
              {WAIVER_REASON_LABELS[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor={commentId} className="mb-1 block text-sm font-semibold text-(--mod)">
          Situation du patient (lue par le responsable)
        </label>
        <textarea id={commentId} rows={3} maxLength={WAIVER_COMMENT_MAX} value={draft.comment}
          onChange={(e) => onChange({ ...draft, comment: e.target.value })}
          className="w-full rounded-sm border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
      </div>
    </fieldset>
  )
}
