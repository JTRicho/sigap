import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from './Button'

interface EntryListProps<T extends { key: string }> {
  entries: T[]
  onChange: (entries: T[]) => void
  /** Nouvelle ligne vide. Absent : la liste est fixée d'avance, rien ne s'ajoute. */
  create?: () => T
  max: number
  /** Permet d'ouvrir une nouvelle ligne avant d'avoir fini la précédente. */
  addAnytime?: boolean
  /** Lignes de départ déjà ouvertes, à remplir (sinon repliées). */
  startOpen?: boolean
  /** Lignes déjà préparées (commande…), à compléter : la première incomplète s'ouvre, puis la suivante à chaque validation. */
  guided?: boolean
  /** Dans un formulaire qui s'envoie : Entrée valide la ligne en cours, sans envoyer le tout. */
  confirmOnEnter?: boolean
  /** Nom d'une ligne : « médicament », « soin », « article ». */
  noun: string
  /** « la ligne », « une ligne ». */
  feminine?: boolean
  /** Bouton qui valide une nouvelle ligne et la replie : « Ajouter à l’ordonnance ». */
  confirmLabel: string
  /** Bouton qui ouvre une nouvelle ligne, sinon « Ajouter un … ». */
  addLabel?: string
  /** Bouton qui pose une ligne sœur juste après (« Ajouter un autre lot »). */
  sibling?: { label: string; create: (entry: T) => T; when: (entry: T) => boolean }
  /** Faux : la ligne ne se retire pas. */
  canRemove?: (entry: T) => boolean
  /** Ce qui empêche de valider la ligne parmi `entries`, ou null. */
  problemOf: (entry: T, entries: T[]) => string | null
  /** Vrai pour dire ce qui manque sans attendre le bouton (après un enregistrement refusé). */
  showProblem?: (entry: T) => boolean
  summaryOf: (entry: T) => { title: string; details: string; missing?: string }
  /** Toujours visible sous la ligne, même repliée (alertes). */
  noticeOf?: (entry: T, folded: boolean) => ReactNode
  renderForm: (entry: T, rank: number, change: (entry: T) => void) => ReactNode
}

/** Majuscule au début : le même texte sert aussi après « Ligne 2 : ». */
function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Lignes saisies une à une : le formulaire d'une ligne se replie sur un résumé dès qu'elle est validée.
 * Une ligne encore ouverte fait déjà partie de la saisie : elle est enregistrée avec le reste.
 */
export function EntryList<T extends { key: string }>({
  entries, onChange, create, max, addAnytime = false, startOpen = false, guided = false, confirmOnEnter = false, noun, feminine = false, confirmLabel, addLabel,
  sibling, canRemove, problemOf, showProblem, summaryOf, noticeOf, renderForm,
}: EntryListProps<T>) {
  const [open, setOpen] = useState<Record<string, 'new' | 'edit' | undefined>>(() => {
    if (startOpen) return Object.fromEntries(entries.map((e) => [e.key, 'new' as const]))
    const first = guided ? entries.find((e) => problemOf(e, entries) !== null) : undefined
    return first ? { [first.key]: 'edit' } : {}
  })
  const [refused, setRefused] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Ligne (ou bouton d'ajout) où placer le curseur après l'action, sinon il se perd avec l'élément retiré.
  const focus = useRef<string | null>(null)
  useEffect(() => {
    if (focus.current === null) return
    const target = root.current?.querySelector(`[data-entry="${focus.current}"]`)
    focus.current = null
    const field = target?.matches('button') ? target : target?.querySelector('[data-first]') ?? target?.querySelector('input, select, button')
    if (field instanceof HTMLElement) field.focus()
  })

  const theNoun = /^[aeiouéè]/.test(noun) ? `l’${noun}` : `${feminine ? 'la' : 'le'} ${noun}`
  const adding = entries.some((e) => open[e.key] === 'new')
  const show = (key: string, mode: 'new' | 'edit' | undefined) => setOpen((o) => ({ ...o, [key]: mode }))

  function add() {
    if (!create) return
    const entry = create()
    onChange([...entries, entry])
    show(entry.key, 'new')
    focus.current = entry.key
  }
  /** Saisie guidée : ouvre la ligne incomplète qui suit, et renvoie sa clé. */
  function openNext(entry: T, left = entries): string | undefined {
    if (!guided) return undefined
    const at = entries.indexOf(entry)
    const next = [...entries.slice(at + 1), ...entries.slice(0, at)].find((e) => problemOf(e, left) !== null)
    if (next && !open[next.key]) show(next.key, 'edit')
    return next?.key
  }
  function confirm(entry: T) {
    if (problemOf(entry, entries) !== null) {
      setRefused(entry.key)
      return
    }
    setRefused(null)
    show(entry.key, undefined)
    focus.current = openNext(entry) ?? (open[entry.key] === 'new' && create && entries.length < max ? 'add' : entry.key)
  }
  function addSibling(entry: T, make: (entry: T) => T) {
    const added = make(entry)
    const at = entries.indexOf(entry) + 1
    onChange([...entries.slice(0, at), added, ...entries.slice(at)])
    // La ligne d'origine se replie si elle est complète.
    if (problemOf(entry, entries) === null) show(entry.key, undefined)
    show(added.key, 'edit')
    focus.current = added.key
  }
  function onEnter(event: KeyboardEvent, entry: T) {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    // Dans un champ qui cherche ou propose une liste, Entrée sert à choisir : la ligne n'est pas finie.
    if (event.target.type !== 'search' && !event.target.hasAttribute('list')) confirm(entry)
  }
  function remove(entry: T) {
    const left = entries.filter((e) => e.key !== entry.key)
    // Le bouton d'ajout est masqué tant qu'une autre ligne est en cours : le curseur va alors sur elle.
    focus.current = entries.find((e) => e.key !== entry.key && open[e.key] === 'new')?.key
      ?? (open[entry.key] ? openNext(entry, left) : undefined) ?? 'add'
    onChange(left)
  }

  return (
    <div ref={root} className="space-y-3">
      {entries.length > 0 && (
        <ol className="space-y-2">
          {entries.map((entry, i) => {
            const rank = i + 1
            const mode = open[entry.key]
            const problem = mode && (refused === entry.key || showProblem?.(entry)) ? problemOf(entry, entries) : null
            const otherButtons = (
              <>
                {sibling?.when(entry) && entries.length < max && (
                  <Button variant="outline" aria-label={`${sibling.label}, après ${theNoun} ${rank}`} onClick={() => addSibling(entry, sibling.create)}>{sibling.label}</Button>
                )}
                {(canRemove?.(entry) ?? true) && (
                  <Button variant="outline" aria-label={`Retirer ${theNoun} ${rank}`} onClick={() => remove(entry)}>Retirer</Button>
                )}
              </>
            )
            if (!mode) {
              const { title, details, missing } = summaryOf(entry)
              return (
                <li key={entry.key} data-entry={entry.key} className="space-y-2 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 basis-60 text-sm text-slate-900">
                      <span className="font-semibold">{rank}. {title}</span>
                      {details && <span> : {details}</span>}
                      {missing && <span className="block text-amber-900">{sentence(missing)}</span>}
                    </p>
                    <Button variant="outline" aria-label={`Modifier ${theNoun} ${rank}`}
                      onClick={() => { show(entry.key, 'edit'); focus.current = entry.key }}>
                      Modifier
                    </Button>
                    {otherButtons}
                  </div>
                  {noticeOf?.(entry, true)}
                </li>
              )
            }
            return (
              <li key={entry.key} data-entry={entry.key} className="space-y-3 rounded-sm border border-(--mod) p-3"
                onKeyDown={confirmOnEnter ? (e) => onEnter(e, entry) : undefined}>
                {renderForm(entry, rank, (next) => onChange(entries.map((e) => (e.key === entry.key ? next : e))))}
                {noticeOf?.(entry, false)}
                {problem && <p role="alert" className="text-sm font-medium text-red-800">{sentence(problem)}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="module" onClick={() => confirm(entry)}>{mode === 'new' ? confirmLabel : guided ? `Valider ${theNoun}` : 'Valider la modification'}</Button>
                  {otherButtons}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {create && (addAnytime || !adding) && entries.length < max && (
        <Button variant="dark" icon="plus" data-entry="add" onClick={add}>{addLabel ?? `Ajouter ${feminine ? 'une' : 'un'} ${noun}`}</Button>
      )}
    </div>
  )
}
