import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkNotDone, useSaveResults, useValidateResults } from '../hooks/useLab'
import type { LabItemDetail, LabParameterWithRanges, LabResult, LabResultFlag } from '../types'
import { ITEM_STATUS_LABELS } from './labDisplay'
import { CriticalCallSection } from './CriticalCallSection'
import { ageInDays, choiceFlag, FLAG_LABELS, FLAG_TONES, formatBounds, formatNumber, implausibleText, isCritical, numericFlag, pickRange } from './labResults'
import { TextAreaField } from './TextAreaField'

export interface LabPatientInfo {
  /** « HOUNSOU Bernadette » */
  name: string
  number: string
  /** « Féminin, 38 ans » */
  sexAge: string
  gender: string | null
  birthDate: string | null
  prescriberName: string | null
  /** Nom proposé pour la trace d'appel d'une valeur critique (prescripteur ou médecin extérieur). */
  callName: string
}

interface FlaggedValue {
  name: string
  value: string
  flag: LabResultFlag
}

/**
 * Confirmation avant de valider : le patient, puis les valeurs hors normes ; une valeur critique
 * rappelle d'appeler le prescripteur (l'alerte automatique viendra avec le retour au prescripteur).
 */
function ValidateConfirm({ testName, patient, flagged, pending, label, onConfirm, onCancel }: {
  testName: string
  patient: LabPatientInfo
  flagged: FlaggedValue[]
  pending: boolean
  label: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const critical = flagged.some((f) => isCritical(f.flag))
  return (
    <div role="group" aria-label="Confirmer la validation" className="space-y-2 rounded-sm border border-(--mod) bg-white p-3">
      <p className="font-semibold">
        Valider les résultats de {testName} pour {patient.name}
        <span className="font-normal text-slate-700"> ({patient.number}, {patient.sexAge})</span> ?
      </p>
      {flagged.length === 0 ? (
        <p className="text-sm text-slate-700">Aucune valeur hors des valeurs de référence.</p>
      ) : (
        <ul className="space-y-0.5 text-sm">
          {flagged.map((f) => (
            <li key={f.name} className="flex flex-wrap items-center gap-2">
              <span>{f.name} : <span className="font-mono font-semibold">{f.value}</span></span>
              <FlagBadge flag={f.flag} />
            </li>
          ))}
        </ul>
      )}
      {critical && (
        <p className="rounded-sm bg-red-700 px-2 py-1 text-sm font-semibold text-white">
          Valeur critique : prévenez tout de suite {patient.prescriberName ?? 'le prescripteur'} par téléphone.
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="module" disabled={pending} onClick={onConfirm}>{pending ? 'Validation…' : label}</Button>
        {!pending && <Button variant="outline" onClick={onCancel}>Revenir</Button>}
      </div>
    </div>
  )
}

function FlagBadge({ flag }: { flag: string | null }) {
  if (!flag || flag === 'NORMAL') return null
  return <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${FLAG_TONES[flag as LabResultFlag]}`}>{FLAG_LABELS[flag as LabResultFlag]}</span>
}

/** Valeur enregistrée, sans l'arrondir au réglage actuel du paramètre. */
function resultValue(r: LabResult): string {
  if (r.value_numeric !== null) return formatNumber(r.value_numeric)
  return r.value_text ?? ''
}

function resultNorm(r: LabResult): string {
  if (r.reference_text) return r.reference_text
  return formatBounds(r.reference_low, r.reference_high)
}

/** Tableau des résultats d'une version (valeur, unité, norme recopiée à la saisie, signalement). */
function ResultTable({ item, version }: { item: LabItemDetail; version: number }) {
  const rows = item.results.filter((r) => r.version === version)
  const note = item.notes.find((n) => n.version === version)
  if (rows.length === 0 && !note) return null
  const params = new Map(item.parameters.map((p) => [p.id, p]))
  const ordered = [...rows].sort((a, b) => (params.get(a.parameter_id)?.display_order ?? 0) - (params.get(b.parameter_id)?.display_order ?? 0))
  return (
    <div className="space-y-1">
      {rows.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-600">
            <tr>
              <th className="py-1 pr-3 font-medium">Paramètre</th>
              <th className="py-1 pr-3 font-medium">Résultat</th>
              <th className="py-1 pr-3 font-medium">Valeurs de référence</th>
              <th className="py-1 font-medium"><span className="sr-only">Signalement</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ordered.map((r) => {
              const p = params.get(r.parameter_id)
              return (
                <tr key={r.id} className={isCritical(r.flag) ? 'bg-red-50' : ''}>
                  <td className="py-1 pr-3">{p?.name ?? ''}</td>
                  <td className={`py-1 pr-3 font-mono ${r.flag && r.flag !== 'NORMAL' ? 'font-semibold' : ''}`}>
                    {resultValue(r)}{r.unit ? ` ${r.unit}` : ''}
                  </td>
                  <td className="py-1 pr-3 text-slate-600">{resultNorm(r) || '—'}</td>
                  <td className="py-1"><FlagBadge flag={r.flag} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {note && <p className="text-sm"><span className="font-semibold">Commentaire du laboratoire :</span> {note.comment}</p>}
    </div>
  )
}

/** Paramètres retirés du catalogue mais renseignés dans la version affichée (non repris). */
function retiredParameters(item: LabItemDetail, version: number): LabParameterWithRanges[] {
  const used = new Set(item.results.filter((r) => r.version === version).map((r) => r.parameter_id))
  return item.parameters.filter((p) => !p.is_active && used.has(p.id))
}

function initialValues(item: LabItemDetail, version: number): Record<string, string> {
  const out: Record<string, string> = {}
  for (const r of item.results.filter((x) => x.version === version)) out[r.parameter_id] = resultValue(r)
  return out
}

/** Valeurs hors normes d'une version enregistrée (pour la confirmation de validation). */
function storedFlagged(item: LabItemDetail): FlaggedValue[] {
  const params = new Map(item.parameters.map((p) => [p.id, p]))
  return item.results
    .filter((r) => r.version === item.version && r.flag && r.flag !== 'NORMAL')
    .sort((a, b) => (params.get(a.parameter_id)?.display_order ?? 0) - (params.get(b.parameter_id)?.display_order ?? 0))
    .map((r) => ({ name: params.get(r.parameter_id)?.name ?? '', value: `${resultValue(r)}${r.unit ? ` ${r.unit}` : ''}`, flag: r.flag as LabResultFlag }))
}

interface FormProps {
  item: LabItemDetail
  patient: LabPatientInfo
  ageDays: number | null
  mode: 'enter' | 'correct'
  canValidate: boolean
  onDone: () => void
}

/** Saisie (ou correction) des résultats d'un examen. */
function ResultForm({ item, patient, ageDays, mode, canValidate, onDone }: FormProps) {
  const save = useSaveResults()
  const params = item.parameters.filter((p) => p.is_active)
  const retired = retiredParameters(item, item.version)
  const [confirming, setConfirming] = useState(false)
  // Première saisie : les valeurs « proposées d'avance » du catalogue sont préremplies (à vérifier).
  const [prefilled] = useState<Set<string>>(() => new Set(
    mode === 'enter' && !item.results.some((r) => r.version === item.version)
      ? params.filter((p) => p.result_type === 'CHOICE' && p.default_choice).map((p) => p.id) : [],
  ))
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out = initialValues(item, item.version)
    for (const p of params) if (prefilled.has(p.id) && p.default_choice) out[p.id] = p.default_choice
    return out
  })
  const [comment, setComment] = useState(() => item.notes.find((n) => n.version === item.version)?.comment ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checkedDefaults, setCheckedDefaults] = useState(false)
  // Valeurs encore telles que proposées d'avance : le laborantin atteste les avoir lues.
  const untouched = params.filter((p) => prefilled.has(p.id) && values[p.id] === p.default_choice)

  const ranges = new Map(params.map((p) => [p.id, p.result_type === 'NUMERIC' ? pickRange(p.ranges, patient.gender, ageDays) : null]))
  const flagOf = (p: LabParameterWithRanges): LabResultFlag | null => {
    const v = values[p.id] ?? ''
    return p.result_type === 'NUMERIC' ? numericFlag(v, ranges.get(p.id) ?? null)
      : p.result_type === 'CHOICE' ? choiceFlag(v, p.normal_choices) : null
  }
  const flagged: FlaggedValue[] = params.flatMap((p) => {
    const f = flagOf(p)
    return f && f !== 'NORMAL' ? [{ name: p.name, value: `${(values[p.id] ?? '').trim()}${p.unit ? ` ${p.unit}` : ''}`, flag: f }] : []
  })

  /** Contrôles avant envoi ; renvoie vrai si la saisie peut partir. */
  function check(validate: boolean): boolean {
    const missing = params.filter((p) => p.is_required && !(values[p.id] ?? '').trim())
    if ((validate || mode === 'correct') && missing.length > 0) {
      setError(`Résultats incomplets : ${missing.map((p) => p.name).join(', ')}.`)
      return false
    }
    if (params.every((p) => !(values[p.id] ?? '').trim())) { setError('Saisissez au moins un résultat.'); return false }
    const impossible = params.filter((p) => p.result_type === 'NUMERIC' && implausibleText(values[p.id] ?? '', p))
    if (impossible.length > 0) {
      setError(`Valeur impossible : ${impossible.map((p) => p.name).join(', ')}. Corrigez la saisie.`)
      return false
    }
    if (mode === 'correct' && !reason.trim()) { setError('Indiquez le motif de la correction.'); return false }
    if (untouched.length > 0 && !checkedDefaults) {
      setError('Cochez la case : vous avez vérifié les valeurs proposées d’avance.')
      return false
    }
    setError(null)
    return true
  }

  function submit(validate: boolean) {
    save.mutateAsync({
      itemId: item.id,
      values: params.map((p) => ({ parameter_id: p.id, value: (values[p.id] ?? '').trim() })),
      comment,
      updatedAt: item.updated_at,
      validate,
      correctionReason: mode === 'correct' ? reason : undefined,
    }).then(onDone, () => setConfirming(false))
  }
  // Valider (ou corriger, ce qui valide aussi) passe par une confirmation.
  const askValidation = () => { if (check(true)) setConfirming(true) }

  return (
    <form noValidate className="space-y-3 rounded-sm bg-slate-50 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (confirming) return
      if (mode === 'correct') askValidation()
      else if (check(false)) submit(false)
    }}>
      <fieldset disabled={save.isPending || confirming} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold">
          {mode === 'correct' ? 'Correction' : 'Résultats'} de {item.test.name} — {patient.name} ({patient.number})
        </legend>
        {params.map((p) => {
          const range = ranges.get(p.id) ?? null
          const flag = flagOf(p)
          const hint = range ? `Valeurs de référence : ${formatBounds(range.low, range.high)}${p.unit ? ` ${p.unit}` : ''}`
            : p.result_type === 'CHOICE' && p.normal_choices?.length ? `Normal : ${p.normal_choices.join(', ')}` : ''
          const label = `${p.name}${p.unit ? ` (${p.unit})` : ''}${p.is_required ? '' : ' — facultatif'}`
          const id = `v-${item.id}-${p.id}`
          const border = flag && isCritical(flag) ? 'border-red-700 ring-1 ring-red-700' : 'border-slate-300'
          return (
            <div key={p.id}>
              <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
              {p.result_type === 'CHOICE' ? (
                <select id={id} value={values[p.id] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                  className={`w-full rounded-sm border bg-white px-2 py-1.5 ${border}`}>
                  <option value="">—</option>
                  {(p.choices ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              ) : (
                <input id={id} value={values[p.id] ?? ''} inputMode={p.result_type === 'NUMERIC' ? 'decimal' : undefined}
                  maxLength={p.result_type === 'NUMERIC' ? 20 : 500} autoComplete="off"
                  onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                  className={`w-full rounded-sm border bg-white px-2 py-1.5 ${border}`} />
              )}
              <div className="mt-0.5 flex flex-wrap items-center gap-2" aria-live="polite">
                {hint && <p className="text-xs text-slate-600">{hint}</p>}
                {p.result_type === 'NUMERIC' && implausibleText(values[p.id] ?? '', p) && (
                  <p className="text-xs font-semibold text-red-800">{implausibleText(values[p.id] ?? '', p)}</p>
                )}
                {prefilled.has(p.id) && values[p.id] === p.default_choice && (
                  <p className="text-xs font-semibold text-amber-900">Proposé d’avance : vérifiez</p>
                )}
                <FlagBadge flag={flag} />
              </div>
            </div>
          )
        })}
      </fieldset>
      {untouched.length > 0 && (
        <label className="flex items-start gap-2 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          <input type="checkbox" className="mt-0.5 size-4 accent-(--mod)" checked={checkedDefaults}
            onChange={(e) => setCheckedDefaults(e.target.checked)} />
          J’ai lu le résultat et vérifié les valeurs proposées d’avance ({untouched.map((p) => p.name).join(', ')}).
        </label>
      )}
      {retired.length > 0 && (
        <p className="text-xs text-slate-600">
          Plus utilisé{retired.length > 1 ? 's' : ''} au laboratoire, non repris : {retired.map((p) => p.name).join(', ')}.
        </p>
      )}
      <TextAreaField label="Commentaire (facultatif, visible du prescripteur après validation)" rows={2} maxLength={1000}
        value={comment} disabled={save.isPending || confirming} onChange={(e) => setComment(e.target.value)} />
      {mode === 'correct' && (
        <TextAreaField label="Motif de la correction" rows={2} maxLength={500} value={reason} disabled={save.isPending || confirming}
          placeholder="ex. erreur de saisie, tube inversé" onChange={(e) => setReason(e.target.value)} />
      )}
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      {confirming ? (
        <ValidateConfirm testName={item.test.name} patient={patient} flagged={flagged} pending={save.isPending}
          label={mode === 'correct' ? 'Valider la correction' : 'Valider'}
          onConfirm={() => submit(true)} onCancel={() => setConfirming(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {mode === 'correct' ? (
            <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer la correction</Button>
          ) : (
            <>
              <Button type="submit" variant={canValidate ? 'outline' : 'module'} disabled={save.isPending}>
                {save.isPending ? 'Enregistrement…' : 'Enregistrer sans valider'}
              </Button>
              {canValidate && (
                <Button variant="module" disabled={save.isPending} onClick={askValidation}>Enregistrer et valider</Button>
              )}
            </>
          )}
          {!save.isPending && <Button variant="outline" onClick={onDone}>Fermer</Button>}
        </div>
      )}
      {mode === 'correct' && (
        <p className="text-xs text-slate-600">La correction est validée tout de suite ; l’ancienne version reste lisible et le prescripteur est de nouveau prévenu.</p>
      )}
    </form>
  )
}

function NotDoneForm({ item, onDone }: { item: LabItemDetail; onDone: () => void }) {
  const notDone = useMarkNotDone()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate className="space-y-2 rounded-sm bg-slate-50 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (!reason.trim()) return setError('Indiquez pourquoi l’examen n’est pas réalisé.')
      setError(null)
      notDone.mutateAsync({ itemId: item.id, reason }).then(onDone, () => undefined)
    }}>
      <TextAreaField label="Pourquoi l’examen n’est-il pas réalisé ?" rows={2} maxLength={500} value={reason}
        placeholder="ex. réactif en rupture, appareil en panne" disabled={notDone.isPending} onChange={(e) => setReason(e.target.value)} />
      {item.status === 'ENTERED' && (
        <p className="text-sm font-semibold text-red-800">Les résultats déjà saisis pour cet examen seront effacés.</p>
      )}
      <p className="text-xs text-slate-600">L’examen ne sera pas fait. Un remboursement passe par le directeur financier.</p>
      {(error ?? notDone.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? notDone.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={notDone.isPending}>{notDone.isPending ? 'Envoi…' : 'Confirmer : non réalisé'}</Button>
        {!notDone.isPending && <Button variant="outline" onClick={onDone}>Retour</Button>}
      </div>
    </form>
  )
}

/** Un examen de la demande : état, résultats lisibles, gestes du laboratoire selon les droits. */
export function ItemCard({ item, patient, collectedAt, active }: {
  item: LabItemDetail
  patient: LabPatientInfo
  /** Heure du prélèvement : l'âge (donc les valeurs de référence) se compte à cette date. */
  collectedAt: string | null
  active: boolean
}) {
  const canEnter = useCan('lab.enter_result')
  // Valider ou corriger demande de voir la saisie (réservée à ceux qui saisissent).
  const canValidate = useCan('lab.validate') && canEnter
  const validateMut = useValidateResults()
  const [panel, setPanel] = useState<'none' | 'enter' | 'correct' | 'notdone' | 'validate'>('none')
  const [openedAt] = useState(() => new Date())
  const ageDays = ageInDays(patient.birthDate, collectedAt ? new Date(collectedAt) : openedAt)
  const versions = [...new Set(item.results.map((r) => r.version).concat(item.notes.map((n) => n.version)))].sort((a, b) => b - a)
  const older = versions.filter((v) => v < item.version)
  const showCurrent = item.status === 'ENTERED' || item.status === 'VALIDATED'

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{item.test.name}</h4>
        <span className="text-sm text-slate-700">{ITEM_STATUS_LABELS[item.status]}</span>
        {item.version > 1 && <span className="rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs">Corrigé (version {item.version})</span>}
        {active && panel === 'none' && (
          <div className="ml-auto flex flex-wrap gap-2">
            {canEnter && (item.status === 'COLLECTED' || item.status === 'ENTERED') && (
              <Button variant={item.status === 'COLLECTED' ? 'module' : 'outline'} onClick={() => setPanel('enter')}>
                {item.status === 'COLLECTED' ? 'Saisir les résultats' : 'Modifier la saisie'}<span className="sr-only"> : {item.test.name}</span>
              </Button>
            )}
            {canValidate && item.status === 'ENTERED' && (
              <Button variant="module" onClick={() => { validateMut.reset(); setPanel('validate') }}>
                Valider<span className="sr-only"> : {item.test.name}</span>
              </Button>
            )}
            {canValidate && item.status === 'VALIDATED' && (
              <Button variant="outline" onClick={() => setPanel('correct')}>Corriger<span className="sr-only"> : {item.test.name}</span></Button>
            )}
            {canValidate && item.status !== 'VALIDATED' && item.status !== 'NOT_DONE' && (
              <button type="button" onClick={() => setPanel('notdone')} className="self-center px-1 text-sm text-slate-700 underline">
                Non réalisé<span className="sr-only"> : {item.test.name}</span>
              </button>
            )}
          </div>
        )}
      </div>
      {validateMut.error && <p role="alert" className="text-sm text-red-800">{validateMut.error.message}</p>}
      {item.status === 'NOT_DONE' && item.not_done_reason && <p className="text-sm text-slate-700">Motif : {item.not_done_reason}</p>}
      {item.correction_reason && <p className="text-sm text-slate-700">Motif de la correction : {item.correction_reason}</p>}
      {panel === 'enter' && <ResultForm item={item} patient={patient} ageDays={ageDays} mode="enter" canValidate={canValidate} onDone={() => setPanel('none')} />}
      {panel === 'correct' && <ResultForm item={item} patient={patient} ageDays={ageDays} mode="correct" canValidate={canValidate} onDone={() => setPanel('none')} />}
      {panel === 'validate' && item.status === 'ENTERED' && (
        <ValidateConfirm testName={item.test.name} patient={patient} flagged={storedFlagged(item)} pending={validateMut.isPending}
          label="Valider" onCancel={() => setPanel('none')}
          onConfirm={() => validateMut.mutate({ itemId: item.id, updatedAt: item.updated_at }, { onSuccess: () => setPanel('none') })} />
      )}
      {panel === 'notdone' && <NotDoneForm item={item} onDone={() => setPanel('none')} />}
      {(panel === 'none' || panel === 'validate') && showCurrent && <ResultTable item={item} version={item.version} />}
      {showCurrent && item.results.some((r) => r.version === item.version && isCritical(r.flag)) && (panel === 'none' || panel === 'validate') && (
        <CriticalCallSection item={item} defaultName={patient.callName} canRecord={canEnter && active} />
      )}
      {item.status === 'VALIDATED' && item.validated_at && (
        <p className="text-xs text-slate-600">
          Validé le {formatDayTime(item.validated_at)}{item.validated_by_name ? ` par ${item.validated_by_name}` : ''}
          {item.entered_by_name && item.entered_by_name !== item.validated_by_name ? ` (saisi par ${item.entered_by_name})` : ''}
        </p>
      )}
      {item.status === 'ENTERED' && item.entered_at && (
        <p className="text-xs text-slate-600">Saisi le {formatDayTime(item.entered_at)}{item.entered_by_name ? ` par ${item.entered_by_name}` : ''}, pas encore validé.</p>
      )}
      {older.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-700">Versions précédentes ({older.length})</summary>
          {older.map((v) => (
            <div key={v} className="mt-2 border-l-2 border-slate-200 pl-3">
              <p className="text-xs font-semibold text-slate-600">Version {v}</p>
              <ResultTable item={item} version={v} />
            </div>
          ))}
        </details>
      )}
    </li>
  )
}
