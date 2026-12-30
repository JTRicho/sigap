import { useState } from 'react'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import type { LocationRow } from '../types'
import { flattenTree, locationLabel, searchLocations } from './locations'

/** Au-delà, un champ de recherche filtre la liste. */
const LONG_LIST = 25

/** Choisir un emplacement en service. `placeholder` : ce que veut dire l'absence de choix. */
export function LocationField({ label, locations, value, onChange, placeholder, disabled, exclude, className = '' }: {
  label: string
  locations: LocationRow[] | undefined
  value: string
  onChange: (id: string) => void
  placeholder: string
  disabled?: boolean
  exclude?: string[]
  className?: string
}) {
  const [search, setSearch] = useState('')
  const active = (locations ?? []).filter((l) => l.is_active)
  const found = search.trim() ? searchLocations(active, search, false) : active
  const options = flattenTree(found, new Set()).map((n) => n.location).filter((l) => !exclude?.includes(l.id))
  const chosen = active.find((l) => l.id === value)
  return (
    <div className={`flex flex-wrap items-end gap-2 ${className}`}>
      {active.length > LONG_LIST && (
        <TextField label="Chercher un emplacement" type="search" className="w-44" value={search} disabled={disabled} placeholder="code ou nom" onChange={(e) => setSearch(e.target.value)} />
      )}
      <SelectField label={label} className="min-w-56 flex-1" value={value} disabled={disabled || !locations} placeholder={locations ? placeholder : 'Chargement…'}
        options={[...(chosen && !options.includes(chosen) ? [chosen] : []), ...options].map((l) => ({ value: l.id, label: locationLabel(l) }))}
        onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
