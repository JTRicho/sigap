import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { moduleColorVar, type ModuleColor } from '@/core/navigation/modules'

interface DialogProps {
  title: string
  /** Appelé par Échap (sauf si `locked`) ; le contenu garde ses propres boutons. */
  onClose: () => void
  /** Vrai pendant un envoi : Échap ne ferme pas. */
  locked?: boolean
  /** Largeur : fenêtre de saisie ou aperçu d'un document. */
  size?: 'md' | 'lg'
  /** Couleur du module (la fenêtre est sortie du cadre de la page). */
  color: ModuleColor
  children: ReactNode
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'

/** Fenêtre au-dessus de la page : le clavier y reste, Échap la ferme, le focus revient d'où il vient. */
export function Dialog({ title, onClose, locked = false, size = 'md', color, children }: DialogProps) {
  const titleId = useId()
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const before = document.activeElement
    const first = box.current?.querySelector<HTMLElement>('[data-autofocus]') ?? box.current
    first?.focus()
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus() }
  }, [])

  // Un bouton désactivé pendant l'envoi perd le clavier : on le ramène dans la fenêtre.
  useEffect(() => {
    if (!locked && box.current && !box.current.contains(document.activeElement)) box.current.focus()
  }, [locked])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (!locked) onClose()
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const [first, last] = [items[0], items[items.length - 1]]
    if (!first || !last) return
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      style={{ '--mod': moduleColorVar(color) } as React.CSSProperties}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`flex max-h-full w-full flex-col rounded-sm bg-white shadow-xl outline-none ${size === 'lg' ? 'max-w-3xl' : 'max-w-xl'}`}
      >
        <h2 id={titleId} className="rounded-t-sm bg-(--mod) px-4 py-3 text-lg font-medium text-white">{title}</h2>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
