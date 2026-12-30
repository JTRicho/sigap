import { SelectField } from '@/core/ui/SelectField'
import type { CategoryKind, CategoryRow } from '../types'
import { categoryPath } from './storeDisplay'

/** Choisir une catégorie ou une sous-catégorie en service. `root` : seulement celle-ci et ses sous-catégories. */
export function CategorySelect({ label = 'Catégorie', categories, kind, root, value, disabled, className, onChange }: {
  label?: string
  categories: CategoryRow[] | undefined
  kind: CategoryKind
  root?: string
  value: string
  disabled?: boolean
  className?: string
  onChange: (id: string) => void
}) {
  const all = categories ?? []
  const options = all.filter((c) => c.kind === kind && (c.id === value || (c.is_active && (!root || c.id === root || c.parent_id === root))))
    .map((c) => ({ value: c.id, label: categoryPath(all, c.id) })).sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  return <SelectField label={label} className={className} value={value} disabled={disabled || !categories} placeholder={categories ? '— choisir —' : 'Chargement…'} options={options} onChange={(e) => onChange(e.target.value)} />
}
