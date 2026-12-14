import { useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { useClosePregnancy } from '../hooks/useMaternity'
import type { CloseOutcome, EndType } from '../types'
import { END_TYPE_LABELS } from './maternityDisplay'
import { Notice, Section, TextAreaField } from './Parts'

// Le décès maternel ne se déclare pas ici (admission ou sortie de salle de naissance).
const END_TYPES: EndType[] = ['MISCARRIAGE', 'TERMINATION', 'ECTOPIC', 'OTHER']

/** Clôture d'une grossesse sans accouchement ici : arrêtée, ou suivie ailleurs. */
export function ClosePregnancySection({ pregnancyId, onClosed }: { pregnancyId: string; onClosed: () => void }) {
  const close = useClosePregnancy(pregnancyId)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [outcome, setOutcome] = useState<CloseOutcome | ''>('')
  const [endType, setEndType] = useState<EndType | ''>('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  function check(): boolean {
    if (!outcome) { setFormError('Indiquez ce qui s’est passé.'); return false }
    if (outcome === 'ENDED' && !endType) { setFormError('Indiquez comment la grossesse s’est arrêtée.'); return false }
    if (reason.trim() === '') { setFormError('Indiquez le motif.'); return false }
    setFormError(null)
    return true
  }

  function submit() {
    if (inFlight.current || !outcome) return
    inFlight.current = true
    close.mutateAsync({ outcome, reason, endType: outcome === 'ENDED' ? (endType as EndType) : null })
      .then(onClosed, () => setConfirm(false)).finally(() => { inFlight.current = false })
  }

  return (
    <Section title="Clore le suivi sans accouchement">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-slate-700">Fausse couche, interruption, grossesse extra-utérine, ou suivi poursuivi ailleurs.</p>
          <Button variant="outline" className="ml-auto" onClick={() => setOpen(true)}>Clore le suivi…</Button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (check()) setConfirm(true) }}>
          <fieldset disabled={close.isPending || confirm} className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Que s’est-il passé ?" placeholder="— choisir —" value={outcome}
              options={[{ value: 'ENDED', label: 'La grossesse s’est arrêtée' }, { value: 'TRANSFERRED', label: 'Suivie ailleurs' }]}
              onChange={(e) => setOutcome(e.target.value as CloseOutcome | '')} />
            {outcome === 'ENDED' && (
              <SelectField label="Comment ?" placeholder="— choisir —" value={endType}
                options={END_TYPES.map((t) => ({ value: t, label: END_TYPE_LABELS[t] }))}
                onChange={(e) => setEndType(e.target.value as EndType | '')} />
            )}
            <TextAreaField className="sm:col-span-2" label="Motif" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </fieldset>
          {(formError || close.error) && <Notice tone="error">{formError ?? close.error?.message}</Notice>}
          {confirm ? (
            <div className="space-y-2">
              <Notice tone="info">Le suivi sera clos définitivement. Une erreur ne pourra se corriger que par avenant.</Notice>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="module" disabled={close.isPending} onClick={submit}>Confirmer la clôture</Button>
                <Button type="button" variant="outline" onClick={() => setConfirm(false)}>Retour</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="module">Clore le suivi</Button>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
            </div>
          )}
        </form>
      )}
    </Section>
  )
}
