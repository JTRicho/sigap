import { useId, useState, type ReactNode } from 'react'

interface FoldingSectionProps {
  title: string
  /** Ce que contient la section, en une ligne : lu quand elle est repliée. */
  summary?: string
  /** À lire même section repliée (alertes de l'ordonnance). */
  badge?: ReactNode
  defaultOpen?: boolean
  /** Une saisie n'est pas terminée : la section reste ouverte pour qu'elle ne soit pas oubliée. */
  unfinished?: boolean
  children: ReactNode
}

/** Section d'un long formulaire, à replier. Le contenu reste en place : rien de ce qui est saisi n'est perdu. */
export function FoldingSection({ title, summary, badge, defaultOpen = false, unfinished = false, children }: FoldingSectionProps) {
  const id = useId()
  const [wanted, setWanted] = useState(defaultOpen)
  const open = wanted || unfinished
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-sm border border-slate-200">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          aria-disabled={unfinished}
          onClick={() => { if (!unfinished) setWanted(!open) }}
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-sm px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-(--mod) aria-disabled:cursor-default aria-disabled:hover:bg-transparent"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-4 shrink-0 text-(--mod) transition-transform ${open ? 'rotate-90' : ''}`}>
            <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span id={`${id}-title`} className="text-base font-semibold text-slate-800">{title}</span>
          {!open && summary && <span className="min-w-0 flex-1 basis-40 truncate text-sm text-slate-600">{summary}</span>}
          {unfinished && <span className="text-sm text-slate-600">saisie à terminer</span>}
          {!open && badge}
        </button>
      </h3>
      <div id={`${id}-body`} hidden={!open} className="space-y-3 px-4 pb-4">{children}</div>
    </section>
  )
}
