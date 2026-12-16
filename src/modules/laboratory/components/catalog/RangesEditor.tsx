import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { useSetLabRanges } from '../../hooks/useLab'
import type { LabCatalogParameter, LabRange, LabRangeInput } from '../../types'
import { FLAG_LABELS, numericFlag, pickRange } from '../labResults'
import { ageToDays, AGE_UNIT_LABELS, coverageGaps, decimalText, parseDecimal, parseWhole, splitAge, type AgeUnit } from './catalogUtils'

interface Row {
  key: number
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
  return { key: nextKey++, sex: '', from: '0', fromUnit: 'years', to: '', toUnit: 'years', low: '', high: '', critLow: '', critHigh: '' }
}

type Checked = { ok: true; ranges: LabRangeInput[] } | { ok: false; error: string }

/** Contrôle et conversion des lignes (mêmes règles que la base, avec le numéro de ligne). */
function checkRows(rows: Row[]): Checked {
  const out: LabRangeInput[] = []
  for (const [i, r] of rows.entries()) {
    const n = `Ligne ${i + 1}`
    const from = parseWhole(r.from)
    const to = parseWhole(r.to)
    const [low, high, cl, ch] = [r.low, r.high, r.critLow, r.critHigh].map(parseDecimal)
    if (from === undefined || to === undefined) return { ok: false, error: `${n} : âges en nombres entiers.` }
    if ([low, high, cl, ch].includes(undefined)) return { ok: false, error: `${n} : valeurs en nombres (virgule permise, 4 décimales au plus).` }
    if (low == null && high == null) return { ok: false, error: `${n} : indiquez au moins la normale min ou la normale max.` }
    const min = ageToDays(from ?? 0, r.fromUnit)
    const max = to === null ? null : ageToDays(to, r.toUnit)
    if (max !== null && max <= min) return { ok: false, error: `${n} : l’âge « jusqu’à » doit dépasser l’âge « à partir de ».` }
    if (min > 54750 || (max !== null && max > 54750)) return { ok: false, error: `${n} : âges de 149 ans au plus.` }
    if (low != null && high != null && low > high) return { ok: false, error: `${n} : la normale min dépasse la normale max.` }
    if (cl != null && cl > (low ?? high ?? cl)) return { ok: false, error: `${n} : le seuil critique bas doit être sous la normale min.` }
    if (ch != null && ch < (high ?? low ?? ch)) return { ok: false, error: `${n} : le seuil critique haut doit être au-dessus de la normale max.` }
    if (cl != null && ch != null && cl >= ch) return { ok: false, error: `${n} : le seuil critique bas doit être sous le seuil critique haut.` }
    out.push({ sex: r.sex || null, age_min_days: min, age_max_days: max, low: low ?? null, high: high ?? null,
               critical_low: cl ?? null, critical_high: ch ?? null })
  }
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j]
      if (a.sex === b.sex && a.age_min_days < (b.age_max_days ?? Infinity) && b.age_min_days < (a.age_max_days ?? Infinity)) {
        return { ok: false, error: `Lignes ${i + 1} et ${j + 1} : même sexe et âges qui se chevauchent.` }
      }
    }
  }
  return { ok: true, ranges: out }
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
        <option value="">sexe non renseigné</option>
        <option value="M">homme</option>
        <option value="F">femme</option>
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
const cell = `w-full ${box}`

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
      key: nextKey++, sex: (r.sex ?? '') as Row['sex'], from: from.value, fromUnit: from.unit, to: to.value, toUnit: to.unit,
      low: decimalText(r.low), high: decimalText(r.high), critLow: decimalText(r.critical_low), critHigh: decimalText(r.critical_high),
    }
  }) : [emptyRow()]))
  const [error, setError] = useState<string | null>(null)
  // Version lue à l'ouverture : un enregistrement fait entre-temps par un autre est signalé (40001).
  const [baseVersion] = useState(parameter.updated_at)
  const checked = checkRows(rows)
  const gaps = checked.ok ? coverageGaps(checked.ranges) : []
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!checked.ok) return setError(checked.error)
    setError(null)
    save.mutateAsync({ parameterId: parameter.id, ranges: checked.ranges, updatedAt: baseVersion }).then(onDone, () => undefined)
  }

  const ageInput = (r: Row, which: 'from' | 'to') => (
    <div className="flex gap-1">
      <input aria-label={which === 'from' ? 'À partir de (âge)' : 'Jusqu’à (âge, exclu)'} value={r[which]} inputMode="numeric" maxLength={5}
        placeholder={which === 'to' ? 'aucun' : ''} className={`${box} w-16`} onChange={(e) => update(r.key, { [which]: e.target.value })} />
      <select aria-label="Unité" value={which === 'from' ? r.fromUnit : r.toUnit} className={`${box} w-[4.5rem]`}
        onChange={(e) => update(r.key, which === 'from' ? { fromUnit: e.target.value as AgeUnit } : { toUnit: e.target.value as AgeUnit })}>
        {(Object.keys(AGE_UNIT_LABELS) as AgeUnit[]).map((u) => <option key={u} value={u}>{AGE_UNIT_LABELS[u]}</option>)}
      </select>
    </div>
  )
  const numInput = (r: Row, field: 'low' | 'high' | 'critLow' | 'critHigh', label: string) => (
    <input aria-label={label} value={r[field]} inputMode="decimal" maxLength={14} className={cell}
      onChange={(e) => update(r.key, { [field]: e.target.value })} />
  )

  return (
    <form noValidate onSubmit={submit} className="space-y-2 rounded-sm bg-slate-50 p-3">
      <p className="text-sm font-semibold">Valeurs de référence de {parameter.name}{parameter.unit ? ` (${parameter.unit})` : ''}</p>
      <p className="text-xs text-slate-600">
        Une ligne par sexe et tranche d’âge. « Jusqu’à » est exclu (de 0 à 15 ans = jusqu’à la veille des 15 ans).
        Si deux lignes conviennent, la tranche d’âge la plus étroite l’emporte, puis celle du sexe du patient.
        Une valeur égale à un seuil critique n’est pas critique.
      </p>
      <fieldset disabled={save.isPending} className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-600">
            <tr>
              <th className="pr-2 font-medium">Sexe</th>
              <th className="pr-2 font-medium">À partir de</th>
              <th className="pr-2 font-medium">Jusqu’à (exclu)</th>
              <th className="pr-2 font-medium">Normale min</th>
              <th className="pr-2 font-medium">Normale max</th>
              <th className="pr-2 font-medium">Critique si &lt;</th>
              <th className="pr-2 font-medium">Critique si &gt;</th>
              <th><span className="sr-only">Retirer</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className="align-top">
                <td className="py-1 pr-2">
                  <select aria-label={`Sexe, ligne ${i + 1}`} value={r.sex} className={`${cell} min-w-28`} onChange={(e) => update(r.key, { sex: e.target.value as Row['sex'] })}>
                    <option value="">Les deux</option>
                    <option value="M">Hommes</option>
                    <option value="F">Femmes</option>
                  </select>
                </td>
                <td className="py-1 pr-2">{ageInput(r, 'from')}</td>
                <td className="py-1 pr-2">{ageInput(r, 'to')}</td>
                <td className="py-1 pr-2">{numInput(r, 'low', `Normale min, ligne ${i + 1}`)}</td>
                <td className="py-1 pr-2">{numInput(r, 'high', `Normale max, ligne ${i + 1}`)}</td>
                <td className="py-1 pr-2">{numInput(r, 'critLow', `Critique si moins de, ligne ${i + 1}`)}</td>
                <td className="py-1 pr-2">{numInput(r, 'critHigh', `Critique si plus de, ligne ${i + 1}`)}</td>
                <td className="py-1">
                  <button type="button" className="text-xs text-slate-700 underline" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    Retirer<span className="sr-only"> la ligne {i + 1}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </fieldset>
      {rows.length < 20 && (
        <button type="button" className="text-sm text-(--mod) underline" disabled={save.isPending} onClick={() => setRows((rs) => [...rs, emptyRow()])}>
          Ajouter une ligne
        </button>
      )}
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
