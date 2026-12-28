import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useSetLabRanges } from '../../hooks/useLab'
import type { LabCatalogParameter, LabRange, LabRangeInput } from '../../types'
import { FLAG_LABELS, numericFlag, pickRange } from '../labResults'
import { ageText, ageToDays, AGE_UNIT_LABELS, coverageGaps, decimalText, parseDecimal, parseWhole, splitAge, type AgeUnit } from './catalogUtils'

interface Row {
  key: string
  sex: '' | 'M' | 'F'
  from: string
  fromUnit: AgeUnit
  to: string
  toUnit: AgeUnit
  low: string
  high: string
  critLow: string
  critHigh: string
}

let nextKey = 1
function emptyRow(): Row {
  return { key: `plage-${nextKey++}`, sex: '', from: '0', fromUnit: 'years', to: '', toUnit: 'years', low: '', high: '', critLow: '', critHigh: '' }
}

type Checked = { ok: true; ranges: LabRangeInput[] } | { ok: false; error: string }

/** Contrôle et conversion d'une ligne (mêmes règles que la base) : ce qui ne va pas, ou la donnée à envoyer. */
function checkRow(r: Row): LabRangeInput | string {
  const from = parseWhole(r.from)
  const to = parseWhole(r.to)
  const [low, high, cl, ch] = [r.low, r.high, r.critLow, r.critHigh].map(parseDecimal)
  if (from === undefined || to === undefined) return 'âges en nombres entiers.'
  if ([low, high, cl, ch].includes(undefined)) return 'valeurs en nombres (virgule permise, 4 décimales au plus).'
  if (low == null && high == null) return 'indiquez au moins la normale min ou la normale max.'
  const min = ageToDays(from ?? 0, r.fromUnit)
  const max = to === null ? null : ageToDays(to, r.toUnit)
  if (max !== null && max <= min) return 'l’âge « jusqu’à » doit dépasser l’âge « à partir de ».'
  if (min > 54750 || (max !== null && max > 54750)) return 'âges de 149 ans au plus.'
  if (low != null && high != null && low > high) return 'la normale min dépasse la normale max.'
  if (cl != null && cl > (low ?? high ?? cl)) return 'le seuil critique bas doit être sous la normale min.'
  if (ch != null && ch < (high ?? low ?? ch)) return 'le seuil critique haut doit être au-dessus de la normale max.'
  if (cl != null && ch != null && cl >= ch) return 'le seuil critique bas doit être sous le seuil critique haut.'
  return {
    sex: r.sex || null, age_min_days: min, age_max_days: max, low: low ?? null, high: high ?? null, critical_low: cl ?? null, critical_high: ch ?? null,
  }
}

function overlap(a: LabRangeInput, b: LabRangeInput): boolean {
  return a.sex === b.sex && a.age_min_days < (b.age_max_days ?? Infinity) && b.age_min_days < (a.age_max_days ?? Infinity)
}

/** Ce qui empêche de valider une ligne, au milieu des autres. */
function rowIssue(r: Row, rows: Row[]): string | null {
  const range = checkRow(r)
  if (typeof range === 'string') return range
  const other = rows.findIndex((x) => {
    const o = x.key === r.key ? '' : checkRow(x)
    return typeof o !== 'string' && overlap(range, o)
  })
  return other < 0 ? null : `même sexe et âges qui se chevauchent avec la ligne ${other + 1}.`
}

/** Toutes les lignes ; la première erreur porte le numéro de ligne. */
function checkRows(rows: Row[]): Checked {
  const out: LabRangeInput[] = []
  for (const [i, r] of rows.entries()) {
    const range = checkRow(r)
    if (typeof range === 'string') return { ok: false, error: `Ligne ${i + 1} : ${range}` }
    out.push(range)
  }
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      if (overlap(out[i], out[j])) return { ok: false, error: `Lignes ${i + 1} et ${j + 1} : même sexe et âges qui se chevauchent.` }
    }
  }
  return { ok: true, ranges: out }
}

const SEX_ROW = { '': 'Hommes et femmes', M: 'Hommes', F: 'Femmes' }

function rowSummary(r: Row, rows: Row[]) {
  const age = (value: string, unit: AgeUnit) => {
    const n = parseWhole(value)
    return n == null ? `${value.trim()} ${AGE_UNIT_LABELS[unit]}` : ageText(ageToDays(n, unit))
  }
  const start = r.from.trim() || '0'
  const ages = r.to.trim() ? `${start === '0' ? '' : `de ${age(start, r.fromUnit)} à `}moins de ${age(r.to, r.toUnit)}` : start === '0' ? 'tous les âges' : `à partir de ${age(start, r.fromUnit)}`
  const low = r.low.trim()
  const high = r.high.trim()
  return {
    title: SEX_ROW[r.sex],
    details: [
      ages,
      low && high ? `normale de ${low} à ${high}` : low ? `normale à partir de ${low}` : high ? `normale jusqu’à ${high}` : '',
      r.critLow.trim() && `critique sous ${r.critLow.trim()}`,
      r.critHigh.trim() && `critique au-dessus de ${r.critHigh.trim()}`,
    ].filter(Boolean).join(', '),
    missing: rowIssue(r, rows) ?? undefined,
  }
}

function AgeFields({ label, value, unit, placeholder, onChange }: {
  label: string
  value: string
  unit: AgeUnit
  placeholder?: string
  onChange: (value: string, unit: AgeUnit) => void
}) {
  return (
    <div className="grid grid-cols-2 items-end gap-1">
      <TextField label={label} value={value} inputMode="numeric" maxLength={5} placeholder={placeholder} onChange={(e) => onChange(e.target.value, unit)} />
      <SelectField label="Unité" aria-label={`${label} : unité`} placeholder={null} value={unit} onChange={(e) => onChange(value, e.target.value as AgeUnit)}
        options={(Object.keys(AGE_UNIT_LABELS) as AgeUnit[]).map((u) => ({ value: u, label: AGE_UNIT_LABELS[u] }))} />
    </div>
  )
}

function RowFields({ row: r, rank, onChange }: { row: Row; rank: number; onChange: (row: Row) => void }) {
  const number = (label: string, field: 'low' | 'high' | 'critLow' | 'critHigh') => (
    <TextField label={label} value={r[field]} inputMode="decimal" maxLength={14} onChange={(e) => onChange({ ...r, [field]: e.target.value })} />
  )
  return (
    <fieldset aria-label={`Ligne ${rank}`} className="space-y-3">
      <legend className="mb-2 text-sm font-semibold text-slate-800">Ligne {rank}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Sexe" placeholder={null} value={r.sex} onChange={(e) => onChange({ ...r, sex: e.target.value as Row['sex'] })}
          options={[{ value: '', label: 'Les deux' }, { value: 'M', label: 'Hommes' }, { value: 'F', label: 'Femmes' }]} />
        <AgeFields label="À partir de" value={r.from} unit={r.fromUnit} onChange={(from, fromUnit) => onChange({ ...r, from, fromUnit })} />
        <AgeFields label="Jusqu’à (exclu)" value={r.to} unit={r.toUnit} placeholder="aucun" onChange={(to, toUnit) => onChange({ ...r, to, toUnit })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {number('Normale min', 'low')}
        {number('Normale max', 'high')}
        {number('Critique si moins de', 'critLow')}
        {number('Critique si plus de', 'critHigh')}
      </div>
    </fieldset>
  )
}

/** Essai : quelle ligne s'applique à ce patient, et quel signalement pour cette valeur. */
function RangeTester({ ranges }: { ranges: LabRangeInput[] }) {
  const [sex, setSex] = useState('')
  const [age, setAge] = useState('')
  const [unit, setUnit] = useState<AgeUnit>('years')
  const [value, setValue] = useState('')
  const ageValue = parseWhole(age)
  const asRanges = ranges.map((r, i) => ({ ...r, id: String(i) }) as unknown as LabRange)
  const range = ageValue == null ? null : pickRange(asRanges, sex || null, ageToDays(ageValue, unit))
  const line = range ? Number(range.id) + 1 : null
  const flag = range ? numericFlag(value, range) : null
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-sm border border-slate-200 bg-white p-2 text-sm">
      <span className="font-semibold">Essayer :</span>
      <select aria-label="Essai : sexe" value={sex} onChange={(e) => setSex(e.target.value)} className={`${box} w-auto`}>
        <option value="">Sexe non renseigné</option>
        <option value="M">Homme</option>
        <option value="F">Femme</option>
      </select>
      <input aria-label="Essai : âge" value={age} inputMode="numeric" maxLength={3} placeholder="âge" onChange={(e) => setAge(e.target.value)} className={`${box} w-16`} />
      <select aria-label="Essai : unité de l’âge" value={unit} onChange={(e) => setUnit(e.target.value as AgeUnit)} className={`${box} w-[4.5rem]`}>
        {(Object.keys(AGE_UNIT_LABELS) as AgeUnit[]).map((u) => <option key={u} value={u}>{AGE_UNIT_LABELS[u]}</option>)}
      </select>
      <input aria-label="Essai : valeur" value={value} inputMode="decimal" maxLength={14} placeholder="valeur" onChange={(e) => setValue(e.target.value)} className={`${box} w-24`} />
      <span aria-live="polite">
        {ageValue == null ? 'Indiquez un âge.'
          : line === null ? <span className="font-semibold text-amber-900">Aucune ligne : pas de signalement.</span>
          : <>Ligne {line}{flag ? ` : ${flag === 'NORMAL' ? 'Normal' : FLAG_LABELS[flag]}` : ''}</>}
      </span>
    </div>
  )
}

const box = 'rounded-sm border border-slate-300 bg-white px-1.5 py-1 text-sm'

/**
 * Valeurs de référence d'un paramètre numérique : une ligne par sexe et tranche d'âge, avec
 * des seuils critiques facultatifs. L'enregistrement remplace toutes les lignes.
 */
export function RangesEditor({ parameter, onDone }: { parameter: LabCatalogParameter; onDone: () => void }) {
  const save = useSetLabRanges()
  const [rows, setRows] = useState<Row[]>(() => (parameter.ranges.length ? parameter.ranges.map((r) => {
    const from = splitAge(r.age_min_days)
    const to = splitAge(r.age_max_days)
    return {
      key: `plage-${nextKey++}`, sex: (r.sex ?? '') as Row['sex'], from: from.value, fromUnit: from.unit, to: to.value, toUnit: to.unit,
      low: decimalText(r.low), high: decimalText(r.high), critLow: decimalText(r.critical_low), critHigh: decimalText(r.critical_high),
    }
  }) : [emptyRow()]))
  const [error, setError] = useState<string | null>(null)
  // Version lue à l'ouverture : un enregistrement fait entre-temps par un autre est signalé (40001).
  const [baseVersion] = useState(parameter.updated_at)
  const checked = checkRows(rows)
  const gaps = checked.ok ? coverageGaps(checked.ranges) : []

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!checked.ok) return setError(checked.error)
    setError(null)
    save.mutateAsync({ parameterId: parameter.id, ranges: checked.ranges, updatedAt: baseVersion }).then(onDone, () => undefined)
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-2 rounded-sm bg-slate-50 p-3">
      <p className="text-sm font-semibold">Valeurs de référence de {parameter.name}{parameter.unit ? ` (${parameter.unit})` : ''}</p>
      <p className="text-xs text-slate-600">
        Une ligne par sexe et tranche d’âge. « Jusqu’à » est exclu (de 0 à 15 ans = jusqu’à la veille des 15 ans).
        Si deux lignes conviennent, la tranche d’âge la plus étroite l’emporte, puis celle du sexe du patient.
        Une valeur égale à un seuil critique n’est pas critique.
      </p>
      <fieldset disabled={save.isPending} aria-label="Lignes de référence" className="min-w-0">
        <EntryList
          entries={rows}
          onChange={setRows}
          create={emptyRow}
          startOpen={parameter.ranges.length === 0}
          confirmOnEnter
          max={20}
          noun="ligne"
          feminine
          confirmLabel="Ajouter aux valeurs"
          problemOf={rowIssue}
          summaryOf={(r) => rowSummary(r, rows)}
          renderForm={(r, rank, change) => <RowFields row={r} rank={rank} onChange={change} />}
        />
      </fieldset>
      {rows.length === 0 && <p className="text-sm text-amber-900">Aucune ligne : le résultat ne sera jamais signalé Bas, Élevé ou Critique.</p>}
      {gaps.length > 0 && (
        <p className="text-sm text-amber-900">Non couvert (résultat jamais signalé) : {gaps.join(' ; ')}.</p>
      )}
      {checked.ok && checked.ranges.length > 0 && <RangeTester ranges={checked.ranges} />}
      <p className="text-xs text-slate-600">Les résultats déjà saisis gardent les valeurs de référence du jour de leur saisie.</p>
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer les valeurs de référence'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}
