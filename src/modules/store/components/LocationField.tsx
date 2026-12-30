import { useState } from 'react'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import type { LocationRow } from '../types'
import { flattenTree, locationLabel, searchLocations } from './locations'

/** Au-delà, un champ de recherche filtre la liste ; il reçoit aussi le QR code scanné. */
const SHORT_LIST = 5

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
  const [missed, setMissed] = useState(false)
  const active = (locations ?? []).filter((l) => l.is_active)
  const found = search.trim() ? searchLocations(active, search, false) : active
  const options = flattenTree(found, new Set()).map((n) => n.location).filter((l) => !exclude?.includes(l.id))
  const chosen = active.find((l) => l.id === value)
  // Un lecteur de QR code tape le code puis Entrée : il choisit l'emplacement, sans jamais envoyer le formulaire.
  const pick = () => {
    const code = search.trim().toUpperCase()
    const hit = code && (active.find((l) => l.full_code === code) ?? (options.length === 1 ? options[0] : undefined))
    const ok = !!hit && !exclude?.includes(hit.id)
    setMissed(!ok && code !== '')
    if (!ok) return
    onChange(hit.id)
    setSearch('')
  }
  return (
    <div className={`flex flex-wrap items-end gap-2 ${className}`}>
      {active.length > SHORT_LIST && (
        <TextField label="Chercher ou scanner" type="search" className="w-44" value={search} disabled={disabled} placeholder="code scanné ou nom" onChange={(e) => { setSearch(e.target.value); setMissed(false) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pick() } }} />
      )}
      <SelectField label={label} className="min-w-56 flex-1" value={value} disabled={disabled || !locations} placeholder={locations ? placeholder : 'Chargement…'}
        options={[...(chosen && !options.includes(chosen) ? [chosen] : []), ...options].map((l) => ({ value: l.id, label: locationLabel(l) }))}
        onChange={(e) => onChange(e.target.value)} />
      {missed && <p role="alert" className="w-full text-sm text-red-800">« {search.trim()} » : aucun emplacement en service, ou plusieurs. Choisissez dans la liste.</p>}
    </div>
  )
}
