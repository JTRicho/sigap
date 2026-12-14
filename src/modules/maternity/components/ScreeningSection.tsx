import { useRef, useState } from 'react'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useRecordScreening } from '../hooks/useMaternity'
import type { Pregnancy, ScreeningResult } from '../types'
import { options, SCREENING_LABELS } from './maternityDisplay'
import { Field, Notice, Section } from './Parts'

const TESTS = [
  { key: 'hiv', label: 'VIH' },
  { key: 'hbsag', label: 'Hépatite B (AgHBs)' },
  { key: 'syphilis', label: 'Syphilis' },
] as const

type Key = (typeof TESTS)[number]['key']

function result(p: Pregnancy, key: Key): { status: string; date: string } {
  return { status: p[`${key}_status`] ?? '', date: p[`${key}_tested_on`] ?? '' }
}

function display(p: Pregnancy, key: Key) {
  const { status, date } = result(p, key)
  if (!status) return 'Non renseigné'
  const label = SCREENING_LABELS[status as ScreeningResult]
  return (
    <span className={status === 'POSITIVE' ? 'font-semibold text-red-800' : ''}>
      {label}{date ? ` (${formatDate(date)})` : ''}
    </span>
  )
}

/** Dépistages de la grossesse : VIH, hépatite B, syphilis. */
export function ScreeningSection({ pregnancy, canEdit, onSaved }: { pregnancy: Pregnancy; canEdit: boolean; onSaved: () => void }) {
  const save = useRecordScreening(pregnancy.id)
  const inFlight = useRef(false)
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState(() => Object.fromEntries(TESTS.map((t) => [t.key, result(pregnancy, t.key)])) as
    Record<Key, { status: string; date: string }>)
  const [formError, setFormError] = useState<string | null>(null)
  const [version, setVersion] = useState(pregnancy.updated_at)

  function startEditing() {
    setVersion(pregnancy.updated_at)
    setValues(Object.fromEntries(TESTS.map((t) => [t.key, result(pregnancy, t.key)])) as Record<Key, { status: string; date: string }>)
    setFormError(null)
    save.reset()
    setEditing(true)
  }

  function submit() {
    if (inFlight.current) return
    for (const t of TESTS) {
      const v = values[t.key]
      if ((v.status === 'POSITIVE' || v.status === 'NEGATIVE') && v.date === '') {
        return setFormError(`${t.label} : indiquez la date du test.`)
      }
    }
    setFormError(null)
    inFlight.current = true
    const pick = (k: Key) => ({ status: (values[k].status || null) as ScreeningResult | null, date: values[k].date || null })
    save.mutateAsync({
      version,
      input: {
        hivStatus: pick('hiv').status, hivTestedOn: pick('hiv').date,
        hbsagStatus: pick('hbsag').status, hbsagTestedOn: pick('hbsag').date,
        syphilisStatus: pick('syphilis').status, syphilisTestedOn: pick('syphilis').date,
      },
    }).then(() => { setEditing(false); onSaved() }, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <Section
      title="Dépistages"
      aside={canEdit && !editing && <Button variant="outline" onClick={startEditing}>Saisir les résultats</Button>}
    >
      {!editing ? (
        <dl className="grid gap-3 sm:grid-cols-3">
          {TESTS.map((t) => <Field key={t.key} label={t.label} value={display(pregnancy, t.key)} />)}
        </dl>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
            {TESTS.map((t) => (
              <div key={t.key} className="contents">
                <SelectField label={`${t.label} : résultat`} placeholder="Non renseigné" value={values[t.key].status}
                  options={options(SCREENING_LABELS)}
                  onChange={(e) => setValues({ ...values, [t.key]: { ...values[t.key], status: e.target.value } })} />
                <TextField label={`${t.label} : date du test`} type="date" value={values[t.key].date}
                  onChange={(e) => setValues({ ...values, [t.key]: { ...values[t.key], date: e.target.value } })} />
              </div>
            ))}
          </fieldset>
          {(formError || save.error) && <Notice tone="error">{formError ?? save.error?.message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer les dépistages</Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>Annuler</Button>
          </div>
        </form>
      )}
    </Section>
  )
}
