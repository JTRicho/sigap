import type { CSSProperties } from 'react'
import { Link, useMatch } from 'react-router'
import { Icon, type IconName } from '@/core/ui/Icon'

interface RailTileProps {
  to: string
  label: string
  shortLabel?: string
  icon: IconName
  /** Couleur de la tuile quand l'écran est ouvert. */
  activeColor: string
  end?: boolean
  /** Remplace le calcul d'après l'adresse, quand deux tuiles mènent au même module. */
  active?: boolean
}

/** Tuile carrée du menu de gauche ; prend la couleur du module quand elle est active. */
export function RailTile({ to, label, shortLabel, icon, activeColor, end = false, active }: RailTileProps) {
  const matches = useMatch({ path: to, end }) !== null
  const isActive = active ?? matches
  return (
    <Link
      to={to}
      aria-current={isActive ? 'page' : undefined}
      title={label}
      aria-label={label}
      style={{ '--tile': activeColor } as CSSProperties}
      className={`flex h-12 w-20 shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
        isActive ? 'bg-(--tile) shadow-md' : 'bg-shell-tile hover:bg-shell-tile-hover'
      }`}
    >
      <Icon name={icon} className="size-6" />
      {shortLabel && <span className="text-[11.5px] leading-none">{shortLabel}</span>}
    </Link>
  )
}
