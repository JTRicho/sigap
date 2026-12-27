import type { CSSProperties, ReactNode } from 'react'
import { moduleColorVar, type ModuleColor } from '@/core/navigation/modules'
import { Icon, type IconName } from './Icon'

interface ModulePageProps {
  /** Couleur du module : bandeau, titres de champs, boutons actifs. */
  color: ModuleColor
  title: string
  icon?: IconName
  /** Boutons du bandeau (enregistrer, imprimer…). */
  actions?: ReactNode
  /** Bas de carte (totaux, bouton principal). */
  footer?: ReactNode
  children: ReactNode
}

/** Majuscule au début du titre et après « : » (« Comptabilité : Grand livre »). */
const capitalizeTitle = (title: string) => title.replace(/(^| : )(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())

/**
 * Carte blanche d'un écran, avec le bandeau de couleur du module.
 * La couleur est exposée aux enfants dans la variable CSS --mod :
 * `text-(--mod)`, `bg-(--mod)`, `border-(--mod)`…
 */
export function ModulePage({ color, title, icon, actions, footer, children }: ModulePageProps) {
  const style = { '--mod': moduleColorVar(color) } as CSSProperties
  return (
    <section style={style} className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm bg-white text-slate-900 shadow-lg">
        <header className="flex items-center gap-3 bg-(--mod) px-5 py-2.5 text-white">
          {icon && <Icon name={icon} className="size-5 opacity-90" />}
          <h1 className="text-lg font-semibold tracking-tight">{capitalizeTitle(title)}</h1>
          {actions && <div className="ml-auto flex items-center gap-1 text-sm">{actions}</div>}
        </header>
        <div className="min-h-0 flex-1 overflow-auto px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex items-center gap-4 border-t border-slate-200 px-6 py-3">
            {footer}
          </footer>
        )}
      </div>
    </section>
  )
}
