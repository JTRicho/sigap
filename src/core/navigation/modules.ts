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
  | 'store'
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
  /** Codes de rôle pour qui la tuile n'est pas utile : masquée si TOUS les rôles de la personne y sont. */
  hiddenFor?: string[]
  /** Phrase d'accueil de l'écran (en attendant le vrai contenu). */
  description: string
}

/** Les médecins complètent ou corrigent les constantes dans la consultation, sans tuile à part. */
const DOCTORS = ['MEDECIN_GENERALISTE', 'URGENTISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'GYNECOLOGUE', 'MEDECIN_CHEF']

/** Qui ouvre l'agenda : il n'a pas de tuile de module, la tuile du jour y mène (l'administrateur y règle les rappels). */
export const AGENDA_PERMISSIONS = ['appointment.view', 'admin.manage_settings']

/** Qui gère le personnel : les autres n'ont que la tuile « Mon dossier ». */
export const HR_PERMISSIONS = ['hr.view', 'hr.view_salary', 'hr.pay_salaries']

/**
 * Catalogue des modules, dans l'ordre du menu.
 * Rappel : masquer un menu n'est pas une sécurité. La vraie barrière reste la RLS
 * et les fonctions de la base ; ceci sert seulement à ne pas montrer l'inutile.
 */
export const APP_MODULES: AppModule[] = [
  {
    key: 'patients',
    label: 'Patients',
    shortLabel: 'Patients',
    path: '/patients',
    color: 'patients',
    icon: 'users',
    anyOf: ['patient.view'],
    description: 'Recherche, création et dossier administratif des patients.',
  },
  {
    key: 'queue',
    label: "File d'attente",
    shortLabel: 'Attente',
    path: '/file-attente',
    color: 'queue',
    icon: 'queue',
    anyOf: ['queue.view'],
    description: "Patients en attente à chaque poste : accueil, constantes, caisse, médecin.",
  },
  {
    key: 'vitals',
    label: 'Constantes',
    shortLabel: 'Constantes',
    path: '/constantes',
    color: 'vitals',
    icon: 'pulse',
    anyOf: ['vitals.view'],
    hiddenFor: DOCTORS,
    description: 'Prise des constantes : poids, taille, tension, température, pouls.',
  },
  {
    key: 'consultation',
    label: 'Consultations',
    shortLabel: 'Consultation',
    path: '/consultations',
    color: 'consultation',
    icon: 'stethoscope',
    anyOf: ['consultation.view'],
    description: "Fiche d'observation, diagnostic et prescriptions.",
  },
  {
    key: 'careSheet',
    label: 'Feuille de soins',
    shortLabel: 'Soins',
    path: '/feuille-de-soins',
    color: 'consultation',
    icon: 'clipboard-check',
    anyOf: ['consultation.care'],
    description: 'Soins prescrits en consultation : injections, pansements, lavages, à faire et à noter.',
  },
  {
    key: 'documents',
    label: 'Certificats et attestations',
    shortLabel: 'Certificats',
    path: '/documents',
    color: 'patients',
    icon: 'folder',
    // Le registre ; chaque document se délivre depuis le dossier du patient.
    anyOf: ['document.view_register'],
    description: 'Registre des certificats et attestations délivrés aux patients.',
  },
  {
    key: 'cash',
    label: 'Caisse',
    shortLabel: 'Caisse',
    path: '/caisse',
    color: 'cash',
    icon: 'cash',
    anyOf: ['payment.create', 'cash.open_session'],
    description: 'Encaissements, factures et clôture de caisse.',
  },
  {
    key: 'finance',
    label: 'Finances',
    shortLabel: 'Finances',
    path: '/finances',
    color: 'finance',
    icon: 'shield-check',
    anyOf: ['cash.validate_session', 'cash.force_close', 'billing.manage_prices', 'billing.toggle_services', 'insurance.manage'],
    description: 'Contrôle des clôtures de caisse, annulations, catalogue des prix et assureurs.',
  },
  {
    key: 'waivers',
    label: 'Dispenses',
    shortLabel: 'Dispenses',
    path: '/dispenses',
    color: 'finance',
    icon: 'shield-check',
    anyOf: ['billing.grant_waiver'],
    description: 'Dispenses de paiement demandées par la caisse : accorder ou refuser.',
  },
  {
    key: 'emergency',
    label: 'Urgences',
    shortLabel: 'Urgences',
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
    shortLabel: 'Bloc op.',
    path: '/bloc',
    color: 'surgery',
    icon: 'scalpel',
    anyOf: ['surgery.view'],
    // Le généraliste demande une intervention et lit son suivi depuis le dossier du patient.
    hiddenFor: ['MEDECIN_GENERALISTE'],
    description: 'Demandes, planning des salles, check-list et comptes rendus opératoires.',
  },
  {
    key: 'hospitalization',
    label: 'Hospitalisation',
    shortLabel: 'Hospit.',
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
    shortLabel: 'Maternité',
    path: '/maternite',
    color: 'maternity',
    icon: 'baby',
    anyOf: ['maternity.view'],
    hiddenFor: ['MEDECIN_GENERALISTE'],
    description: 'Suivi des grossesses, consultations prénatales et accouchements.',
  },
  {
    key: 'exams',
    label: 'Examens',
    shortLabel: 'Examens',
    path: '/examens',
    color: 'lab',
    icon: 'flask',
    anyOf: ['lab.request', 'imaging.request'],
    description: 'Résultats de biologie et comptes rendus de radiologie des examens que vous avez demandés.',
  },
  {
    key: 'lab',
    label: 'Laboratoire',
    shortLabel: 'Labo',
    path: '/laboratoire',
    color: 'lab',
    icon: 'flask',
    // Ceux qui y travaillent ; les prescripteurs passent par « Examens ».
    anyOf: ['lab.collect', 'lab.enter_result', 'lab.validate', 'lab.manage_catalog'],
    description: 'Demandes d’examens, prélèvements, saisie et validation des résultats.',
  },
  {
    key: 'imaging',
    label: 'Radiologie',
    shortLabel: 'Radio',
    path: '/radiologie',
    color: 'imaging',
    icon: 'scan',
    anyOf: ['imaging.perform', 'imaging.report', 'imaging.manage_catalog'],
    description: 'Radios, échographies et scanners : demandes, réalisation et comptes rendus.',
  },
  {
    key: 'requests',
    label: 'Demandes',
    shortLabel: 'Demandes',
    path: '/demandes',
    color: 'purchasing',
    icon: 'edit',
    anyOf: ['store.request', 'pharmacy.request', 'purchasing.request'],
    description: 'Fournitures, consommables, matériels et équipements dont votre service a besoin.',
  },
  {
    key: 'pharmacy',
    label: 'Pharmacie',
    shortLabel: 'Pharmacie',
    path: '/pharmacie',
    color: 'pharmacy',
    icon: 'pill',
    anyOf: ['pharmacy.view', 'pharmacy.dispense', 'pharmacy.reports', 'pharmacy.supplier_approve', 'pharmacy.supplier_confirm', 'admin.manage_users'],
    description: 'Pharmacie à usage intérieur : demandes des services, stock, réceptions, fournisseurs.',
  },
  {
    key: 'store',
    label: 'Magasin',
    shortLabel: 'Magasin',
    path: '/magasin',
    color: 'store',
    icon: 'box',
    anyOf: ['store.view'],
    description: 'Stock de la clinique : entrées, demandes des services et de la pharmacie, alertes.',
  },
  {
    key: 'storeSettings',
    label: 'Paramètres du magasin',
    shortLabel: 'Paramètres',
    path: '/magasin/parametres',
    color: 'store',
    icon: 'settings',
    anyOf: ['store.manage_settings'],
    description: 'Emplacements, destinations, unités, catégories, règles de stock, lots et alertes.',
  },
  {
    key: 'purchasing',
    label: 'Achats',
    shortLabel: 'Achats',
    path: '/achats',
    color: 'purchasing',
    icon: 'cart',
    anyOf: ['purchasing.view', 'purchasing.advise_medical'],
    description: 'Demandes d’achat, avis, accords et fournisseurs.',
  },
  {
    key: 'accounting',
    label: 'Comptabilité',
    shortLabel: 'Compta',
    path: '/comptabilite',
    color: 'accounting',
    icon: 'book',
    anyOf: ['accounting.view'],
    description: 'Écritures, journaux, grand livre, balance, tiers et clôture des mois.',
  },
  {
    key: 'treasury',
    label: 'Trésorerie',
    shortLabel: 'Trésorerie',
    path: '/tresorerie',
    color: 'treasury',
    icon: 'bank',
    anyOf: ['treasury.view'],
    description: 'Paiements aux fournisseurs, règlements des assureurs, banque et caisse.',
  },
  {
    key: 'assets',
    label: 'Immobilisations',
    shortLabel: 'Immob.',
    path: '/immobilisations',
    color: 'assets',
    icon: 'building',
    anyOf: ['asset.view'],
    description: 'Registre des équipements, des bâtiments et du mobilier : fiches, amortissements et valeur restante.',
  },
  {
    key: 'hr',
    label: 'Personnel',
    shortLabel: 'Personnel',
    path: '/personnel',
    color: 'hr',
    icon: 'id-card',
    anyOf: HR_PERMISSIONS,
    description: 'Annuaire, dossiers du personnel, contrats et salaires.',
  },
  {
    key: 'report',
    label: 'Rapports',
    shortLabel: 'Rapports',
    path: '/rapports',
    color: 'report',
    icon: 'chart',
    anyOf: ['report.view'],
    description: "Statistiques d'activité et tableaux de bord.",
  },
  {
    key: 'admin',
    label: 'Administration',
    shortLabel: 'Admin',
    path: '/administration',
    color: 'admin',
    icon: 'settings',
    anyOf: ['admin.manage_settings', 'admin.manage_users', 'audit.view'],
    description: 'Utilisateurs, rôles, établissement et journal des actions.',
  },
]

/** Modules que l'utilisateur peut voir, dans l'ordre du menu. */
export function visibleModules(permissions: Iterable<string>, roleCodes: string[] = []): AppModule[] {
  const granted = new Set(permissions)
  return APP_MODULES.filter((m) => m.anyOf.some((code) => granted.has(code))
    && !(m.hiddenFor && roleCodes.length > 0 && roleCodes.every((code) => m.hiddenFor?.includes(code))))
}

/** Variable CSS de la couleur d'un module, à utiliser dans un style inline. */
export function moduleColorVar(color: ModuleColor): string {
  return `var(--color-mod-${color})`
}
