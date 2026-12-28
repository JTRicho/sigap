import { useId, useState } from 'react'
import { useDebounced } from '@/modules/patients/hooks/usePatients'
import { usePartySearch } from '../hooks/useAccounting'
import type { AccountRow, AuxiliaryType, Party } from '../types'
import { AUXILIARY_ONE } from './accountingDisplay'
import { accountText } from './entryChecks'

const INPUT = 'w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)] disabled:bg-slate-100'

/** Comptes proposés pendant la frappe, à poser une fois par écran. */
export function AccountOptions({ id, accounts }: { id: string; accounts: Pick<AccountRow, 'id' | 'account_number' | 'account_name'>[] }) {
  return <datalist id={id}>{accounts.map((a) => <option key={a.id} value={accountText(a)} />)}</datalist>
}

/** Champ de compte : on tape un numéro ou un mot, la liste propose. */
export function AccountInput({ label, listId, value, onChange, disabled = false, visibleLabel = false }: {
  label: string
  listId: string
  value: string
  onChange: (text: string) => void
  disabled?: boolean
  visibleLabel?: boolean
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className={visibleLabel ? 'mb-1 block text-sm font-semibold text-(--mod)' : 'sr-only'}>{label}</label>
      <input id={id} list={listId} value={value} disabled={disabled} autoComplete="off" placeholder="numéro ou nom" className={INPUT}
        onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** Champ simple d'une ligne ou d'un tableau ; sans libellé visible, il reste lu par les lecteurs d'écran. */
export function CellInput({ label, value, onChange, numeric = false, maxLength, placeholder, visibleLabel = false, className = '' }: {
  label: string
  value: string
  onChange: (text: string) => void
  numeric?: boolean
  maxLength?: number
  placeholder?: string
  visibleLabel?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      {visibleLabel && <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>}
      <input id={id} aria-label={visibleLabel ? undefined : label} value={value} maxLength={maxLength} placeholder={placeholder} inputMode={numeric ? 'numeric' : undefined} autoComplete="off"
        className={`${INPUT} ${numeric ? 'text-right' : ''}`} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** Choix d'un tiers : recherche, puis un clic sur le bon nom. */
export function PartyInput({ label, type, value, onChange }: {
  label: string
  type: AuxiliaryType
  value: Party | null
  onChange: (party: Party | null) => void
}) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const search = useDebounced(text.trim())
  const tooShort = type === 'PATIENT' && search.length < 3
  const found = usePartySearch(type, search, open && !tooShort)
  if (value) {
    return (
      <div className="flex items-baseline gap-2 text-sm">
        <span>{value.name}</span>
        <button type="button" className="text-xs text-(--mod) underline" aria-label={`Changer : ${label}`} onClick={() => { onChange(null); setText(''); setOpen(true) }}>Changer</button>
      </div>
    )
  }
  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>
      <input aria-label={label} value={text} placeholder={`Chercher : ${AUXILIARY_ONE[type].toLowerCase()}`} autoComplete="off" className={INPUT}
        onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true) }}
        // La touche Entrée ne doit ni valider la ligne ni enregistrer l'écriture pendant la recherche.
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          e.stopPropagation()
        }} />
      {open && (
        <div className="mt-1 max-h-48 overflow-auto rounded-sm border border-slate-200 bg-white text-sm shadow">
          {tooShort ? <p className="px-2 py-1.5 text-slate-600">Tapez au moins trois lettres.</p>
            : found.isError ? <p role="alert" className="px-2 py-1.5 text-red-800">{found.error.message}</p>
              : !found.data ? <p className="px-2 py-1.5 text-slate-600">Recherche…</p>
                : found.data.length === 0 ? <p className="px-2 py-1.5 text-slate-600">Aucun nom trouvé.</p>
                  : found.data.map((p) => (
                    <button key={p.id} type="button" className="block w-full px-2 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100"
                      onClick={() => { onChange(p); setOpen(false) }}>{p.name}</button>
                  ))}
        </div>
      )}
    </div>
  )
}
