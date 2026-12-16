import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { useSetLabRanges } from '../../hooks/useLab'
import type { LabCatalogParameter, LabRangeInput } from '../../types'
import { ageToDays, AGE_UNIT_LABELS, decimalText, parseDecimal, parseWhole, splitAge, type AgeUnit } from './catalogUtils'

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

const cell = 'w-full rounded-sm border border-slate-300 bg-white px-1.5 py-1 text-sm'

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
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  function submit(e: FormEvent) {
    e.preventDefault()
    const out: LabRangeInput[] = []
    for (const [i, r] of rows.entries()) {
      const n = `Ligne ${i + 1}`
      const from = parseWhole(r.from)
      const to = parseWhole(r.to)
      const [low, high, cl, ch] = [r.low, r.high, r.critLow, r.critHigh].map(parseDecimal)
      if (from === undefined || to === undefined) return setError(`${n} : âges en nombres entiers.`)
      if ([low, high, cl, ch].includes(undefined)) return setError(`${n} : valeurs en nombres (virgule permise, 4 décimales au plus).`)
      if (low === null && high === null) return setError(`${n} : indiquez au moins une borne (basse ou haute).`)
      const min = ageToDays(from ?? 0, r.fromUnit)
      const max = to === null ? null : ageToDays(to, r.toUnit)
      if (max !== null && max <= min) return setError(`${n} : l’âge « jusqu’à » doit dépasser l’âge « à partir de ».`)
      if (min > 54750 || (max !== null && max > 54750)) return setError(`${n} : 150 ans au plus.`)
      if (low != null && high != null && low > high) return setError(`${n} : la borne basse dépasse la borne haute.`)
      if (cl != null && cl > (low ?? high ?? cl)) return setError(`${n} : le seuil critique bas doit être sous la borne basse.`)
      if (ch != null && ch < (high ?? low ?? ch)) return setError(`${n} : le seuil critique haut doit être au-dessus de la borne haute.`)
      out.push({ sex: r.sex || null, age_min_days: min, age_max_days: max, low: low ?? null, high: high ?? null,
                 critical_low: cl ?? null, critical_high: ch ?? null })
    }
    setError(null)
    save.mutateAsync({ parameterId: parameter.id, ranges: out }).then(onDone, () => undefined)
  }

  const ageInput = (r: Row, which: 'from' | 'to') => (
    <div className="flex gap-1">
      <input aria-label={which === 'from' ? 'À partir de (âge)' : 'Jusqu’à (âge, exclu)'} value={r[which]} inputMode="numeric" maxLength={5}
        placeholder={which === 'to' ? 'aucun' : ''} className={`${cell} w-16`} onChange={(e) => update(r.key, { [which]: e.target.value })} />
      <select aria-label="Unité" value={which === 'from' ? r.fromUnit : r.toUnit} className={`${cell} w-[4.5rem]`}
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
        Si deux lignes conviennent, la tranche la plus étroite l’emporte, puis celle du sexe du patient.
      </p>
      <fieldset disabled={save.isPending} className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-600">
            <tr>
              <th className="pr-2 font-medium">Sexe</th>
              <th className="pr-2 font-medium">À partir de</th>
              <th className="pr-2 font-medium">Jusqu’à (exclu)</th>
              <th className="pr-2 font-medium">Borne basse</th>
              <th className="pr-2 font-medium">Borne haute</th>
              <th className="pr-2 font-medium">Critique si moins de</th>
              <th className="pr-2 font-medium">Critique si plus de</th>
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
                <td className="py-1 pr-2">{numInput(r, 'low', `Borne basse, ligne ${i + 1}`)}</td>
                <td className="py-1 pr-2">{numInput(r, 'high', `Borne haute, ligne ${i + 1}`)}</td>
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
      <p className="text-xs text-slate-600">Les résultats déjà saisis gardent les valeurs de référence du jour de leur saisie.</p>
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer les valeurs de référence'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}
