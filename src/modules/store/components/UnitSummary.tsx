import type { ItemSheet } from '../types'
import { Info } from './Parts'
import { unitText } from './units'

/** Dans quoi un article s'achète, se stocke, se distribue et se consomme. */
export function UnitSummary({ sheet }: { sheet: ItemSheet }) {
  return (
    <dl className="grid max-w-5xl gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
      <Info label="On le stocke par">{sheet.unit_label}</Info>
      <Info label="On l’achète par">{sheet.purchase_unit ?? sheet.unit_label}</Info>
      <Info label="On le distribue par">{sheet.issue_unit ?? sheet.unit_label}</Info>
      <Info label="On le consomme par">{sheet.consumption_unit ?? sheet.unit_label}</Info>
      <div className="sm:col-span-4">
        <dt className="text-xs text-slate-600">Équivalences</dt>
        <dd>{sheet.units.length === 0 ? 'aucune' : <ul>{sheet.units.map((u) => <li key={u.unit}>{unitText(u, sheet.unit_label)}</li>)}</ul>}</dd>
      </div>
    </dl>
  )
}
