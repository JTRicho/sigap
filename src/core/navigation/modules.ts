import type { IconName } from '@/core/ui/Icon'

/** Couleur d'un module : chaque clé correspond à un jeton --color-mod-<clé> de index.css. */
export type ModuleColor =
  | 'patients'
  | 'appointment'
  | 'queue'
  | 'vitals'
  | 'consultation'
  | 'cash'
  | 'finance'
  | 'surgery'
  | 'maternity'
  | 'lab'
  | 'imaging'
  | 'pharmacy'
  | 'purchasing'
  | 'accounting'
  | 'treasury'
  | 'assets'
  | 'hr'
  | 'hospitalization'
  | 'emergency'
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
    key: 'appointment',
    label: 'Rendez-vous',
    shortLabel: 'agenda',
    path: '/rendez-vous',
    color: 'appointment',
    icon: 'calendar',
    anyOf: ['appointment.view', 'admin.manage_settings'],
    description: 'Agenda des praticiens : donner, confirmer, déplacer un rendez-vous et noter les arrivées.',
  },
  {
    key: 'queue',
    label: "File d'attente",
    shortLabel: 'attente',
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
    shortLabel: 'consultation',
    path: '/consultations',
    color: 'consultation',
    icon: 'stethoscope',
    anyOf: ['consultation.view'],
    description: "Fiche d'observation, diagnostic et prescriptions.",
  },
  {
    key: 'careSheet',
    label: 'Feuille de soins',
    shortLabel: 'soins',
    path: '/feuille-de-soins',
    color: 'consultation',
    icon: 'clipboard-check',
    anyOf: ['consultation.care'],
    description: 'Soins prescrits en consultation : injections, pansements, lavages, à faire et à noter.',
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
    anyOf: ['cash.validate_session', 'cash.force_close', 'billing.manage_prices', 'insurance.manage'],
    description: 'Contrôle des clôtures de caisse, annulations, catalogue des prix et assureurs.',
  },
  {
    key: 'waivers',
    label: 'Dispenses',
    shortLabel: 'dispenses',
    path: '/dispenses',
    color: 'finance',
    icon: 'shield-check',
    anyOf: ['billing.grant_waiver'],
    description: 'Dispenses de paiement demandées par la caisse : accorder ou refuser.',
  },
  {
    key: 'emergency',
    label: 'Urgences',
    shortLabel: 'urgences',
    path: '/urgences',
    color: 'emergency',
    icon: 'alert',
    // L'administrateur y règle le tri.
    anyOf: ['emergency.view', 'admin.manage_settings'],
    description: 'Arrivées, tri par gravité et prise en charge des patients ; réglages du tri pour l’administrateur.',
  },
  {
    key: 'surgery',
    label: 'Bloc opératoire',
    shortLabel: 'bloc op.',
    path: '/bloc',
    color: 'surgery',
    icon: 'scalpel',
    anyOf: ['surgery.view'],
    description: 'Demandes, planning des salles, check-list et comptes rendus opératoires.',
  },
  {
    key: 'hospitalization',
    label: 'Hospitalisation',
    shortLabel: 'hospit.',
    path: '/hospitalisation',
    color: 'hospitalization',
    icon: 'bed',
    // L'administrateur y gère les chambres et les lits.
    anyOf: ['hospitalization.view', 'admin.manage_settings'],
    description: 'Tableau des lits, demandes, séjours, soins ; chambres et lits pour l’administrateur.',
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
    key: 'lab',
    label: 'Laboratoire',
    shortLabel: 'labo',
    path: '/laboratoire',
    color: 'lab',
    icon: 'flask',
    anyOf: ['lab.view'],
    description: 'Demandes d’examens, prélèvements, saisie et validation des résultats.',
  },
  {
    key: 'imaging',
    label: 'Radiologie',
    shortLabel: 'radio',
    path: '/radiologie',
    color: 'imaging',
    icon: 'scan',
    anyOf: ['imaging.view'],
    description: 'Radios, échographies et scanners : demandes, réalisation et comptes rendus.',
  },
  {
    key: 'pharmacy',
    label: 'Pharmacie',
    shortLabel: 'pharmacie',
    path: '/pharmacie',
    color: 'pharmacy',
    icon: 'pill',
    anyOf: ['pharmacy.view', 'pharmacy.request', 'pharmacy.dispense', 'pharmacy.reports', 'admin.manage_users'],
    description: 'Pharmacie à usage intérieur : demandes des services, stock, réceptions, fournisseurs.',
  },
  {
    key: 'purchasing',
    label: 'Achats',
    shortLabel: 'achats',
    path: '/achats',
    color: 'purchasing',
    icon: 'cart',
    anyOf: ['purchasing.view', 'purchasing.request', 'purchasing.receive'],
    description: 'Demandes d’achat, validations et fournisseurs.',
  },
  {
    key: 'accounting',
    label: 'Comptabilité',
    shortLabel: 'compta',
    path: '/comptabilite',
    color: 'accounting',
    icon: 'book',
    anyOf: ['accounting.view'],
    description: 'Écritures, journaux, grand livre, balance, tiers et clôture des mois.',
  },
  {
    key: 'treasury',
    label: 'Trésorerie',
    shortLabel: 'trésorerie',
    path: '/tresorerie',
    color: 'treasury',
    icon: 'bank',
    anyOf: ['treasury.view'],
    description: 'Paiements aux fournisseurs, règlements des assureurs, banque et caisse.',
  },
  {
    key: 'assets',
    label: 'Immobilisations',
    shortLabel: 'immob.',
    path: '/immobilisations',
    color: 'assets',
    icon: 'building',
    anyOf: ['asset.view'],
    description: 'Registre des équipements, des bâtiments et du mobilier : fiches, amortissements et valeur restante.',
  },
  {
    key: 'hr',
    label: 'Personnel',
    shortLabel: 'personnel',
    path: '/personnel',
    color: 'hr',
    icon: 'id-card',
    // Chacun y trouve l'annuaire et son propre dossier.
    anyOf: ['hr.self'],
    description: 'Annuaire, dossiers du personnel, contrats et salaires.',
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

/** Variable CSS de la couleur d'un module, à utiliser dans un style inline. */
export function moduleColorVar(color: ModuleColor): string {
  return `var(--color-mod-${color})`
}
