import { useState, type FormEvent } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useRecordCriticalCall } from '../hooks/useLab'
import type { LabContactMethod, LabCriticalCall, LabItemDetail } from '../types'
import { CONTACT_METHOD_LABELS } from './labDisplay'
import { isCritical } from './labResults'
import { localInputToIso } from './labTime'

/**
 * Valeur critique : qui a été prévenu, quand, comment (décision du 27/12, n°68/80). Tant
 * qu'aucun appel n'est noté pour la version en cours, l'encadré le signale en rouge.
 */
export function CriticalCallSection({ item, defaultName, canRecord }: {
  item: LabItemDetail
  /** Prescripteur de la clinique ou médecin extérieur, proposé d'avance. */
  defaultName: string
  canRecord: boolean
}) {
  const record = useRecordCriticalCall()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(defaultName)
  const [method, setMethod] = useState<string>('PHONE')
  const [at, setAt] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<LabCriticalCall['outcome']>('REACHED')
  const [readBack, setReadBack] = useState(false)
  // Valeurs critiques de la version en cours : un appel ne compte que s'il a transmis exactement celles-ci.
  const criticalNow = item.results.filter((r) => r.version === item.version && isCritical(r.flag))
    .map((r) => `${r.parameter_id}=${r.value_numeric !== null ? String(Number(r.value_numeric)) : r.value_text}`).sort().join('|')
  const sameValues = (c: LabCriticalCall) => c.version === item.version
    && c.critical_values.map((v) => `${v.parameter_id}=${String(Number(v.value)) === 'NaN' ? v.value : String(Number(v.value))}`).sort().join('|') === criticalNow
  const reached = item.calls.some((c) => c.outcome === 'REACHED' && sameValues(c))

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Indiquez la personne prévenue.')
    if (outcome === 'REACHED' && !readBack) return setError('Faites répéter la valeur à la personne, puis cochez la case.')
    setError(null)
    record.mutateAsync({ itemId: item.id, contactedName: name, method: method as LabContactMethod,
      calledAt: at ? localInputToIso(at) : null, note, outcome, readBack: outcome === 'REACHED' && readBack })
      .then(() => { setOpen(false); setAt(''); setNote(''); setReadBack(false) }, () => undefined)
  }

  return (
    <div className={`space-y-1 rounded-sm border p-2 text-sm ${reached ? 'border-slate-200' : 'border-red-700 bg-red-50'}`}>
      <p className={`font-semibold ${reached ? 'text-slate-800' : 'text-red-800'}`}>
        {reached ? 'Valeur critique : appel noté.' : 'Valeur critique : appel au médecin pas encore noté.'}
      </p>
      {item.calls.map((c) => (
        <p key={c.id}>
          {c.outcome === 'REACHED'
            ? `${c.contacted_name} prévenu(e) ${CONTACT_METHOD_LABELS[c.contact_method]}${c.read_back ? ', valeur répétée' : ''}`
            : `${c.contacted_name} : pas de réponse (${CONTACT_METHOD_LABELS[c.contact_method]})`}
          {' '}le {formatDayTime(c.called_at)}{c.called_by_name ? ` par ${c.called_by_name}` : ''}
          {c.critical_values.length > 0 ? ` — ${c.critical_values.map((v) => `${v.name} ${v.value.replace('.', ',')}${v.unit ? ` ${v.unit}` : ''}`).join(', ')}` : ''}
          {sameValues(c) ? '' : ' (ancienne valeur)'}
          {c.note ? ` — ${c.note}` : ''}
        </p>
      ))}
      {canRecord && !open && (
        <Button variant={reached ? 'outline' : 'module'} onClick={() => { record.reset(); setOpen(true) }}>
          Noter l’appel<span className="sr-only"> : {item.test.name}</span>
        </Button>
      )}
      {canRecord && open && (
        <form noValidate onSubmit={submit} className="space-y-2 rounded-sm bg-white p-2">
          <fieldset disabled={record.isPending} className="grid gap-2 sm:grid-cols-2">
            <TextField label="Personne prévenue" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
            <SelectField label="Comment" value={method} onChange={(e) => setMethod(e.target.value)} placeholder={null}
              options={(Object.keys(CONTACT_METHOD_LABELS) as LabContactMethod[]).map((m) => ({ value: m, label: CONTACT_METHOD_LABELS[m].charAt(0).toUpperCase() + CONTACT_METHOD_LABELS[m].slice(1) }))} />
            <label className="block text-sm">
              <span className="mb-1 block font-semibold text-(--mod)">Heure de l’appel, si ce n’est pas maintenant</span>
              <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
                className="w-full rounded-sm border border-slate-300 px-2 py-1.5" />
            </label>
            <fieldset className="sm:col-span-2">
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Résultat de l’appel</legend>
              <div className="flex gap-4">
                <label className="flex items-center gap-2">
                  <input type="radio" name={`outcome-${item.id}`} className="size-4 accent-(--mod)" checked={outcome === 'REACHED'} onChange={() => setOutcome('REACHED')} />
                  Personne jointe
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name={`outcome-${item.id}`} className="size-4 accent-(--mod)" checked={outcome === 'NO_ANSWER'} onChange={() => setOutcome('NO_ANSWER')} />
                  Pas de réponse (à rappeler)
                </label>
              </div>
            </fieldset>
            {outcome === 'REACHED' && (
              <label className="flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" className="size-4 accent-(--mod)" checked={readBack} onChange={(e) => setReadBack(e.target.checked)} />
                La personne a répété la valeur
              </label>
            )}
            <TextField label="Remarque (facultatif)" value={note} maxLength={300} placeholder="ex. le médecin rappelle le patient"
              onChange={(e) => setNote(e.target.value)} />
          </fieldset>
          {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}</p>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Enregistrement…' : 'Enregistrer l’appel'}</Button>
            {!record.isPending && <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>}
          </div>
        </form>
      )}
    </div>
  )
}
