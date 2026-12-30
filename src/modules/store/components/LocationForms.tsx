import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold, numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useLocations, useNextCode, useSaveCodeRules, useSaveLocation } from '../hooks/useStoreSettings'
import type { CodeRule, LocationRow } from '../types'
import { LocationField } from './LocationField'
import { LEVELS, levelsInside } from './locations'

const EXAMPLES: Record<number, string> = {
  1: 'ex. Magasin principal', 2: 'ex. Produits d’entretien', 3: 'ex. Rayonnage du fond', 4: 'ex. Étagère du haut', 5: 'ex. Bac bleu', 6: 'ex. Côté porte',
}
const SEPARATORS = [{ value: '-', label: 'tiret  -' }, { value: '.', label: 'point  .' }, { value: '/', label: 'barre  /' }, { value: '_', label: 'soulignement  _' }, { value: '', label: 'aucun' }]

/** Nouvel emplacement dans `parent` (null : un magasin), ou modification de `location`. */
export function LocationForm({ parent, location, onDone, onCancel }: {
  parent: LocationRow | null; location: LocationRow | null; onDone: (saved: LocationRow) => void; onCancel: () => void
}) {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const save = useSaveLocation()
  const [expectedUpdatedAt] = useState(location?.updated_at ?? null)
  const all = useLocations(facilityId)
  const locations = all.data ?? []
  // Un emplacement qui n'en contient pas d'autres peut encore changer de type ou de place ; la base vérifie qu'il n'a pas servi.
  const movable = !!location && location.level > 1 && all.isSuccess && !locations.some((l) => l.parent_id === location.id)
  const [parentId, setParentId] = useState(location ? location.parent_id : parent?.id ?? null)
  const inside = locations.find((l) => l.id === parentId) ?? parent
  const levels = location && !inside ? [location.level] : levelsInside(inside)
  const [level, setLevel] = useState(location?.level ?? levels[0])
  const moved = !!location && (level !== location.level || parentId !== location.parent_id)
  const [code, setCode] = useState(location?.code ?? '')
  const [name, setName] = useState(location?.name ?? '')
  const [description, setDescription] = useState(location?.description ?? '')
  const [error, setError] = useState<string | null>(null)
  const next = useNextCode(facilityId, parentId, level, !location || moved)
  // Le code proposé part tel quel : un second envoi après une coupure est refusé au lieu de créer un doublon.
  const typed = (moved && code === location.code ? '' : code).trim()
  const twin = name.trim() ? locations.find((l) => l.id !== location?.id && l.parent_id === parentId && fold(l.name.trim()) === fold(name.trim())) : undefined
  const busy = save.isPending
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={location ? 'Modifier l’emplacement' : 'Nouvel emplacement'} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !name.trim() ? 'Donnez une désignation à cet emplacement.'
        : code.trim() && !/^[a-z0-9]{1,12}$/i.test(code.replace(/\s/g, '')) ? 'Code : de 1 à 12 lettres sans accent ou chiffres, sans tiret ni espace.' : null
      setError(problem)
      if (!problem) save.mutate({ facilityId, id: location?.id ?? null, parentId, level, code: typed || next.data || '', name, description, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      {!location && <p className="text-sm">{parent ? <>Dans <strong>{parent.full_code}</strong> · {parent.name}</> : 'Un magasin est au sommet : il contient des zones, des rayonnages, des étagères…'}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {movable && (
          <LocationField label="Dans" className="sm:col-span-2" locations={locations.filter((l) => l.level < 6)} value={parentId ?? ''} exclude={[location.id]} disabled={busy} placeholder="— choisir —"
            onChange={(id) => {
              const to = locations.find((l) => l.id === id)
              if (!to) return
              setParentId(id)
              if (level <= to.level) setLevel(to.level + 1)
            }} />
        )}
        {(!location || movable) && (
          <SelectField label="Type d’emplacement" data-autofocus="" value={String(level)} disabled={busy} placeholder={null}
            options={levels.map((n) => ({ value: String(n), label: LEVELS[n] }))} onChange={(e) => setLevel(Number(e.target.value))} />
        )}
        <TextField label={location && !moved ? 'Code' : 'Code (vide : proposé par SIGAP)'} value={moved && code === location.code ? '' : code} maxLength={12} disabled={busy} placeholder={next.data ?? ''}
          onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <TextField label="Désignation" className="sm:col-span-2" value={name} maxLength={150} disabled={busy} placeholder={EXAMPLES[level]} onChange={(e) => setName(e.target.value)} />
        <TextField label="Description (facult.)" className="sm:col-span-2" value={description} maxLength={300} disabled={busy} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {location && <p className="text-xs text-slate-600">Le code, le type et la place ne changent plus dès que du stock y est passé ou que l’emplacement en contient d’autres.{moved && ' Ici, le code change : imprimez une nouvelle étiquette.'}</p>}
      {twin && <p className="text-sm text-amber-900">« {twin.name} » existe déjà au même endroit ({twin.full_code}). Vérifiez que ce n’est pas un doublon.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Revenir</Button>}
      </div>
    </form>
  )
}

const sample = (r: CodeRule) => `${r.level === 1 ? '' : r.separator}${r.prefix}${'1'.padStart(r.digits || 1, '0')}`

/** Comment SIGAP propose les codes ; un code déjà donné ne change pas. */
export function CodeRulesForm({ initial, onDone }: { initial: CodeRule[]; onDone: () => void }) {
  const { user } = useAuth()
  const save = useSaveCodeRules()
  const [rules, setRules] = useState(initial)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  const set = (level: number, patch: Partial<CodeRule>) => setRules((all) => all.map((r) => (r.level === level ? { ...r, ...patch } : r)))
  return (
    <form noValidate aria-label="Règles des codes" className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = rules.some((r) => !/^[A-Z]{1,6}$/.test(r.prefix)) ? 'Préfixe : de 1 à 6 lettres sans accent.'
        : rules.some((r) => r.digits < 1 || r.digits > 6) ? 'Nombre de chiffres : entre 1 et 6.'
          : !reason.trim() ? 'Indiquez pourquoi les règles changent.' : null
      setError(problem)
      if (!problem) save.mutate({ facilityId: user?.facilityId ?? '', rules, reason }, { onSuccess: onDone })
    }}>
      <p className="text-sm">Ces règles servent à proposer le code des <strong>prochains</strong> emplacements. Les codes déjà donnés restent les mêmes, et vous pouvez toujours écrire un autre code.</p>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-600"><tr><th className="py-1 pr-2 font-medium">Type</th><th className="py-1 pr-2 font-medium">Préfixe</th><th className="py-1 pr-2 font-medium">Chiffres</th><th className="py-1 font-medium">Séparé du code d’avant par</th></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.level} className="align-bottom">
              <th scope="row" className="py-1 pr-2 font-medium">{LEVELS[r.level]}</th>
              <td className="py-1 pr-2"><input aria-label={`Préfixe, ${LEVELS[r.level]}`} className="w-24 rounded-sm border border-slate-300 px-2 py-1" value={r.prefix} maxLength={6} disabled={busy}
                onChange={(e) => set(r.level, { prefix: e.target.value.toUpperCase() })} /></td>
              <td className="py-1 pr-2"><input aria-label={`Nombre de chiffres, ${LEVELS[r.level]}`} className="w-16 rounded-sm border border-slate-300 px-2 py-1" inputMode="numeric" value={r.digits || ''} maxLength={1} disabled={busy}
                onChange={(e) => set(r.level, { digits: parseWhole(numberInput(e.target.value)) ?? 0 })} /></td>
              <td className="py-1">{r.level > 1 && (
                <select aria-label={`Séparateur, ${LEVELS[r.level]}`} className="rounded-sm border border-slate-300 px-2 py-1" value={r.separator} disabled={busy} onChange={(e) => set(r.level, { separator: e.target.value })}>
                  {SEPARATORS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">Exemple : <strong className="font-mono break-all">{rules.map(sample).join('')}</strong></p>
      <TextField label="Pourquoi ce changement" value={reason} maxLength={300} disabled={busy} placeholder="ex. nouveau plan du magasin" onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer les règles'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
