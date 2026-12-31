import { DEMO_TIMEZONE } from '@/core/config/app'
import { formatDate, todayIso } from '@/core/format/dates'
import type { DashboardChart, DashboardFigure, DashboardTask } from '../types'

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
export const formatNumber = (n: number) => number.format(n)

/** « 45 min », « 1 h 05 », « 2 j 3 h ». */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  if (total < 60) return `${total} min`
  if (total < 24 * 60) return `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')}`
  return `${Math.floor(total / 1440)} j ${Math.floor((total % 1440) / 60)} h`
}

const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n > 1 ? many : one}`

// -----------------------------------------------------------------------------
// À faire maintenant
// -----------------------------------------------------------------------------
interface Part {
  one: string
  many: string
  to?: string
}
interface TaskText {
  label: string
  /** Le même, pour un seul. */
  one: string
  /** Écran où l'on fait ce travail ; il reçoit le plus ancien quand la base le donne. Sans écran, le compteur ne s'ouvre pas. */
  to?: (target?: string) => string
  /** Listes comptées ensemble, par code : le compteur ouvre la première qui n'est pas vide. */
  parts?: Record<string, Part>
  /** Phrase quand `alert` n'est pas nul. */
  alert?: (n: number) => string
}
const urgent = (n: number) => `dont ${plural(n, 'urgent')}`
const urgentF = (n: number) => `dont ${plural(n, 'urgente')}`
const old = (n: number) => `${formatNumber(n)} depuis plus de 24 h`
const surgery = (id?: string) => (id ? `/bloc/${id}` : '/bloc')
const firstOf = (parts: Record<string, Part>) => ({ parts, to: (code?: string) => (code && parts[code]?.to) || (Object.values(parts)[0].to ?? '/') })
const PURCHASES = {
  REQUESTS: { one: 'demande', many: 'demandes', to: '/achats/demandes' },
  ORDERS: { one: 'dépassement de commande', many: 'dépassements de commande', to: '/achats/commandes' },
  SIGNATURES: { one: 'bon de commande à signer', many: 'bons de commande à signer', to: '/achats/commandes' },
  INVOICES: { one: 'facture', many: 'factures', to: '/achats/factures' },
}
const PAYEES = {
  SUPPLIERS: { one: 'fournisseur', many: 'fournisseurs', to: '/tresorerie/paiements' },
  STAFF: { one: 'personnel', many: 'personnel', to: '/personnel/paiements' },
}
const STAFF_FILES = {
  CONTRACTS: { one: 'contrat', many: 'contrats', to: '/personnel/contrats' },
  PAYROLL: { one: 'paie', many: 'paies', to: '/personnel/paie' },
  ADVANCES: { one: 'avance', many: 'avances', to: '/personnel/avances' },
  LEAVES: { one: 'congé', many: 'congés', to: '/personnel/conges' },
}
const ENTRIES = {
  ENTRIES: { one: 'écriture', many: 'écritures', to: '/comptabilite/ecritures' },
  SETTLEMENTS: { one: 'règlement d’assureur', many: 'règlements d’assureurs', to: '/tresorerie/assureurs' },
  TRANSFERS: { one: 'mouvement de fonds', many: 'mouvements de fonds', to: '/tresorerie/mouvements' },
}
const REPORTS = {
  CONSULTATIONS: { one: 'consultation', many: 'consultations' },
  OPERATIVE: { one: 'compte rendu opératoire', many: 'comptes rendus opératoires' },
  ANESTHESIA: { one: 'feuille d’anesthésie', many: 'feuilles d’anesthésie' },
  IMAGING: { one: 'examen d’imagerie', many: 'examens d’imagerie' },
}
const late = (n: number) => `${formatNumber(n)} en retard`

export const TASKS: Record<string, TaskText> = {
  appointments_expected: { label: 'Rendez-vous du jour pas encore arrivés', one: 'Rendez-vous du jour pas encore arrivé', to: () => '/rendez-vous', alert: (n) => `heure passée pour ${formatNumber(n)}` },
  appointments_to_confirm: { label: 'Rendez-vous de demain à confirmer', one: 'Rendez-vous de demain à confirmer', to: () => '/rendez-vous/appels' },
  follow_ups: { label: 'Contrôles à programmer', one: 'Contrôle à programmer', to: () => '/rendez-vous/controles', alert: late },
  vitals_waiting: { label: 'Patients qui attendent les constantes', one: 'Patient qui attend les constantes', to: () => '/file-attente', alert: urgent },
  to_admit: { label: 'Patients à installer dans un lit', one: 'Patient à installer dans un lit', to: () => '/hospitalisation', alert: urgent },
  beds_to_clean: { label: 'Lits à nettoyer', one: 'Lit à nettoyer', to: () => '/hospitalisation' },
  triage_waiting: { label: 'Patients des urgences à trier', one: 'Patient des urgences à trier', to: () => '/urgences' },
  emergency_cares: { label: 'Soins des urgences à faire', one: 'Soin des urgences à faire', to: () => '/urgences' },
  overdue_cares: { label: 'Soins d’hospitalisation en retard', one: 'Soin d’hospitalisation en retard', to: (id) => `/hospitalisation/plan-de-soins${id ? `?service=${id}` : ''}`, alert: () => 'à faire ou à noter' },
  identity_pending: { label: 'Patients inconnus à identifier', one: 'Patient inconnu à identifier', to: () => '/urgences' },
  cashier_waiting: { label: 'Patients qui attendent à la caisse', one: 'Patient qui attend à la caisse', to: () => '/file-attente', alert: urgent },
  to_bill: { label: 'Actes et séjours à facturer', one: 'Acte ou séjour à facturer', to: () => '/caisse' },
  refunds_to_order: { label: 'Patients à faire rembourser', one: 'Patient à faire rembourser', to: () => '/finances/remboursements' },
  refunds_to_pay: { label: 'Remboursements de patients à faire', one: 'Remboursement de patient à faire', to: () => '/caisse' },
  cash_payouts: { label: 'Remises d’espèces à faire', one: 'Remise d’espèces à faire', to: () => '/caisse' },
  consultation_waiting: { label: 'Patients en attente de consultation', one: 'Patient en attente de consultation', to: () => '/file-attente', alert: urgent },
  my_appointments: { label: 'Mes rendez-vous restants aujourd’hui', one: 'Mon rendez-vous restant aujourd’hui', to: () => '/rendez-vous' },
  drafts: { label: 'Mes consultations à signer', one: 'Ma consultation à signer', to: (id) => (id ? `/consultations/${id}` : '/consultations'), alert: old },
  lab_results: { label: 'Résultats de laboratoire à lire', one: 'Résultat de laboratoire à lire', to: () => '/examens', alert: urgent },
  imaging_results: { label: 'Comptes rendus de radiologie à lire', one: 'Compte rendu de radiologie à lire', to: () => '/examens', alert: urgent },
  emergency_waiting: { label: 'Patients en attente aux urgences', one: 'Patient en attente aux urgences', to: () => '/urgences', alert: (n) => `délai dépassé pour ${formatNumber(n)}` },
  verbal_orders: { label: 'Ordres oraux à confirmer', one: 'Ordre oral à confirmer', to: (id) => (id ? `/urgences/${id}` : '/urgences') },
  surgeries_to_schedule: { label: 'Interventions à programmer', one: 'Intervention à programmer', to: () => '/bloc', alert: urgentF },
  my_surgeries_today: { label: 'Mes interventions du jour', one: 'Mon intervention du jour', to: () => '/bloc', alert: (n) => `${formatNumber(n)} d’un jour passé, à commencer, reprogrammer ou annuler` },
  operative_reports: { label: 'Mes comptes rendus opératoires à signer', one: 'Mon compte rendu opératoire à signer', to: surgery, alert: old },
  assessments_to_do: { label: 'Consultations d’anesthésie à faire', one: 'Consultation d’anesthésie à faire', to: surgery, alert: urgentF },
  not_fit: { label: 'Patients à revoir ou inaptes avant une intervention', one: 'Patient à revoir ou inapte avant une intervention', to: surgery, alert: (n) => `${plural(n, 'prévu', 'prévus')} d’ici demain` },
  anesthesia_records: { label: 'Mes feuilles d’anesthésie à signer', one: 'Ma feuille d’anesthésie à signer', to: surgery, alert: old },
  in_labor: { label: 'Femmes en travail', one: 'Femme en travail', to: () => '/maternite', alert: (n) => `dont ${formatNumber(n)} à risque` },
  antenatal_late: { label: 'Visites prénatales en retard', one: 'Visite prénatale en retard', to: () => '/maternite', alert: () => 'à rappeler' },
  births_expected: { label: 'Accouchements prévus sous 14 jours ou terme dépassé', one: 'Accouchement prévu sous 14 jours ou terme dépassé', to: () => '/maternite', alert: (n) => `terme dépassé pour ${formatNumber(n)}` },
  lab_to_collect: { label: 'Demandes à prélever', one: 'Demande à prélever', to: () => '/laboratoire?filtre=collect', alert: urgentF },
  lab_to_enter: { label: 'Demandes avec des résultats à saisir', one: 'Demande avec des résultats à saisir', to: () => '/laboratoire?filtre=enter', alert: urgentF },
  lab_to_validate: { label: 'Demandes avec des résultats à valider', one: 'Demande avec des résultats à valider', to: () => '/laboratoire?filtre=validate', alert: urgentF },
  reports_to_write: { label: 'Demandes avec un compte rendu à écrire', one: 'Demande avec un compte rendu à écrire', to: () => '/radiologie?filtre=write', alert: urgentF },
  reports_to_validate: { label: 'Demandes avec un brouillon à valider', one: 'Demande avec un brouillon à valider', to: () => '/radiologie?filtre=validate', alert: urgentF },
  imaging_to_perform: { label: 'Demandes d’examens à réaliser', one: 'Demande d’examens à réaliser', to: () => '/radiologie?filtre=perform', alert: urgentF },
  imaging_today: { label: 'Rendez-vous d’imagerie restants aujourd’hui', one: 'Rendez-vous d’imagerie restant aujourd’hui', to: () => '/radiologie?filtre=today', alert: (n) => `heure passée pour ${formatNumber(n)}` },
  requests_to_review: { label: 'Demandes des services à examiner', one: 'Demande d’un service à examiner', to: () => '/pharmacie/demandes', alert: urgentF },
  requests_to_serve: { label: 'Demandes à remettre', one: 'Demande à remettre', to: () => '/pharmacie/demandes', alert: urgentF },
  store_transfers_to_receive: { label: 'Envois du magasin à contrôler', one: 'Envoi du magasin à contrôler', to: () => '/pharmacie/receptions' },
  store_requests_to_serve: { label: 'Demandes à servir', one: 'Demande à servir', to: () => '/magasin/demandes', alert: urgentF },
  store_deliveries: { label: 'Livraisons attendues', one: 'Livraison attendue', to: () => '/magasin/livraisons', alert: late },
  store_at_critical: { label: 'Articles au seuil critique', one: 'Article au seuil critique', to: () => '/magasin?filtre=critical' },
  store_out: { label: 'Articles en rupture', one: 'Article en rupture', to: () => '/magasin?filtre=out', alert: (n) => `${formatNumber(n)} à commander` },
  store_below_minimum: { label: 'Articles sous le stock minimum', one: 'Article sous le stock minimum', to: () => '/magasin?filtre=minimum' },
  store_held: { label: 'Articles avec un lot bloqué, en quarantaine ou rappelé', one: 'Article avec un lot bloqué, en quarantaine ou rappelé', to: () => '/magasin/parametres/lots?etat=held' },
  store_purchases_waiting: { label: 'Demandes d’achat sans réponse', one: 'Demande d’achat sans réponse', to: () => '/demandes' },
  store_lots_to_release: { label: 'Lots du magasin à remettre en stock ou non', one: 'Lot du magasin à remettre en stock ou non', to: () => '/magasin/parametres/lots?etat=held' },
  store_in_transit: { label: 'Envois que la pharmacie doit contrôler', one: 'Envoi que la pharmacie doit contrôler', to: () => '/magasin/demandes' },
  store_expired: { label: 'Articles avec un lot périmé', one: 'Article avec un lot périmé', to: () => '/magasin?filtre=expired', alert: () => 'à sortir du stock' },
  store_without_level: { label: 'Articles sans niveau d’alerte', one: 'Article sans niveau d’alerte', to: () => '/magasin?filtre=level' },
  store_expiring: { label: 'Articles qui périment bientôt', one: 'Article qui périme bientôt', to: () => '/magasin?filtre=expiring', alert: (n) => `${formatNumber(n)} au délai le plus court` },
  out_of_stock: { label: 'Produits en rupture', one: 'Produit en rupture', to: () => '/pharmacie?filtre=out', alert: () => 'à commander' },
  batches_expired: { label: 'Lots périmés encore en stock', one: 'Lot périmé encore en stock', to: () => '/pharmacie/etats?etat=lots&lots=EXPIRED', alert: () => 'à retirer' },
  batches_expiring: { label: 'Lots qui périment bientôt', one: 'Lot qui périme bientôt', to: () => '/pharmacie/etats?etat=lots&lots=EXPIRING' },
  purchases_to_advise: { label: 'Achats médicaux qui attendent votre avis', one: 'Achat médical qui attend votre avis', to: () => '/achats/avis', alert: urgentF },
  purchases_to_decide: { label: 'Achats qui attendent votre avis, votre accord ou votre signature', one: 'Achat qui attend votre avis, votre accord ou votre signature', ...firstOf(PURCHASES), alert: urgentF },
  payments_to_sign: { label: 'Paiements à signer', one: 'Paiement à signer', ...firstOf(PAYEES) },
  waivers_to_decide: { label: 'Dispenses de paiement à décider', one: 'Dispense de paiement à décider', to: () => '/dispenses', alert: old },
  staff_to_decide: { label: 'Dossiers du personnel à valider', one: 'Dossier du personnel à valider', ...firstOf(STAFF_FILES) },
  unsigned_reports: { label: 'Comptes rendus pas signés depuis plus de 24 h', one: 'Compte rendu pas signé depuis plus de 24 h', parts: REPORTS },
  sessions_to_validate: { label: 'Caisses à valider', one: 'Caisse à valider', to: () => '/finances', alert: (n) => `dont ${formatNumber(n)} avec un écart` },
  entries_to_decide: { label: 'Écritures et mouvements d’argent à valider', one: 'Écriture ou mouvement d’argent à valider', ...firstOf(ENTRIES) },
  documents_to_post: { label: 'Documents à comptabiliser', one: 'Document à comptabiliser', to: () => '/comptabilite/a-comptabiliser', alert: (n) => `${formatNumber(n)} à compléter ou à corriger` },
  entries_refused: { label: 'Écritures refusées ces 30 derniers jours', one: 'Écriture refusée ces 30 derniers jours', to: () => '/comptabilite/ecritures?filtre=ENDED' },
  invoices_to_pay: { label: 'Factures de fournisseurs à payer', one: 'Facture de fournisseur à payer', to: () => '/tresorerie/paiements', alert: (n) => `échéance passée pour ${formatNumber(n)}` },
  payments_to_complete: {
    label: 'Paiements signés à faire partir, hors espèces', one: 'Paiement signé à faire partir, hors espèces', parts: PAYEES,
    to: (code) => (code === 'STAFF' ? '/personnel/paiements?filtre=TO_PAY' : '/tresorerie/paiements?filtre=TO_PAY'),
  },
  sessions_left_open: { label: 'Caisses ouvertes depuis plus de 24 h', one: 'Caisse ouverte depuis plus de 24 h', to: () => '/finances', alert: () => 'à clôturer' },
  requests_to_price: { label: 'Demandes dont le prix est à indiquer', one: 'Demande dont le prix est à indiquer', to: () => '/achats/demandes?vue=prix', alert: urgentF },
  requests_to_order: { label: 'Demandes approuvées à commander', one: 'Demande approuvée à commander', to: () => '/achats/demandes', alert: urgentF },
  orders_late: { label: 'Commandes en retard de livraison', one: 'Commande en retard de livraison', to: () => '/achats/commandes', alert: () => 'à relancer' },
  orders_waiting: { label: 'Commandes en attente d’accord ou de signature', one: 'Commande en attente d’accord ou de signature', to: () => '/achats/commandes' },
  leaves_to_answer: { label: 'Congés à décider', one: 'Congé à décider', to: () => '/personnel/conges' },
  contracts_ending: { label: 'Contrats qui finissent sous 60 jours', one: 'Contrat qui finit sous 60 jours', to: () => '/personnel/alertes', alert: (n) => `terme dépassé pour ${formatNumber(n)}` },
  trials_ending: { label: 'Périodes d’essai qui finissent sous 15 jours', one: 'Période d’essai qui finit sous 15 jours', to: () => '/personnel/alertes' },
  qualifications_ending: { label: 'Diplômes et agréments à renouveler', one: 'Diplôme ou agrément à renouveler', to: () => '/personnel/alertes', alert: (n) => `date passée pour ${formatNumber(n)}` },
  licenses_missing: { label: 'Soignants sans inscription à l’ordre au dossier', one: 'Soignant sans inscription à l’ordre au dossier', to: () => '/personnel/alertes', alert: () => 'à vérifier' },
  contracts_missing: { label: 'Personnes sans contrat accepté', one: 'Personne sans contrat accepté', to: () => '/personnel/alertes', alert: () => 'pas de paie sans contrat' },
  clockings_missing: { label: 'Services sans pointage complet, semaine passée et en cours', one: 'Service sans pointage complet, semaine passée et en cours', to: () => '/personnel/presences' },
  overtime_to_decide: { label: 'Heures supplémentaires de la semaine passée à décider', one: 'Personne avec des heures supplémentaires à décider', to: () => '/personnel/heures-sup' },
  accounts_without_role: { label: 'Comptes sans profil', one: 'Compte sans profil' },
  accounts_after_departure: { label: 'Comptes encore ouverts après un départ', one: 'Compte encore ouvert après un départ', alert: () => 'à fermer' },
  accounts_never_used: { label: 'Comptes jamais utilisés', one: 'Compte jamais utilisé', alert: (n) => `${formatNumber(n)} depuis plus de 30 jours` },
  reminders_down: { label: 'Panne d’envoi des rappels de rendez-vous', one: 'Panne d’envoi des rappels de rendez-vous', alert: () => 'aucun message ne part' },
}

/** Ligne sous le compteur : le retard ou l'urgence, sinon la répartition par couleur, sinon rien. */
export function taskNote(task: DashboardTask): string {
  return task.value > 0 && task.alert > 0 ? (TASKS[task.key]?.alert?.(task.alert) ?? '') : ''
}

/** « 3 Maternité · 1 Médecine », seulement s'il y a plusieurs services ou listes ; sinon le nom seul. */
export function splitText({ key, split = [] }: Pick<DashboardTask, 'key' | 'split'>): string {
  const name = (s: { name: string; value: number }) => {
    const part = TASKS[key]?.parts?.[s.name]
    return part ? (s.value > 1 ? part.many : part.one) : s.name
  }
  return split.length === 1 ? name(split[0]) : split.map((s) => `${formatNumber(s.value)}\u00a0${name(s)}`).join(' · ')
}

const LEVEL_COLORS: Record<number, string> = { 1: 'rouge', 2: 'orange', 3: 'jaune', 4: 'vert', 5: 'bleu' }
/** « 1 rouge · 2 jaune · 1 à trier » */
export function levelsText(levels: DashboardTask['levels']): string {
  return (levels ?? []).map((l) => `${formatNumber(l.value)}\u00a0${l.level === null ? 'à\u00a0trier' : (LEVEL_COLORS[l.level] ?? l.name)}`).join(' · ')
}

// -----------------------------------------------------------------------------
// Chiffres
// -----------------------------------------------------------------------------
type Unit = 'count' | 'minutes' | 'hours' | 'days' | 'percent' | 'fcfa'
interface FigureText {
  label: string
  unit?: Unit
  /** Période de comparaison de `previous`. */
  period?: 'day' | 'month'
  /** Texte quand la valeur est vide. */
  empty?: string
  /** Sur combien de cas porte le chiffre. */
  base?: (n: number) => string
}
const NOT_STARTED = 'Aucune écriture validée pour le moment'
const notPosted = (n: number) => `sans ${plural(n, 'document')} pas encore ${n > 1 ? 'comptabilisés' : 'comptabilisé'}`
const fcfa = (n: number) => `${formatNumber(Math.round(n))} FCFA`
const patients = (n: number) => plural(n, 'patient')

export const FIGURES: Record<string, FigureText> = {
  encounters_today: { label: 'Venues aujourd’hui', period: 'day' },
  new_patients_today: { label: 'Nouveaux patients aujourd’hui', period: 'day' },
  longest_wait: { label: 'Attente la plus longue', unit: 'minutes', empty: 'Personne n’attend', base: (n) => `${patients(n)} en attente` },
  no_show_rate: { label: 'Absents aux rendez-vous ce mois', unit: 'percent', empty: 'Aucun rendez-vous passé', base: (n) => `sur ${plural(n, 'rendez-vous', 'rendez-vous')}` },
  my_vitals_today: { label: 'Constantes que j’ai prises aujourd’hui', period: 'day' },
  vitals_wait: { label: 'Attente médiane aux constantes', unit: 'minutes', empty: 'Aucun patient appelé', base: (n) => `${plural(n, 'patient appelé', 'patients appelés')} aujourd’hui` },
  free_beds: { label: 'Lits libres' },
  inpatients: { label: 'Patients hospitalisés' },
  my_cares_today: { label: 'Soins que j’ai faits aujourd’hui' },
  not_done_rate: { label: 'Soins non faits, 7 jours', unit: 'percent', empty: 'Aucun soin noté', base: (n) => `sur ${plural(n, 'soin noté', 'soins notés')}` },
  session_collected: { label: 'Encaissé dans ma session', unit: 'fcfa', empty: 'Caisse fermée', base: (n) => plural(n, 'paiement') },
  session_expected_cash: { label: 'Espèces attendues dans le tiroir', unit: 'fcfa', empty: 'Caisse fermée' },
  waivers_pending: { label: 'Dispenses en attente de réponse' },
  my_consultations_today: { label: 'Mes consultations aujourd’hui', period: 'day' },
  my_consultations_month: { label: 'Mes consultations ce mois', period: 'month' },
  my_inpatients: { label: 'Mes patients hospitalisés' },
  consultation_wait: { label: 'Attente médiane avant la consultation', unit: 'minutes', empty: 'Aucun patient appelé', base: (n) => `${plural(n, 'patient appelé', 'patients appelés')} aujourd’hui` },
  emergencies_today: { label: 'Passages aux urgences aujourd’hui', period: 'day' },
  emergency_delay: { label: 'Délai médian avant prise en charge', unit: 'minutes', empty: 'Aucune prise en charge', base: (n) => `${plural(n, 'prise', 'prises')} en charge aujourd’hui` },
  observation: { label: 'Patients en observation' },
  left_unseen_month: { label: 'Partis sans soins ce mois', period: 'month' },
  my_surgeries_month: { label: 'Mes interventions ce mois', period: 'month' },
  urgent_surgery_rate: { label: 'Part des urgences ce mois', unit: 'percent', empty: 'Aucune intervention', base: (n) => `sur ${plural(n, 'intervention')}` },
  cancelled_surgery_rate: { label: 'Mes interventions annulées ce mois', unit: 'percent', empty: 'Aucune intervention programmée', base: (n) => `sur ${plural(n, 'programmée')}` },
  room_duration: { label: 'Durée médiane en salle ce mois', unit: 'minutes', empty: 'Aucune intervention terminée', base: (n) => `sur ${plural(n, 'intervention')}` },
  my_anesthesias_month: { label: 'Mes anesthésies ce mois', period: 'month' },
  surgeries_next_week: { label: 'Interventions des 7 prochains jours' },
  deliveries_month: { label: 'Accouchements ce mois', period: 'month' },
  live_births_month: { label: 'Naissances vivantes ce mois' },
  pregnancies_followed: { label: 'Grossesses suivies', base: (n) => `dont ${formatNumber(n)} à risque` },
  cesarean_rate: { label: 'Césariennes ce mois', unit: 'percent', empty: 'Aucun accouchement', base: (n) => `sur ${plural(n, 'accouchement')}` },
  high_risk_pregnancies: { label: 'Grossesses à risque', base: (n) => `sur ${plural(n, 'grossesse suivie', 'grossesses suivies')}` },
  antenatal_visits_month: { label: 'Visites prénatales ce mois', period: 'month' },
  lab_validated_today: { label: 'Examens validés aujourd’hui, hors corrigés', period: 'day' },
  lab_delay: { label: 'Délai médian entre prélèvement et résultat, 7 jours', unit: 'minutes', empty: 'Aucun examen validé', base: (n) => `sur ${plural(n, 'examen')}` },
  samples_rejected_rate: { label: 'Prélèvements refusés ce mois', unit: 'percent', empty: 'Aucun prélèvement', base: (n) => `sur ${plural(n, 'prélèvement')}` },
  lab_critical_today: { label: 'Résultats critiques aujourd’hui' },
  my_reports_month: { label: 'Mes comptes rendus ce mois', period: 'month' },
  report_delay: { label: 'Délai médian entre examen et compte rendu, ce mois', unit: 'minutes', empty: 'Aucun compte rendu', base: (n) => `sur ${plural(n, 'compte rendu', 'comptes rendus')}` },
  reports_waiting_long: { label: 'Comptes rendus en attente depuis plus de 24 h', base: (n) => `sur ${formatNumber(n)} en attente` },
  my_exams_today: { label: 'Examens que j’ai réalisés aujourd’hui', period: 'day' },
  my_exams_month: { label: 'Examens que j’ai réalisés ce mois', period: 'month' },
  exams_to_redo: { label: 'Examens à refaire' },
  exams_not_done_rate: { label: 'Examens non faits ce mois, tout le service', unit: 'percent', empty: 'Aucun examen', base: (n) => `sur ${plural(n, 'examen')}` },
  below_minimum: { label: 'Produits sous leur stock minimum', base: (n) => `sur ${plural(n, 'produit actif', 'produits actifs')}` },
  stock_value: { label: 'Valeur du stock utilisable', unit: 'fcfa' },
  stock_loss_month: { label: 'Pertes, casses et périmés ce mois', unit: 'fcfa' },
  store_out_of_stock: { label: 'Articles en rupture', base: (n) => `sur ${plural(n, 'article actif', 'articles actifs')}` },
  store_value: { label: 'Valeur du stock du magasin', unit: 'fcfa' },
  store_loss_month: { label: 'Pertes, détériorations, périmés et destructions du magasin ce mois', unit: 'fcfa' },
  billed_month: { label: 'Facturé ce mois', unit: 'fcfa', period: 'month' },
  collected_month: { label: 'Encaissé ce mois, patients et assureurs', unit: 'fcfa', period: 'month' },
  waived_amount_month: { label: 'Dispenses accordées ce mois', unit: 'fcfa', period: 'month', base: (n) => `pour ${plural(n, 'facture')}` },
  encounters_month: { label: 'Venues ce mois', period: 'month' },
  bed_occupancy: { label: 'Lits occupés en ce moment', unit: 'percent', empty: 'Aucun lit ouvert', base: (n) => `sur ${plural(n, 'lit ouvert', 'lits ouverts')}` },
  treasury_bank: { label: 'Banques et mobile money, solde comptable', unit: 'fcfa', empty: NOT_STARTED, base: notPosted },
  treasury_cash: { label: 'Caisses, solde comptable', unit: 'fcfa', empty: NOT_STARTED, base: notPosted },
  consultations_month: { label: 'Consultations ce mois', period: 'month' },
  stay_length: { label: 'Durée moyenne des séjours terminés ce mois', unit: 'days', empty: 'Aucune sortie', base: (n) => `sur ${plural(n, 'séjour')}` },
  deaths_month: { label: 'Décès dans la clinique ce mois' },
  patients_due: { label: 'Reste à payer par les patients', unit: 'fcfa', base: (n) => `sur ${plural(n, 'facture')}` },
  insurers_due: { label: 'Dû par les assureurs', unit: 'fcfa', base: (n) => `sur ${plural(n, 'facture')}` },
  suppliers_due: { label: 'Dû aux fournisseurs', unit: 'fcfa', base: (n) => `dont ${fcfa(n)} en retard` },
  cash_shortage_month: { label: 'Manquants de caisse ce mois', unit: 'fcfa', base: (n) => `dans ${plural(n, 'clôture')}` },
  cash_surplus_month: { label: 'Excédents de caisse ce mois', unit: 'fcfa', base: (n) => `dans ${plural(n, 'clôture')}` },
  suppliers_overdue: { label: 'Factures de fournisseurs en retard', unit: 'fcfa', base: (n) => `sur ${plural(n, 'facture')}` },
  months_to_close: { label: 'Mois terminés pas encore clos' },
  ordered_month: { label: 'Commandé ce mois', unit: 'fcfa', period: 'month' },
  orders_open: { label: 'Commandes en cours', base: (n) => `pour ${fcfa(n)}` },
  delivery_delay: { label: 'Délai médian de livraison, 90 jours', unit: 'days', empty: 'Aucune commande livrée', base: (n) => `sur ${plural(n, 'commande livrée', 'commandes livrées')}` },
  on_time_rate: { label: 'Livrées à la date prévue, 90 jours', unit: 'percent', empty: 'Aucune commande livrée', base: (n) => `sur ${plural(n, 'commande datée', 'commandes datées')}` },
  headcount: { label: 'Effectif', period: 'month' },
  absent_today: { label: 'Absences acceptées aujourd’hui', base: (n) => `sur ${plural(n, 'personne')}` },
  overtime_month: { label: 'Heures supplémentaires acceptées, semaines finies ce mois', unit: 'hours', base: (n) => `pour ${plural(n, 'personne')}` },
  payslips_to_fix: { label: 'Bulletins à corriger, paie en cours', empty: 'Aucune paie en cours', base: (n) => `sur ${plural(n, 'bulletin')}` },
  active_accounts: { label: 'Comptes actifs' },
  connected_today: { label: 'Personnes connectées aujourd’hui' },
  actions_today: { label: 'Actions enregistrées aujourd’hui', period: 'day' },
  rights_changes_month: { label: 'Profils donnés ou retirés ce mois' },
  invoices_cancelled_month: { label: 'Factures annulées ce mois', base: (n) => `pour ${fcfa(n)}` },
  waivers_granted_month: { label: 'Dispenses accordées ce mois', base: (n) => `pour ${fcfa(n)}` },
  sessions_closed_by_other: { label: 'Caisses clôturées par un tiers ce mois', base: (n) => `sur ${plural(n, 'clôture')}` },
  months_reopened: { label: 'Mois comptables rouverts ce mois' },
}

export function formatValue(value: number, unit: Unit = 'count'): string {
  if (unit === 'minutes') return formatDuration(value)
  if (unit === 'hours') return `${formatNumber(value)} h`
  if (unit === 'days') return plural(value, 'jour')
  if (unit === 'percent') return `${formatNumber(value)} %`
  if (unit === 'fcfa') return `${formatNumber(Math.round(value))} FCFA`
  return formatNumber(value)
}

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: DEMO_TIMEZONE })

/** « 3 de plus que vendredi dernier à la même heure », « autant que le mois dernier à la même date ». */
export function comparison(value: number, previous: number, period: 'day' | 'month', now: Date = new Date(), unit: Unit = 'count'): string {
  const before = period === 'day' ? `${weekday.format(now)} dernier à la même heure` : 'le mois dernier à la même date'
  const gap = value - previous
  if (gap === 0) return `Autant que ${before}`
  return `${formatValue(Math.abs(gap), unit)} de ${gap > 0 ? 'plus' : 'moins'} que ${before}`
}

/** Ligne sous un chiffre : comparaison, ou nombre de cas. */
export function figureNote(figure: DashboardFigure, now?: Date): string {
  const text = FIGURES[figure.key]
  if (!text || figure.value === null) return ''
  if (text.period && figure.previous !== undefined) return comparison(figure.value, figure.previous, text.period, now, text.unit)
  return text.base && figure.base ? text.base(figure.base) : ''
}

// -----------------------------------------------------------------------------
// Graphique
// -----------------------------------------------------------------------------
export interface ChartText {
  title: string
  /** `columns` : suite dans le temps ; `bars` : catégories, une ligne chacune. */
  form: 'columns' | 'bars'
  axis: 'day' | 'week' | 'month' | 'hour' | 'name'
  /** Nom à l'écran de chaque code (axe `name`). */
  names?: Record<string, string>
  series: string[]
  /** Côte à côte et non empilées : des séries dont la somme n'a pas de sens. */
  grouped?: boolean
  unit?: Unit
  empty: string
}
const ASA: Record<string, string> = {
  1: 'ASA 1 : bonne santé', 2: 'ASA 2 : maladie légère', 3: 'ASA 3 : maladie sévère', 4: 'ASA 4 : vie menacée', 5: 'ASA 5 : mourant', 6: 'ASA 6 : mort cérébrale', NONE: 'Classe non renseignée',
}
const MODALITIES: Record<string, string> = {
  XRAY: 'Radiographie', ULTRASOUND: 'Échographie', MAMMOGRAPHY: 'Mammographie', CT: 'Scanner', MRI: 'IRM', FLUOROSCOPY: 'Radioscopie',
}
const ACTIVITIES: Record<string, string> = { CONSULTATIONS: 'Consultations', EMERGENCIES: 'Passages aux urgences', SURGERIES: 'Interventions au bloc', DELIVERIES: 'Accouchements' }
const AGES: Record<string, string> = { NOT_DUE: 'Pas encore échu', UP_TO_30: '1 à 30 jours de retard', UP_TO_60: '31 à 60 jours de retard', OVER_60: 'Plus de 60 jours de retard' }
export const CHARTS: Record<string, ChartText> = {
  encounters_by_day: { title: 'Venues par jour, 14 derniers jours', form: 'columns', axis: 'day', series: ['Venues'], empty: 'Aucune venue sur ces 14 jours.' },
  arrivals_by_hour: { title: 'Arrivées par heure, aujourd’hui', form: 'columns', axis: 'hour', series: ['Arrivées'], empty: 'Aucune arrivée aujourd’hui.' },
  cares_by_day: { title: 'Soins d’hospitalisation notés, 7 derniers jours', form: 'columns', axis: 'day', series: ['Faits', 'Non faits'], empty: 'Aucun soin noté sur ces 7 jours.' },
  session_by_method: { title: 'Mes encaissements par mode de paiement', form: 'bars', axis: 'name', series: ['Encaissé'], unit: 'fcfa', empty: 'Aucun encaissement dans une session ouverte.' },
  my_consultations_by_day: { title: 'Mes consultations par jour, 14 derniers jours', form: 'columns', axis: 'day', series: ['Consultations'], empty: 'Aucune consultation signée sur ces 14 jours.' },
  emergencies_by_level: { title: 'Passages par couleur de tri, 7 derniers jours', form: 'bars', axis: 'name', series: ['Passages'], empty: 'Aucun passage sur ces 7 jours.' },
  my_surgeries_by_week: { title: 'Mes interventions par semaine, 8 semaines', form: 'columns', axis: 'week', series: ['Programmées', 'Urgentes'], empty: 'Aucune intervention sur ces 8 semaines.' },
  surgeries_by_asa: { title: 'Interventions par classe de risque (ASA), 3 mois', form: 'bars', axis: 'name', names: ASA, series: ['Interventions'], empty: 'Aucune intervention sur ces 3 mois.' },
  deliveries_by_month: { title: 'Accouchements par mois, 6 mois', form: 'columns', axis: 'month', series: ['Voie basse', 'Avec instruments', 'Césarienne'], empty: 'Aucun accouchement sur ces 6 mois.' },
  lab_validated_by_day: { title: 'Examens validés par jour, 14 derniers jours', form: 'columns', axis: 'day', series: ['Examens'], empty: 'Aucun examen validé sur ces 14 jours.' },
  imaging_by_modality: { title: 'Examens par type d’appareil, 30 jours', form: 'bars', axis: 'name', names: MODALITIES, series: ['Examens'], empty: 'Aucun examen réalisé sur ces 30 jours.' },
  issues_by_service: { title: 'Valeur des sorties par service, ce mois', form: 'bars', axis: 'name', series: ['Valeur'], unit: 'fcfa', empty: 'Aucune sortie vers un service ce mois.' },
  store_issues: { title: 'Remis aux services et à la pharmacie, ce mois', form: 'bars', axis: 'name', series: ['Valeur'], unit: 'fcfa', empty: 'Rien n’a été remis ce mois.' },
  billed_collected_by_month: { title: 'Facturé et encaissé par mois, 12 mois', form: 'columns', axis: 'month', series: ['Facturé', 'Encaissé'], grouped: true, unit: 'fcfa', empty: 'Rien de facturé ni d’encaissé sur ces 12 mois.' },
  activity_by_kind: { title: 'Activité par service, 30 jours', form: 'bars', axis: 'name', names: ACTIVITIES, series: ['Nombre'], empty: 'Aucune activité sur ces 30 jours.' },
  collected_by_day: { title: 'Encaissements par jour, 30 jours', form: 'columns', axis: 'day', series: ['Patients', 'Assureurs'], unit: 'fcfa', empty: 'Aucun encaissement sur ces 30 jours.' },
  suppliers_due_by_age: { title: 'Dû aux fournisseurs, par échéance', form: 'bars', axis: 'name', names: AGES, series: ['Dû'], unit: 'fcfa', empty: 'Rien n’est dû aux fournisseurs.' },
  ordered_by_supplier: { title: 'Commandé par fournisseur, 3 mois', form: 'bars', axis: 'name', names: { OTHERS: 'Tous les autres' }, series: ['Commandé'], unit: 'fcfa', empty: 'Aucune commande sur ces 3 mois.' },
  staff_by_service: { title: 'Effectif par service', form: 'bars', axis: 'name', names: { NONE: 'Sans service' }, series: ['Personnes'], empty: 'Aucun dossier du personnel.' },
  actions_by_day: { title: 'Actions enregistrées par jour, 14 derniers jours', form: 'columns', axis: 'day', series: ['Actions'], empty: 'Aucune action enregistrée sur ces 14 jours.' },
  exceptions_by_month: { title: 'Factures annulées et dispenses par mois, 6 mois', form: 'columns', axis: 'month', series: ['Factures annulées', 'Dispenses accordées'], grouped: true, empty: 'Ni annulation ni dispense sur ces 6 mois.' },
}

type Point = DashboardChart['points'][number]

const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthShort = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })

/** Nom complet d'un point : bulle d'aide et tableau. */
export function pointName(point: Point, { axis, names }: Pick<ChartText, 'axis' | 'names'>): string {
  const label = String(point.label ?? '')
  if (axis === 'hour') return `${label} h`
  if (axis === 'day') return formatDate(label)
  if (axis === 'week') return `Semaine du ${formatDate(label)}`
  if (axis === 'month') return capitalize(month.format(new Date(label)))
  if (point.level !== undefined) {
    return point.level === null ? 'Jamais triés' : `${capitalize(LEVEL_COLORS[point.level] ?? '')} : ${label}`
  }
  return names?.[label] ?? label
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Repère court sous une colonne : « 25/12 », « 8 h », « déc. ». */
export function tickName(point: Point, text: Pick<ChartText, 'axis'>): string {
  if (text.axis === 'month') return monthShort.format(new Date(String(point.label)))
  return text.axis === 'hour' ? pointName(point, text) : formatDate(String(point.label)).slice(0, 5)
}

/** Haut de l'axe : 1, 2, 5, 10, 20, 50… juste au-dessus du maximum, et divisible par deux au-delà de 1. */
export function axisTop(max: number): number {
  if (max <= 2) return 2
  const power = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 4, 6, 8, 10].map((m) => m * power).find((v) => v >= max && v % 2 === 0) ?? 10 * power
}

// -----------------------------------------------------------------------------
// Mon prochain service
// -----------------------------------------------------------------------------
const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE })
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: DEMO_TIMEZONE })

/** « 09:05 » */
export const clock = (iso: string) => time.format(new Date(iso))

export function shiftText(shift: { starts_at: string; ends_at: string }, now: Date = new Date()): string {
  const start = new Date(shift.starts_at)
  const hours = `de ${time.format(start)} à ${time.format(new Date(shift.ends_at))}`
  if (start <= now) return `prévu en ce moment, jusqu’à ${time.format(new Date(shift.ends_at))}`
  if (todayIso(start) === todayIso(now)) return `aujourd’hui ${hours}`
  if (todayIso(start) === todayIso(new Date(now.getTime() + 86_400_000))) return `demain ${hours}`
  return `${day.format(start)} ${hours}`
}
