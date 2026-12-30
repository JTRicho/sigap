import { SelectField } from '@/core/ui/SelectField'
import type { Counted } from '../types'
import { countOptions } from './units'

/** « Compté en » : l'unité de l'article ou un de ses conditionnements. Rien s'il n'y a pas de choix. */
export function UnitSelect({ label = 'Compté en', units, stockUnit, value, disabled, className = '', onChange }: {
  label?: string
  units: Counted[]
  stockUnit: string
  value: string
  disabled?: boolean
  className?: string
  onChange: (unit: string) => void
}) {
  if (units.length === 0) return null
  return <SelectField label={label} className={className} value={value} disabled={disabled} placeholder={null} options={countOptions(units, stockUnit)} onChange={(e) => onChange(e.target.value)} />
}
