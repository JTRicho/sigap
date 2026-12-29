import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/core/ui/Button'
import { BOX, LONG_LIST, LONG_LIST_TEXT, MIN_LENGTH, useDelayed } from './searchField'

/** Choix enregistré : une ligne du référentiel (id) OU un texte écrit en clair, jamais les deux. */
export interface ReferenceValue {
  id: string | null
  freeText: string
}
export interface ReferenceChoice<T> extends ReferenceValue {
  /** Ligne choisie ; null pour un texte écrit en clair ou un champ vidé. */
  row: T | null
}

interface ReferencePickerProps<T extends { id: string }> {
  label: string
  value: ReferenceValue
  /** Ligne déjà enregistrée (lue avec le dossier) ; ignorée si ce n'est pas celle de `value`. */
  selected: { id: string; label: string } | null
  onChange: (choice: ReferenceChoice<T>) => void
  /** Texte tapé mais pas encore choisi : à vérifier avant d'enregistrer, sinon il serait perdu. */
  onPendingText?: (text: string) => void
  /** Nom du référentiel, pour ne pas mélanger les résultats en mémoire. */
  kind: string
  search: (query: string) => Promise<T[]>
  labelOf: (row: T) => string
  /** Avertissement montré à côté d'une ligne, puis sous le champ une fois choisie. */
  noteOf?: (row: T) => string | null
  /** Vrai si la ligne se garde en texte (elle n'est pas dans le référentiel). */
  asText?: (row: T) => boolean
  /** Origine d'un texte enregistré. */
  textOrigin?: (text: string) => string
  placeholder?: string
  maxLength?: number
  className?: string
}

const FREE = 'free-text'

/** Champ de recherche dans un référentiel, avec la possibilité d'écrire en clair ce qui n'y est pas. */
export function ReferencePicker<T extends { id: string }>({
  label, value, selected, onChange, onPendingText, kind, search, labelOf, noteOf, asText, textOrigin = () => 'écrit en clair', placeholder, maxLength = 200, className = '',
}: ReferencePickerProps<T>) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  // Option désignée au clavier, par sa clé : la liste change pendant la recherche, un rang ne suffit pas.
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const refocus = useRef(false)
  // Libellé de la dernière ligne choisie ici (le parent n'a que l'ancien tant qu'il n'a pas relu).
  const [picked, setPicked] = useState<{ id: string; label: string; note?: string | null } | null>(null)

  const typed = text.trim()
  const query = useDelayed(typed)
  const results = useQuery({
    queryKey: ['references', kind, query],
    queryFn: () => search(query),
    enabled: query.length >= MIN_LENGTH,
    staleTime: 5 * 60_000,
  })
  const ready = typed.length >= MIN_LENGTH
  const offline = ready && results.fetchStatus === 'paused'
  const waiting = ready && !offline && (query !== typed || results.isFetching)
  const rows = ready && !waiting ? (results.data ?? []) : []
  const keys = ready ? [...rows.map((r) => r.id), FREE] : []
  const active = activeKey === null ? -1 : keys.indexOf(activeKey)
  const chosen = Boolean(value.id || value.freeText)

  // Après un choix (ou « Changer »), le curseur reste sur ce champ.
  useEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    rootRef.current?.querySelector<HTMLElement>('input, button')?.focus()
  }, [chosen])
  useEffect(() => {
    if (activeKey !== null) rootRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [activeKey])

  const type = (next: string) => {
    setText(next)
    setActiveKey(null)
    setOpen(true)
    onPendingText?.(next.trim())
  }
  const choose = (choice: ReferenceChoice<T>) => {
    setPicked(choice.row && { id: choice.row.id, label: labelOf(choice.row), note: noteOf?.(choice.row) })
    setText('')
    setOpen(false)
    setActiveKey(null)
    onPendingText?.('')
    refocus.current = true
    onChange(choice.row && asText?.(choice.row) ? { id: null, freeText: labelOf(choice.row), row: choice.row } : choice)
  }
  const chooseAt = (index: number) => {
    // Saisie figée pendant un enregistrement : la liste restée ouverte ne doit plus rien changer.
    if (rootRef.current?.querySelector('input')?.matches(':disabled')) return
    const row = rows[index]
    choose(row ? { id: row.id, freeText: '', row } : { id: null, freeText: typed, row: null })
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && active >= 0) chooseAt(active)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && keys.length > 0) {
      e.preventDefault()
      setOpen(true)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveKey(keys[active < 0 && step < 0 ? keys.length - 1 : (active + step + keys.length) % keys.length])
    }
  }

  if (chosen) {
    const shown = value.id ? [picked, selected].find((s) => s?.id === value.id)?.label ?? 'Choix enregistré' : value.freeText
    const note = picked?.label === shown ? picked.note : null
    return (
      <div ref={rootRef} className={className} role="group" aria-labelledby={`${id}-label`}>
        <span id={`${id}-label`} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</span>
        <div className="flex items-stretch gap-2">
          <p className={BOX}>
            {shown}
            {!value.id && <span className="ml-2 text-sm text-slate-600">({textOrigin(value.freeText)})</span>}
          </p>
          <Button variant="outline" aria-label={`Changer : ${label}`}
            onClick={() => choose({ id: null, freeText: '', row: null })}>
            Changer
          </Button>
        </div>
        {note && <p className="mt-1 text-sm font-semibold text-amber-900">Attention : {note}.</p>}
      </div>
    )
  }

  const option = (index: number) =>
    `cursor-pointer px-3 py-2 text-slate-900 ${index === active ? 'bg-[color-mix(in_oklab,var(--mod)_15%,white)]' : 'bg-white hover:bg-slate-100'}`
  const expanded = open && keys.length > 0
  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <input
        id={id}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={`${id}-list`}
        aria-activedescendant={expanded && active >= 0 ? `${id}-${active}` : undefined}
        aria-describedby={`${id}-help`}
        placeholder={placeholder}
        maxLength={maxLength}
        value={text}
        onChange={(e) => type(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={`${BOX} outline-none transition focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
      />
      <p id={`${id}-help`} aria-live="polite" className={`mt-1 text-sm ${results.isError || offline || (typed && !open) ? 'text-red-800' : 'text-slate-600'}`}>
        {ready && results.isError && !waiting
          ? `Recherche impossible : ${results.error.message} Vous pouvez écrire en clair.`
          : typed && !open
            ? 'Rien n’est encore choisi : prenez une ligne de la liste ou écrivez en clair.'
            : waiting
              ? 'Recherche…'
              : offline
                ? 'Pas de connexion : la recherche est impossible. Vous pouvez écrire en clair.'
              : ready && rows.length === 0
                ? 'Aucun résultat.'
                : ready ? `${rows.length} proposition${rows.length > 1 ? 's' : ''}.` : ''}
      </p>
      {expanded && (
        // onMouseDown : garder le curseur dans le champ, sinon la liste se ferme avant le clic.
        <ul id={`${id}-list`} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}
          className="absolute z-20 max-h-72 w-full overflow-y-auto rounded-sm border border-slate-300 bg-white shadow-lg">
          {rows.map((row, i) => (
            <li key={row.id} id={`${id}-${i}`} role="option" aria-selected={i === active} className={option(i)} onClick={() => chooseAt(i)}>
              {labelOf(row)}
              {noteOf?.(row) && <span className="ml-2 text-sm font-semibold text-amber-900">{noteOf(row)}</span>}
            </li>
          ))}
          {rows.length >= LONG_LIST && <li role="presentation" className="border-t border-slate-200 px-3 py-2 text-sm text-slate-600">{LONG_LIST_TEXT}</li>}
          <li id={`${id}-${rows.length}`} role="option" aria-selected={active === rows.length}
            className={`${option(rows.length)} sticky bottom-0 border-t border-slate-200 font-semibold`} onClick={() => chooseAt(rows.length)}>
            Écrire en clair : « {typed} »
          </li>
        </ul>
      )}
    </div>
  )
}
