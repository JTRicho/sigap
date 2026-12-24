import { useEffect, useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useCorrectReport, useSaveReport, useValidateReport } from '../hooks/useImaging'
import type { ReportText } from '../services/imagingService'
import type { ImagingItemDetail, ImagingReport } from '../types'
import { examLabel } from './imagingDisplay'
import { reportProblem, sameText } from './reportRules'

interface Props {
  item: ImagingItemDetail
  /** Brouillon en cours, ou compte rendu validé à corriger. */
  current: ImagingReport | undefined
  /** Vrai : correction d'un compte rendu validé (motif obligatoire, nouvelle version). */
  correcting?: boolean
  patientLine: string
  /** Motif de la demande, sous les yeux pendant la rédaction. */
  clinicalInfo: string
  /** Images ou PDF choisis mais pas encore joints à l'examen. */
  pendingFiles?: number
  /** Un texte non enregistré est à l'écran : ne pas fermer sans prévenir. */
  onDirty: (dirty: boolean) => void
  onDone?: () => void
  /** Repartir de ce qui est enregistré (un autre poste a modifié l'examen). */
  onReload: () => void
}

/** correcting : « qui a été prévenu » se remplit de nouveau, l'appel précédent ne portait pas sur la correction. */
function textOf(r: ImagingReport | undefined, correcting: boolean): ReportText {
  return {
    technique: r?.technique ?? '', findings: r?.findings ?? '', conclusion: r?.conclusion ?? '',
    isCritical: r?.is_critical ?? false, criticalNotice: correcting ? '' : (r?.critical_notice ?? ''),
  }
}

/** Rédaction du compte rendu : brouillon, validation confirmée, ou correction après validation. */
export function ReportForm({ item, current, correcting = false, patientLine, clinicalInfo, pendingFiles = 0, onDirty, onDone, onReload }: Props) {
  const save = useSaveReport()
  const validate = useValidateReport()
  const correct = useCorrectReport()
  const [text, setText] = useState<ReportText>(() => textOf(current, correcting))
  const [saved, setSaved] = useState<ReportText>(() => textOf(current, correcting))
  // Version sur laquelle on écrit : lue à l'ouverture, puis rendue par nos enregistrements. Une modification
  // faite par un autre poste entre-temps est refusée (40001), jamais écrasée.
  const [base, setBase] = useState(item.updated_at)
  // Textes envoyés dont on n'a pas eu la réponse : l'un d'eux est peut-être enregistré.
  const [attempts, setAttempts] = useState<{ text: ReportText; reason: string }[]>([])
  // Le texte d'un autre poste vient de remplacer celui affiché (rien n'était écrit ici).
  const [refreshed, setRefreshed] = useState(false)
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const confirmRef = useRef<HTMLDivElement>(null)
  const pending = save.isPending || validate.isPending || correct.isPending
  const dirty = !sameText(text, saved) || (correcting && reason.trim() !== '')
  // Horodatages de la base, même format : l'ordre alphabétique est l'ordre du temps.
  const newer = !pending && item.updated_at > base

  const stored = textOf(current, false)
  const ours = newer && attempts.some((a) => sameText(a.text, stored) && (!correcting || a.reason === current?.correction_reason))
  // Correction publiée malgré une réponse perdue : il n'y a plus rien à écrire.
  const published = correct.isSuccess || (correcting && ours)

  if (ours && !correcting) {
    // Réponse perdue (réseau), mais notre texte est bien enregistré : on continue dessus.
    setBase(item.updated_at)
    setSaved(stored)
    setAttempts([])
    setJustSaved(true)
  } else if (newer && !dirty && !published) {
    // Rien d'écrit ici : on suit ce qui est enregistré.
    const fresh = textOf(current, correcting)
    setBase(item.updated_at)
    setText(fresh)
    setSaved(fresh)
    setConfirming(false)
    setRefreshed(true)
  }

  const failure = correct.error ?? validate.error ?? (attempts.length > 0 ? save.error : null)
  const refused = failure instanceof ServiceError && failure.code === '40001'
  const conflict = (refused && !refreshed) || (newer && dirty)
  const template = { technique: item.exam.report_technique ?? '', findings: item.exam.report_findings ?? '', conclusion: item.exam.report_conclusion ?? '' }
  const hasTemplate = Object.values(template).some(Boolean)
  const empty = !text.technique.trim() && !text.findings.trim() && !text.conclusion.trim()
  const normalFindings = template.findings.trim() !== '' && text.findings.trim() === template.findings.trim()
  const contradiction = normalFindings && (text.isCritical || text.conclusion.trim() !== template.conclusion.trim())
  const title = examLabel(item.exam_name, item.side)

  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])

  useEffect(() => {
    if (correcting && ours) onDone?.()
  }, [correcting, ours, onDone])

  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  function change(part: Partial<ReportText>) {
    setText((t) => ({ ...t, ...part }))
    setConfirming(false)
    setLeaving(false)
    setJustSaved(false)
    setError(null)
  }

  async function saveDraft(): Promise<string | null> {
    const sent = text
    setAttempts((list) => [...list, { text: sent, reason: '' }])
    try {
      const row = await save.mutateAsync({ itemId: item.id, expectedUpdatedAt: base, ...sent })
      setBase(row.updated_at)
      setSaved(sent)
      setAttempts([])
      return row.updated_at
    } catch {
      return null
    }
  }

  function resetErrors() {
    setRefreshed(false)
    setError(null)
    save.reset()
    validate.reset()
    correct.reset()
  }

  async function onSave() {
    if (empty) return setError('Écrivez au moins une partie du compte rendu.')
    resetErrors()
    if (await saveDraft()) setJustSaved(true)
  }

  function askConfirm() {
    const problem = reportProblem(text) ?? (correcting && !reason.trim() ? 'Indiquez le motif de la correction.' : null)
      ?? (correcting && sameText(text, saved) ? 'Le texte n’a pas changé.' : null)
    if (problem) return setError(problem)
    resetErrors()
    setConfirming(true)
  }

  async function onConfirm() {
    resetErrors()
    try {
      if (correcting) {
        setAttempts((list) => [...list, { text, reason: reason.trim() }])
        await correct.mutateAsync({ itemId: item.id, expectedUpdatedAt: base, ...text, reason })
      } else {
        // Le texte affiché est toujours celui qui est validé.
        const version = dirty || item.status !== 'REPORTED' ? await saveDraft() : base
        if (!version) return setConfirming(false)
        await validate.mutateAsync({ itemId: item.id, expectedUpdatedAt: version })
      }
      onDone?.()
    } catch {
      setConfirming(false)
    }
  }

  const message = error ?? (conflict ? 'Cet examen a été modifié sur un autre poste : votre texte n’est pas enregistré.'
    : refreshed ? 'Cet examen a été modifié sur un autre poste. Relisez le texte affiché avant de continuer.' : failure?.message)
  if (published || validate.isSuccess) return <p role="status" className="text-sm font-semibold text-slate-900">Compte rendu validé.</p>
  return (
    <form noValidate aria-label={`${correcting ? 'Correction' : 'Compte rendu'} : ${title}`} className="space-y-3 rounded-sm border border-(--mod) p-3"
      onSubmit={(e) => { e.preventDefault(); if (!conflict) askConfirm() }}>
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="mr-auto font-semibold text-(--mod)">{correcting ? 'Corriger le compte rendu' : 'Compte rendu'} : {title}</h5>
        {hasTemplate && !correcting && empty && !conflict && (
          <Button variant="outline" disabled={pending} onClick={() => change(template)}>Partir du modèle (examen normal)</Button>
        )}
      </div>
      <p className="text-sm text-slate-800"><strong>Motif de la demande :</strong> <span className="whitespace-pre-line">{clinicalInfo}</span></p>
      <fieldset disabled={pending} className="space-y-3">
        <TextAreaField label="Technique (facultatif)" rows={2} maxLength={2000} readOnly={conflict} value={text.technique} onChange={(e) => change({ technique: e.target.value })} />
        <TextAreaField label="Résultats" rows={8} maxLength={10000} readOnly={conflict} value={text.findings} onChange={(e) => change({ findings: e.target.value })} />
        <TextAreaField label="Conclusion" rows={3} maxLength={4000} readOnly={conflict} value={text.conclusion} onChange={(e) => change({ conclusion: e.target.value })} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 size-4 accent-red-700" disabled={conflict} checked={text.isCritical} onChange={(e) => change({ isCritical: e.target.checked })} />
          <span><strong>Résultat grave</strong> à signaler tout de suite au médecin (appelez-le avant de valider)</span>
        </label>
        {text.isCritical && (
          <div>
            <TextField label="Qui a été prévenu, et à quelle heure" value={text.criticalNotice} maxLength={500} autoComplete="off" readOnly={conflict}
              placeholder="ex. Dr Mensah, par téléphone à 10 h 15" onChange={(e) => change({ criticalNotice: e.target.value })} />
            <p className="mt-0.5 text-xs text-slate-700">Personne ne répond ? Écrivez « PAS DE RÉPONSE », qui vous avez appelé et à quelle heure, puis validez quand même : le médecin ne voit pas un brouillon.</p>
          </div>
        )}
        {correcting && (
          <TextField label="Motif de la correction" value={reason} maxLength={500} autoComplete="off" readOnly={conflict}
            onChange={(e) => { setReason(e.target.value); setConfirming(false); setLeaving(false); setError(null) }} />
        )}
      </fieldset>
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      {conflict ? (
        <div className="space-y-2 text-sm">
          <p>Copiez votre texte si vous voulez le garder, puis affichez ce qui est enregistré.</p>
          <Button variant="outline" onClick={onReload}>Abandonner mon texte et afficher la version enregistrée</Button>
        </div>
      ) : confirming ? (
        <div ref={confirmRef} tabIndex={-1} role="group" aria-label="Confirmer la validation"
          className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>
            {correcting ? 'Publier la correction' : 'Valider le compte rendu'} : <strong>{title}</strong>, pour <strong>{patientLine}</strong>.
            Le médecin pourra le lire, et le texte ne changera plus sans une correction.
          </p>
          {pendingFiles > 0 && (
            <p className="font-semibold text-red-900">
              Attention : {pendingFiles === 1 ? '1 fichier choisi n’est pas encore joint' : `${pendingFiles} fichiers choisis ne sont pas encore joints`} à cet examen. Cliquez d’abord sur « Joindre au dossier du patient », plus haut.
            </p>
          )}
          {contradiction && (
            <p className="font-semibold text-red-900">
              Attention : les résultats sont encore ceux du modèle normal, sans changement, mais la conclusion est différente. Vérifiez qu’ils disent la même chose.
            </p>
          )}
          {correcting && <p className="font-semibold">Prévenez le médecin : il a peut-être déjà lu l’ancienne version.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="module" disabled={pending} onClick={() => void onConfirm()}>{pending ? 'Enregistrement…' : 'Oui, valider'}</Button>
            <Button variant="outline" disabled={pending} onClick={() => setConfirming(false)}>Relire encore</Button>
          </div>
        </div>
      ) : leaving ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span role="alert" className="font-semibold text-red-800">Votre correction n’est pas enregistrée.</span>
          <Button variant="outline" onClick={onDone}>Abandonner ma correction</Button>
          <Button variant="module" onClick={() => setLeaving(false)}>Continuer à écrire</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {!correcting && (
            <Button variant="outline" disabled={pending || (!dirty && item.status === 'REPORTED')} onClick={() => void onSave()}>
              {save.isPending ? 'Enregistrement…' : 'Enregistrer le brouillon'}
            </Button>
          )}
          <Button type="submit" variant="module" disabled={pending}>{correcting ? 'Valider la correction' : 'Valider le compte rendu'}</Button>
          {correcting && <Button variant="outline" disabled={pending} onClick={() => (dirty ? setLeaving(true) : onDone?.())}>Fermer sans corriger</Button>}
          <span role="status" className="text-xs text-slate-600">
            {justSaved && !dirty ? 'Brouillon enregistré.' : dirty && !correcting ? 'Texte pas encore enregistré.' : ''}
          </span>
        </div>
      )}
    </form>
  )
}
