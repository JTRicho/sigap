import { useState, type FormEvent } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useRecordCriticalCall } from '../hooks/useLab'
import type { LabContactMethod, LabItemDetail } from '../types'
import { CONTACT_METHOD_LABELS } from './labDisplay'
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
  const current = item.calls.filter((c) => c.version === item.version)
  const older = item.calls.filter((c) => c.version !== item.version)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Indiquez la personne prévenue.')
    setError(null)
    record.mutateAsync({ itemId: item.id, contactedName: name, method: method as LabContactMethod,
      calledAt: at ? localInputToIso(at) : null, note })
      .then(() => { setOpen(false); setAt(''); setNote('') }, () => undefined)
  }

  return (
    <div className={`space-y-1 rounded-sm border p-2 text-sm ${current.length === 0 ? 'border-red-700 bg-red-50' : 'border-slate-200'}`}>
      <p className={`font-semibold ${current.length === 0 ? 'text-red-800' : 'text-slate-800'}`}>
        {current.length === 0 ? 'Valeur critique : appel au médecin pas encore noté.' : 'Valeur critique : appel noté.'}
      </p>
      {[...current, ...older].map((c) => (
        <p key={c.id}>
          {c.contacted_name} prévenu(e) {CONTACT_METHOD_LABELS[c.contact_method]} le {formatDayTime(c.called_at)}
          {c.called_by_name ? ` par ${c.called_by_name}` : ''}{c.version !== item.version ? ` (résultat version ${c.version})` : ''}
          {c.note ? ` — ${c.note}` : ''}
        </p>
      ))}
      {canRecord && !open && (
        <Button variant={current.length === 0 ? 'module' : 'outline'} onClick={() => { record.reset(); setOpen(true) }}>
          Noter l’appel<span className="sr-only"> : {item.test.name}</span>
        </Button>
      )}
      {canRecord && open && (
        <form noValidate onSubmit={submit} className="space-y-2 rounded-sm bg-white p-2">
          <fieldset disabled={record.isPending} className="grid gap-2 sm:grid-cols-2">
            <TextField label="Personne prévenue" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
            <SelectField label="Comment" value={method} onChange={(e) => setMethod(e.target.value)} placeholder={null}
              options={(Object.keys(CONTACT_METHOD_LABELS) as LabContactMethod[]).map((m) => ({ value: m, label: CONTACT_METHOD_LABELS[m] }))} />
            <label className="block text-sm">
              <span className="mb-1 block font-semibold text-(--mod)">Heure de l’appel, si ce n’est pas maintenant</span>
              <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
                className="w-full rounded-sm border border-slate-300 px-2 py-1.5" />
            </label>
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
