import { useRef, useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Notice, Section, TextAreaField, WriteError } from './Parts'

/** Trace d'une correction, gardée sur le dossier. */
export function CorrectedDeathNotice({ row, name }: {
  row: { death_corrected_at: string | null; death_correction_reason: string | null }
  name: string | null
}) {
  if (!row.death_corrected_at) return null
  return (
    <Notice tone="info">
      Décès déclaré par erreur, corrigé le {formatDayTime(row.death_corrected_at)} par {name ?? '—'} : {row.death_correction_reason}
    </Notice>
  )
}

export interface DeathCorrectionInput {
  version: string
  reason: string
  /** Vraie suite ; vide quand le patient est encore là. */
  outcome: string
  destination: string
  diagnosis: string
  summary: string
  followUp: string
}

/** Formulaire commun aux urgences, à l'hospitalisation et à la maternité. */
export function DeathCorrectionPanel({ title = 'Corriger un décès déclaré par erreur', version: latest, consequence, outcomes, transfer, report, pending, blocked,
  error, onReset, onSubmit, onClose }: {
  title?: string
  version: string
  /** Ce qui se passe après la correction. */
  consequence: string
  outcomes?: { label: string; options: { value: string; label: string }[] }
  /** Suite qui demande un établissement d'accueil. */
  transfer?: string
  /** Patient déjà parti d'hospitalisation : un nouveau compte rendu remplace celui du décès. */
  report?: boolean
  pending: boolean
  blocked?: boolean
  error: Error | null
  onReset: () => void
  onSubmit: (input: DeathCorrectionInput) => Promise<unknown>
  onClose: () => void
}) {
  const inFlight = useRef(false)
  // Version lue à l'ouverture : si quelqu'un modifie le dossier entre-temps, la base refuse.
  const [version, setVersion] = useState(latest)
  const [reason, setReason] = useState('')
  const [outcome, setOutcome] = useState('')
  const [destination, setDestination] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [summary, setSummary] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const transferred = transfer !== undefined && outcome === transfer

  function submit() {
    if (inFlight.current || blocked) return
    const issue = reason.trim() === '' ? 'Indiquez le motif de la correction.'
      : outcomes && outcome === '' ? `Choisissez : ${outcomes.label.toLowerCase()}.`
        : transferred && destination.trim() === '' ? 'Indiquez l’établissement d’accueil.'
          : report && diagnosis.trim() === '' ? 'Indiquez le diagnostic de sortie.'
            : report && summary.trim() === '' ? 'Rédigez le compte rendu de sortie.' : null
    setFormError(issue)
    if (issue) return
    inFlight.current = true
    onSubmit({ version, reason, outcome, destination: transferred ? destination : '', diagnosis, summary, followUp })
      .catch(() => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <Section title={title} focusOnOpen>
      <p className="text-sm text-slate-700">{consequence} Votre nom, l’heure et le motif restent notés.</p>
      <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={pending} className="space-y-3">
          <TextField label="Motif de la correction" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          {outcomes && (
            <SelectField className="max-w-sm" label={outcomes.label} placeholder="— choisir —" value={outcome} options={outcomes.options}
              onChange={(e) => setOutcome(e.target.value)} />
          )}
          {transferred && (
            <TextField label="Établissement d’accueil" maxLength={200} value={destination} onChange={(e) => setDestination(e.target.value)} />
          )}
          {report && (
            <>
              <TextField label="Diagnostic de sortie" maxLength={500} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
              <TextAreaField label="Nouveau compte rendu (remplace celui du décès)" rows={6} maxLength={5000} value={summary}
                onChange={(e) => setSummary(e.target.value)} />
              <TextAreaField label="Consignes et traitement à la maison (facultatif)" rows={3} maxLength={2000} value={followUp}
                onChange={(e) => setFollowUp(e.target.value)} />
            </>
          )}
        </fieldset>
        <WriteError message={formError} error={error} onResume={() => { setVersion(latest); onReset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={pending || blocked}>{report ? 'Signer la correction' : 'Confirmer la correction'}</Button>
          <Button variant="outline" disabled={pending} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}
