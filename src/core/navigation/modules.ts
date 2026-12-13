import type { IconName } from '@/core/ui/Icon'

/** Couleur d'un module : chaque clé correspond à un jeton --color-mod-<clé> de index.css. */
export type ModuleColor =
  | 'patients'
  | 'queue'
  | 'vitals'
  | 'consultation'
  | 'cash'
  | 'finance'
  | 'surgery'
  | 'maternity'
  | 'report'
  | 'admin'

export interface AppModule {
  /** Identifiant stable (sert aussi de clé React). */
  key: string
  /** Libellé affiché (français). */
  label: string
  /** Libellé court sous la tuile du menu. */
  shortLabel: string
  /** Adresse de l'écran. */
  path: string
  color: ModuleColor
  icon: IconName
  /** Le module est visible si l'utilisateur a AU MOINS UNE de ces permissions. */
  anyOf: string[]
  /** Phrase d'accueil de l'écran (en attendant le vrai contenu). */
  description: string
}

/**
 * Catalogue des modules, dans l'ordre du menu.
 * Rappel : masquer un menu n'est pas une sécurité. La vraie barrière reste la RLS
 * et les fonctions de la base ; ceci sert seulement à ne pas montrer l'inutile.
 */
export const APP_MODULES: AppModule[] = [
  {
    key: 'patients',
    label: 'Patients',
    shortLabel: 'patients',
    path: '/patients',
    color: 'patients',
    icon: 'users',
    anyOf: ['patient.view'],
    description: 'Recherche, création et dossier administratif des patients.',
  },
  {
    key: 'queue',
    label: "File d'attente",
    shortLabel: 'file',
    path: '/file-attente',
    color: 'queue',
    icon: 'queue',
    anyOf: ['queue.view'],
    description: "Patients en attente à chaque poste : accueil, constantes, caisse, médecin.",
  },
  {
    key: 'vitals',
    label: 'Constantes',
    shortLabel: 'constantes',
    path: '/constantes',
    color: 'vitals',
    icon: 'pulse',
    anyOf: ['vitals.view'],
    description: 'Prise des constantes : poids, taille, tension, température, pouls.',
  },
  {
    key: 'consultation',
    label: 'Consultations',
    shortLabel: 'consult.',
    path: '/consultations',
    color: 'consultation',
    icon: 'stethoscope',
    anyOf: ['consultation.view'],
    description: "Fiche d'observation, diagnostic et prescriptions.",
  },
  {
    key: 'cash',
    label: 'Caisse',
    shortLabel: 'caisse',
    path: '/caisse',
    color: 'cash',
    icon: 'cash',
    anyOf: ['payment.create', 'cash.open_session'],
    description: 'Encaissements, reçus et clôture de caisse.',
  },
  {
    key: 'finance',
    label: 'Finances',
    shortLabel: 'finances',
    path: '/finances',
    color: 'finance',
    icon: 'shield-check',
    anyOf: ['billing.validate', 'billing.cancel', 'payment.cancel', 'cash.validate_session'],
    description: 'Validation des factures, annulations et contrôle des clôtures de caisse.',
  },
  {
    key: 'surgery',
    label: 'Bloc opératoire',
    shortLabel: 'bloc',
    path: '/bloc',
    color: 'surgery',
    icon: 'scalpel',
    anyOf: ['surgery.view'],
    description: 'Demandes, planning des salles, check-list et comptes rendus opératoires.',
  },
  {
    key: 'maternity',
    label: 'Maternité',
    shortLabel: 'maternité',
    path: '/maternite',
    color: 'maternity',
    icon: 'baby',
    anyOf: ['maternity.view'],
    description: 'Suivi des grossesses, consultations prénatales et accouchements.',
  },
  {
    key: 'report',
    label: 'Rapports',
    shortLabel: 'rapports',
    path: '/rapports',
    color: 'report',
    icon: 'chart',
    anyOf: ['report.view'],
    description: "Statistiques d'activité et tableaux de bord.",
  },
  {
    key: 'admin',
    label: 'Administration',
    shortLabel: 'admin',
    path: '/administration',
    color: 'admin',
    icon: 'settings',
    anyOf: ['admin.manage_settings', 'admin.manage_users', 'audit.view'],
    description: 'Utilisateurs, rôles, établissement et journal des actions.',
  },
]

/** Modules que l'utilisateur peut voir, dans l'ordre du menu. */
export function visibleModules(permissions: Iterable<string>): AppModule[] {
  const granted = new Set(permissions)
  return APP_MODULES.filter((m) => m.anyOf.some((code) => granted.has(code)))
}

/** Module correspondant à une adresse (ou undefined). */
export function moduleForPath(pathname: string): AppModule | undefined {
  return APP_MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`))
}

/** Variable CSS de la couleur d'un module, à utiliser dans un style inline. */
export function moduleColorVar(color: ModuleColor): string {
  return `var(--color-mod-${color})`
}
