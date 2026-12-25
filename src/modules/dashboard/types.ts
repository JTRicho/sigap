/** Un compteur « à faire maintenant ». */
export interface DashboardTask {
  key: string
  value: number
  /** Combien sont urgents ou en retard. */
  alert: number
  /** Le plus ancien à ouvrir, quand aucune liste ne les montre tous ; ou le code de la liste à ouvrir. */
  target?: string
  /** Répartition par service (son nom), ou par liste (son code). */
  split?: { name: string; value: number }[]
  /** Caisse fermée : la liste ne s'ouvrira qu'après. */
  closed?: boolean
  /** Répartition par couleur de tri (urgences) ; `level` vide : pas encore trié. */
  levels?: { level: number | null; name: string | null; value: number }[]
}

export interface DashboardFigure {
  key: string
  /** Vide : aucun cas, ou caisse fermée. */
  value: number | null
  /** Même moment de la période d'avant. */
  previous?: number
  /** Nombre de cas d'une moyenne ou d'un pourcentage, ou montant qui accompagne un nombre. */
  base?: number
}

export interface DashboardChart {
  key: string
  points: { label: string | number | null; level?: number | null; values: number[] }[]
}

export interface Dashboard {
  /** Profil affiché ; vide si aucun profil de la personne n'a encore de tableau de bord. */
  role: string | null
  roles: { code: string; name: string }[]
  tasks: DashboardTask[]
  figures: DashboardFigure[]
  chart: DashboardChart | null
  own: { shift: { starts_at: string; ends_at: string } | null; leave_days: number | null } | null
  computed_at: string
}
