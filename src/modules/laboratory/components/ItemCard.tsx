import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkNotDone, useSaveResults, useValidateResults } from '../hooks/useLab'
import type { LabItemDetail, LabParameterWithRanges, LabResult, LabResultFlag } from '../types'
import { ITEM_STATUS_LABELS } from './labDisplay'
import { FLAG_LABELS, FLAG_TONES, formatBounds, formatNumber, isCritical, pickRange } from './labResults'
import { TextAreaField } from './TextAreaField'

interface Patient {
  gender: string | null
  ageDays: number | null
}

function FlagBadge({ flag }: { flag: string | null }) {
  if (!flag || flag === 'NORMAL') return null
  return <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${FLAG_TONES[flag as LabResultFlag]}`}>{FLAG_LABELS[flag as LabResultFlag]}</span>
}

function resultValue(r: LabResult, p: LabParameterWithRanges | undefined): string {
  if (r.value_numeric !== null) return formatNumber(r.value_numeric, p?.decimals ?? 4)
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
              <th className="py-1 pr-3 font-medium">Normes</th>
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
                    {resultValue(r, p)}{r.unit ? ` ${r.unit}` : ''}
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

/** Paramètres à saisir : actifs, ou déjà renseignés dans la version affichée. */
function editableParameters(item: LabItemDetail, version: number): LabParameterWithRanges[] {
  const used = new Set(item.results.filter((r) => r.version === version).map((r) => r.parameter_id))
  return item.parameters.filter((p) => p.is_active || used.has(p.id))
}

function initialValues(item: LabItemDetail, version: number): Record<string, string> {
  const out: Record<string, string> = {}
  for (const r of item.results.filter((x) => x.version === version)) {
    const p = item.parameters.find((x) => x.id === r.parameter_id)
    out[r.parameter_id] = r.value_numeric !== null ? formatNumber(r.value_numeric, p?.decimals ?? 4) : (r.value_text ?? '')
  }
  return out
}

interface FormProps {
  item: LabItemDetail
  patient: Patient
  mode: 'enter' | 'correct'
  canValidate: boolean
  onDone: () => void
}

/** Saisie (ou correction) des résultats d'un examen. */
function ResultForm({ item, patient, mode, canValidate, onDone }: FormProps) {
  const save = useSaveResults()
  const params = editableParameters(item, item.version)
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(item, item.version))
  const [comment, setComment] = useState(() => item.notes.find((n) => n.version === item.version)?.comment ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit(validate: boolean) {
    const missing = params.filter((p) => p.is_active && p.is_required && !(values[p.id] ?? '').trim())
    if ((validate || mode === 'correct') && missing.length > 0) {
      return setError(`Résultats incomplets : ${missing.map((p) => p.name).join(', ')}.`)
    }
    if (params.every((p) => !(values[p.id] ?? '').trim())) return setError('Saisissez au moins un résultat.')
    if (mode === 'correct' && !reason.trim()) return setError('Indiquez le motif de la correction.')
    setError(null)
    save.mutateAsync({
      itemId: item.id,
      values: params.map((p) => ({ parameter_id: p.id, value: (values[p.id] ?? '').trim() })),
      comment,
      updatedAt: item.updated_at,
      validate,
      correctionReason: mode === 'correct' ? reason : undefined,
    }).then(onDone, () => undefined)
  }

  return (
    <form noValidate className="space-y-3 rounded-sm bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); submit(false) }}>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Résultats de {item.test.name}</legend>
        {params.map((p) => {
          const range = p.result_type === 'NUMERIC' ? pickRange(p.ranges, patient.gender, patient.ageDays) : null
          const hint = range ? `Normes : ${formatBounds(range.low, range.high)}${p.unit ? ` ${p.unit}` : ''}`
            : p.result_type === 'CHOICE' && p.normal_choices?.length ? `Normal : ${p.normal_choices.join(', ')}` : ''
          const label = `${p.name}${p.unit ? ` (${p.unit})` : ''}${p.is_required ? '' : ' — facultatif'}`
          const id = `v-${item.id}-${p.id}`
          return (
            <div key={p.id}>
              <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
              {p.result_type === 'CHOICE' ? (
                <select id={id} value={values[p.id] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                  className="w-full rounded-sm border border-slate-300 bg-white px-2 py-1.5">
                  <option value="">—</option>
                  {(p.choices ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              ) : (
                <input id={id} value={values[p.id] ?? ''} inputMode={p.result_type === 'NUMERIC' ? 'decimal' : undefined}
                  maxLength={p.result_type === 'NUMERIC' ? 20 : 500} autoComplete="off"
                  onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                  className="w-full rounded-sm border border-slate-300 bg-white px-2 py-1.5" />
              )}
              {hint && <p className="mt-0.5 text-xs text-slate-600">{hint}</p>}
            </div>
          )
        })}
      </fieldset>
      <TextAreaField label="Commentaire (facultatif, visible du prescripteur après validation)" rows={2} maxLength={1000}
        value={comment} disabled={save.isPending} onChange={(e) => setComment(e.target.value)} />
      {mode === 'correct' && (
        <TextAreaField label="Motif de la correction" rows={2} maxLength={500} value={reason} disabled={save.isPending}
          placeholder="ex. erreur de saisie, tube inversé" onChange={(e) => setReason(e.target.value)} />
      )}
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex flex-wrap gap-2">
        {mode === 'correct' ? (
          <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer la correction'}</Button>
        ) : (
          <>
            <Button type="submit" variant={canValidate ? 'outline' : 'module'} disabled={save.isPending}>
              {save.isPending ? 'Enregistrement…' : 'Enregistrer sans valider'}
            </Button>
            {canValidate && (
              <Button variant="module" disabled={save.isPending} onClick={() => submit(true)}>Enregistrer et valider</Button>
            )}
          </>
        )}
        {!save.isPending && <Button variant="outline" onClick={onDone}>Fermer</Button>}
      </div>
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
      <p className="text-xs text-slate-600">La demande se termine sans cet examen. Un remboursement passe par le directeur financier.</p>
      {(error ?? notDone.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? notDone.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={notDone.isPending}>{notDone.isPending ? 'Envoi…' : 'Confirmer : non réalisé'}</Button>
        {!notDone.isPending && <Button variant="outline" onClick={onDone}>Retour</Button>}
      </div>
    </form>
  )
}

/** Un examen de la demande : état, résultats lisibles, gestes du laboratoire selon les droits. */
export function ItemCard({ item, patient, active }: { item: LabItemDetail; patient: Patient; active: boolean }) {
  const canEnter = useCan('lab.enter_result')
  const canValidate = useCan('lab.validate')
  const validateMut = useValidateResults()
  const [panel, setPanel] = useState<'none' | 'enter' | 'correct' | 'notdone'>('none')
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
              <Button variant="module" disabled={validateMut.isPending}
                onClick={() => validateMut.mutate({ itemId: item.id, updatedAt: item.updated_at })}>
                Valider<span className="sr-only"> : {item.test.name}</span>
              </Button>
            )}
            {canValidate && item.status === 'VALIDATED' && (
              <Button variant="outline" onClick={() => setPanel('correct')}>Corriger<span className="sr-only"> : {item.test.name}</span></Button>
            )}
            {canValidate && item.status !== 'VALIDATED' && item.status !== 'NOT_DONE' && (
              <Button variant="outline" onClick={() => setPanel('notdone')}>Non réalisé<span className="sr-only"> : {item.test.name}</span></Button>
            )}
          </div>
        )}
      </div>
      {validateMut.error && <p role="alert" className="text-sm text-red-800">{validateMut.error.message}</p>}
      {item.status === 'NOT_DONE' && item.not_done_reason && <p className="text-sm text-slate-700">Motif : {item.not_done_reason}</p>}
      {item.correction_reason && <p className="text-sm text-slate-700">Motif de la correction : {item.correction_reason}</p>}
      {panel === 'enter' && <ResultForm item={item} patient={patient} mode="enter" canValidate={canValidate} onDone={() => setPanel('none')} />}
      {panel === 'correct' && <ResultForm item={item} patient={patient} mode="correct" canValidate={canValidate} onDone={() => setPanel('none')} />}
      {panel === 'notdone' && <NotDoneForm item={item} onDone={() => setPanel('none')} />}
      {panel === 'none' && showCurrent && <ResultTable item={item} version={item.version} />}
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
