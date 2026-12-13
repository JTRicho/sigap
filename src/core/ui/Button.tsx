import type { ButtonHTMLAttributes } from 'react'
import { Icon, type IconName } from './Icon'

type Variant = 'dark' | 'module' | 'ghost' | 'outline'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  icon?: IconName
}

const VARIANTS: Record<Variant, string> = {
  // Bouton d'action secondaire, sombre et compact (« + Ajouter… »).
  dark: 'bg-slate-800 text-white hover:bg-slate-700',
  // Bouton principal, dans la couleur du module (--mod).
  module: 'bg-(--mod) text-white hover:brightness-95',
  // Bouton discret dans un bandeau coloré.
  ghost: 'text-white/95 hover:bg-white/15',
  // Bouton secondaire sur fond blanc (« Annuler », « Absent »).
  outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
}

export function Button({ variant = 'dark', icon, className = '', children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 min-h-9 rounded-sm px-3 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--mod) disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} className="size-4" />}
      {children}
    </button>
  )
}
