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
interface TaskText {
  label: string
  /** Le même, pour un seul. */
  one: string
  /** Écran où l'on fait ce travail ; il reçoit le plus ancien quand la base le donne. */
  to: (target?: string) => string
  /** Phrase quand `alert` n'est pas nul. */
  alert?: (n: number) => string
}
const urgent = (n: number) => `dont ${plural(n, 'urgent')}`
const urgentF = (n: number) => `dont ${plural(n, 'urgente')}`
const old = (n: number) => `${formatNumber(n)} depuis plus de 24 h`
const surgery = (id?: string) => (id ? `/bloc/${id}` : '/bloc')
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
  cash_payouts: { label: 'Remises d’espèces à faire', one: 'Remise d’espèces à faire', to: () => '/caisse' },
  consultation_waiting: { label: 'Patients en attente de consultation', one: 'Patient en attente de consultation', to: () => '/file-attente', alert: urgent },
  my_appointments: { label: 'Mes rendez-vous restants aujourd’hui', one: 'Mon rendez-vous restant aujourd’hui', to: () => '/rendez-vous' },
  drafts: { label: 'Mes consultations à signer', one: 'Ma consultation à signer', to: (id) => (id ? `/consultations/${id}` : '/consultations'), alert: old },
  lab_results: { label: 'Résultats de laboratoire à lire', one: 'Résultat de laboratoire à lire', to: () => '/laboratoire', alert: urgent },
  imaging_results: { label: 'Comptes rendus de radiologie à lire', one: 'Compte rendu de radiologie à lire', to: () => '/radiologie/a-voir', alert: urgent },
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
  out_of_stock: { label: 'Produits en rupture', one: 'Produit en rupture', to: () => '/pharmacie?filtre=out', alert: () => 'à commander' },
  batches_expired: { label: 'Lots périmés encore en stock', one: 'Lot périmé encore en stock', to: () => '/pharmacie/etats?etat=lots&lots=EXPIRED', alert: () => 'à retirer' },
  batches_expiring: { label: 'Lots qui périment bientôt', one: 'Lot qui périme bientôt', to: () => '/pharmacie/etats?etat=lots&lots=EXPIRING' },
}

/** Ligne sous le compteur : le retard ou l'urgence, sinon la répartition par couleur, sinon rien. */
export function taskNote(task: DashboardTask): string {
  return task.value > 0 && task.alert > 0 ? (TASKS[task.key]?.alert?.(task.alert) ?? '') : ''
}

/** « 3 Maternité · 1 Médecine », seulement s'il y a plusieurs services ; sinon le nom du service. */
export function splitText(split: DashboardTask['split'] = []): string {
  return split.length === 1 ? split[0].name : split.map((s) => `${formatNumber(s.value)}\u00a0${s.name}`).join(' · ')
}

const LEVEL_COLORS: Record<number, string> = { 1: 'rouge', 2: 'orange', 3: 'jaune', 4: 'vert', 5: 'bleu' }
/** « 1 rouge · 2 jaune · 1 à trier » */
export function levelsText(levels: DashboardTask['levels']): string {
  return (levels ?? []).map((l) => `${formatNumber(l.value)}\u00a0${l.level === null ? 'à\u00a0trier' : (LEVEL_COLORS[l.level] ?? l.name)}`).join(' · ')
}

// -----------------------------------------------------------------------------
// Chiffres
// -----------------------------------------------------------------------------
type Unit = 'count' | 'minutes' | 'percent' | 'fcfa'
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
}

export function formatValue(value: number, unit: Unit = 'count'): string {
  if (unit === 'minutes') return formatDuration(value)
  if (unit === 'percent') return `${formatNumber(value)} %`
  if (unit === 'fcfa') return `${formatNumber(Math.round(value))} FCFA`
  return formatNumber(value)
}

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: DEMO_TIMEZONE })

/** « 3 de plus que vendredi dernier à la même heure », « autant que le mois dernier à la même date ». */
export function comparison(value: number, previous: number, period: 'day' | 'month', now: Date = new Date()): string {
  const before = period === 'day' ? `${weekday.format(now)} dernier à la même heure` : 'le mois dernier à la même date'
  const gap = value - previous
  if (gap === 0) return `Autant que ${before}`
  return `${formatNumber(Math.abs(gap))} de ${gap > 0 ? 'plus' : 'moins'} que ${before}`
}

/** Ligne sous un chiffre : comparaison, ou nombre de cas. */
export function figureNote(figure: DashboardFigure, now?: Date): string {
  const text = FIGURES[figure.key]
  if (!text || figure.value === null) return ''
  if (text.period && figure.previous !== undefined) return comparison(figure.value, figure.previous, text.period, now)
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
  unit?: Unit
  empty: string
}
const ASA: Record<string, string> = {
  1: 'ASA 1 : bonne santé', 2: 'ASA 2 : maladie légère', 3: 'ASA 3 : maladie sévère', 4: 'ASA 4 : vie menacée', 5: 'ASA 5 : mourant', 6: 'ASA 6 : mort cérébrale', NONE: 'Classe non renseignée',
}
const MODALITIES: Record<string, string> = {
  XRAY: 'Radiographie', ULTRASOUND: 'Échographie', MAMMOGRAPHY: 'Mammographie', CT: 'Scanner', MRI: 'IRM', FLUOROSCOPY: 'Radioscopie',
}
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
  if (start <= now) return `en cours, jusqu’à ${time.format(new Date(shift.ends_at))}`
  if (todayIso(start) === todayIso(now)) return `aujourd’hui ${hours}`
  if (todayIso(start) === todayIso(new Date(now.getTime() + 86_400_000))) return `demain ${hours}`
  return `${day.format(start)} ${hours}`
}
