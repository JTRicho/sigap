import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/core/ui/Button'

interface EntryListProps<T extends { key: string }> {
  entries: T[]
  onChange: (entries: T[]) => void
  create: () => T
  max: number
  /** Nom d'une ligne : « médicament », « soin ». */
  noun: string
  /** Bouton qui valide une nouvelle ligne et la replie : « Ajouter à l’ordonnance ». */
  confirmLabel: string
  /** Ce qui empêche de valider la ligne, ou null. */
  problemOf: (entry: T) => string | null
  /** Vrai pour dire ce qui manque sans attendre le bouton (après un enregistrement refusé). */
  showProblem?: (entry: T) => boolean
  summaryOf: (entry: T) => { title: string; details: string; missing?: string }
  /** Toujours visible sous la ligne, même repliée (alertes). */
  noticeOf?: (entry: T, folded: boolean) => ReactNode
  renderForm: (entry: T, rank: number, change: (entry: T) => void) => ReactNode
}

/**
 * Lignes saisies une à une : le formulaire d'une ligne se replie sur un résumé dès qu'elle est validée.
 * Une ligne encore ouverte fait déjà partie de la saisie : elle est enregistrée avec le reste.
 */
export function EntryList<T extends { key: string }>({
  entries, onChange, create, max, noun, confirmLabel, problemOf, showProblem, summaryOf, noticeOf, renderForm,
}: EntryListProps<T>) {
  const [open, setOpen] = useState<Record<string, 'new' | 'edit' | undefined>>({})
  const [refused, setRefused] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Ligne (ou bouton d'ajout) où placer le curseur après l'action, sinon il se perd avec l'élément retiré.
  const focus = useRef<string | null>(null)
  useEffect(() => {
    if (focus.current === null) return
    const target = root.current?.querySelector(`[data-entry="${focus.current}"]`)
    focus.current = null
    const field = target?.matches('button') ? target : target?.querySelector('input, select, button')
    if (field instanceof HTMLElement) field.focus()
  })

  const adding = entries.some((e) => open[e.key] === 'new')
  const show = (key: string, mode: 'new' | 'edit' | undefined) => setOpen((o) => ({ ...o, [key]: mode }))

  function add() {
    const entry = create()
    onChange([...entries, entry])
    show(entry.key, 'new')
    focus.current = entry.key
  }
  function confirm(entry: T) {
    if (problemOf(entry) !== null) {
      setRefused(entry.key)
      return
    }
    setRefused(null)
    focus.current = open[entry.key] === 'new' && entries.length < max ? 'add' : entry.key
    show(entry.key, undefined)
  }
  function remove(entry: T) {
    // Le bouton d'ajout est masqué tant qu'une autre ligne est en cours : le curseur va alors sur elle.
    focus.current = entries.find((e) => e.key !== entry.key && open[e.key] === 'new')?.key ?? 'add'
    onChange(entries.filter((e) => e.key !== entry.key))
  }

  return (
    <div ref={root} className="space-y-3">
      {entries.length > 0 && (
        <ol className="space-y-2">
          {entries.map((entry, i) => {
            const rank = i + 1
            const mode = open[entry.key]
            const problem = mode && (refused === entry.key || showProblem?.(entry)) ? problemOf(entry) : null
            const removeButton = (
              <Button variant="outline" aria-label={`Retirer le ${noun} ${rank}`} onClick={() => remove(entry)}>Retirer</Button>
            )
            if (!mode) {
              const { title, details, missing } = summaryOf(entry)
              return (
                <li key={entry.key} data-entry={entry.key} className="space-y-2 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 basis-60 text-sm text-slate-900">
                      <span className="font-semibold">{rank}. {title}</span>
                      {details && <span> : {details}</span>}
                      {missing && <span className="block text-amber-900">{missing}</span>}
                    </p>
                    <Button variant="outline" aria-label={`Modifier le ${noun} ${rank}`}
                      onClick={() => { show(entry.key, 'edit'); focus.current = entry.key }}>
                      Modifier
                    </Button>
                    {removeButton}
                  </div>
                  {noticeOf?.(entry, true)}
                </li>
              )
            }
            return (
              <li key={entry.key} data-entry={entry.key} className="space-y-3 rounded-sm border border-(--mod) p-3">
                {renderForm(entry, rank, (next) => onChange(entries.map((e) => (e.key === entry.key ? next : e))))}
                {noticeOf?.(entry, false)}
                {problem && <p role="alert" className="text-sm font-medium text-red-800">{problem}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="module" onClick={() => confirm(entry)}>{mode === 'new' ? confirmLabel : 'Valider la modification'}</Button>
                  {removeButton}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {!adding && entries.length < max && (
        <Button variant="dark" icon="plus" data-entry="add" onClick={add}>Ajouter un {noun}</Button>
      )}
    </div>
  )
}
