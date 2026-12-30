import { SelectField } from '@/core/ui/SelectField'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import type { Counted } from '../types'
import { countOptions, sameCount, unitIssue } from './units'

/** « Compté en » : l'unité de l'article ou un de ses conditionnements. Rien s'il n'y a pas de choix. */
export function UnitSelect({ label = 'Compté en', units, stockUnit, value, disabled, className = '', onChange }: {
  label?: string
  units: Counted[]
  stockUnit: string
  value: Counted | null
  disabled?: boolean
  className?: string
  onChange: (counted: Counted | null) => void
}) {
  const gone = unitIssue(value, units)
  if (units.length === 0 && !gone) return null
  const options = countOptions(value && gone ? [...units, value] : units, stockUnit)
  return (
    <div className={className}>
      <SelectField label={label} value={options.find((o) => sameCount(o.counted, value))?.value ?? ''} disabled={disabled} placeholder={null}
        options={options.map((o) => ({ value: o.value, label: o.label }))} onChange={(e) => onChange(options.find((o) => o.value === e.target.value)?.counted ?? null)} />
      {gone && <p role="alert" className="mt-1 text-xs text-red-800">{gone}</p>}
    </div>
  )
}

/** « soit 2 000 gants » : ce que vaut la quantité comptée en cartons ; rien si elle est déjà en unités de l'article. */
export function CountedTotal({ counted, quantity, stockUnit }: { counted: Counted | null; quantity: string; stockUnit: string }) {
  const n = parseWhole(quantity)
  return counted && n ? <p className="text-sm font-medium text-slate-900">soit {formatQty(n * counted.units, stockUnit)}</p> : null
}
