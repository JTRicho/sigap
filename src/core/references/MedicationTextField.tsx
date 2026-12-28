import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BOX, LONG_LIST, LONG_LIST_TEXT, MIN_LENGTH, useDelayed } from './searchField'
import { searchMedicines } from './referenceService'

/**
 * Médicament d'un plan de soins : un texte libre, avec des propositions du référentiel et du répertoire
 * national. Ce qui est tapé est gardé tel quel, même sans rien choisir.
 */
export function MedicationTextField({ label, value, readOnly = false, maxLength = 200, placeholder, onChange }: {
  label: string
  value: string
  readOnly?: boolean
  maxLength?: number
  placeholder?: string
  onChange: (text: string) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ label: string; note: string | null } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const typed = value.trim()
  const query = useDelayed(typed)
  // Rien à proposer pour un nom déjà choisi, ni avant que l'on tape.
  const searching = open && !readOnly && typed.length >= MIN_LENGTH && picked?.label !== value
  const results = useQuery({
    queryKey: ['references', 'medicines', query],
    queryFn: () => searchMedicines(query),
    enabled: searching && query.length >= MIN_LENGTH,
    staleTime: 5 * 60_000,
  })
  const waiting = query !== typed || results.isFetching
  const rows = searching && !waiting ? (results.data ?? []) : []
  const active = rows.findIndex((r) => r.id === activeId)
  const expanded = rows.length > 0

  const choose = (index: number) => {
    // Saisie figée pendant un envoi : la liste restée ouverte ne change plus rien.
    if (input.current?.matches(':disabled')) return
    const { label: text, note } = rows[index]
    setPicked({ label: text, note })
    setOpen(false)
    setActiveId(null)
    onChange(text)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false)
    else if (e.key === 'Enter' && searching) {
      // Liste ouverte : Entrée choisit, et n'envoie jamais un nom à moitié tapé.
      e.preventDefault()
      if (active >= 0) choose(active)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && expanded) {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveId(rows[active < 0 && step < 0 ? rows.length - 1 : (active + step + rows.length) % rows.length].id)
    }
  }

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <input ref={input} id={id} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={expanded} aria-controls={`${id}-list`}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} aria-describedby={`${id}-help`}
        placeholder={placeholder} maxLength={maxLength} readOnly={readOnly} value={value}
        onChange={(e) => { setPicked(null); setActiveId(null); setOpen(true); onChange(e.target.value) }}
        onBlur={() => setOpen(false)} onKeyDown={onKeyDown}
        className={`${BOX} outline-none transition focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`} />
      {/* Le champ tient sur une ligne : un nom long, DCI à la fin, y serait coupé. */}
      {picked?.label === value && value.length > 40 && <p className="mt-1 text-sm text-slate-700">{value}</p>}
      <p id={`${id}-help`} aria-live="polite" className="mt-1 text-sm text-slate-600">
        {picked?.note && picked.label === value
          ? <span className="font-semibold text-amber-900">Attention : {picked.note}.</span>
          : !searching ? ''
            : results.isError && !waiting ? 'Recherche impossible : écrivez le médicament en entier.'
              : results.fetchStatus === 'paused' ? 'Pas de connexion : écrivez le médicament en entier.'
                : waiting ? 'Recherche…'
                  : rows.length === 0 ? 'Aucune proposition : le texte sera gardé tel quel.' : `${rows.length} proposition${rows.length > 1 ? 's' : ''}.`}
      </p>
      {expanded && (
        // onMouseDown : garder le curseur dans le champ, sinon la liste se ferme avant le clic.
        <ul id={`${id}-list`} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}
          className="absolute z-20 max-h-72 w-full overflow-y-auto rounded-sm border border-slate-300 bg-white shadow-lg">
          {rows.map((row, i) => (
            <li key={row.id} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => choose(i)}
              ref={(el) => { if (i === active) el?.scrollIntoView?.({ block: 'nearest' }) }}
              className={`cursor-pointer px-3 py-2 text-slate-900 ${i === active ? 'bg-[color-mix(in_oklab,var(--mod)_15%,white)]' : 'hover:bg-slate-100'}`}>
              {row.label}
              {row.note && <span className="ml-2 text-sm font-semibold text-amber-900">{row.note}</span>}
            </li>
          ))}
          {rows.length >= LONG_LIST && <li role="presentation" className="border-t border-slate-200 px-3 py-2 text-sm text-slate-600">{LONG_LIST_TEXT}</li>}
        </ul>
      )}
    </div>
  )
}
