import type {
  CancelType, DeliveryBilling, DeliveryMode, DeliveryStatus, DischargeDestination, EndType, NewbornOutcome, Perineum, PlaceOfBirth,
  PregnancyStatus, Presentation, ScreeningResult, Sex, StillbirthType, UrineProtein,
} from '../types'

export const PREGNANCY_STATUS_LABELS: Record<PregnancyStatus, string> = {
  ONGOING: 'En cours',
  DELIVERED: 'Accouchée',
  ENDED: 'Terminée',
  TRANSFERRED: 'Transférée',
  CANCELLED: 'Annulée',
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  IN_LABOR: 'En travail',
  DELIVERED: 'Accouchée',
  CLOSED: 'Sortie',
  CANCELLED: 'Sortie sans accouchement',
}

export const STATUS_TONES: Record<PregnancyStatus | DeliveryStatus, string> = {
  ONGOING: 'bg-sky-100 text-sky-900',
  IN_LABOR: 'bg-orange-100 text-orange-900',
  DELIVERED: 'bg-emerald-100 text-emerald-900',
  CLOSED: 'bg-slate-200 text-slate-800',
  ENDED: 'bg-slate-200 text-slate-800',
  TRANSFERRED: 'bg-slate-200 text-slate-800',
  CANCELLED: 'bg-slate-200 text-slate-700',
}

export const SCREENING_LABELS: Record<ScreeningResult, string> = {
  NEGATIVE: 'Négatif',
  POSITIVE: 'Positif',
  NOT_DONE: 'Non fait',
}

export const PRESENTATION_LABELS: Record<Presentation, string> = {
  CEPHALIC: 'Céphalique',
  BREECH: 'Siège',
  TRANSVERSE: 'Transverse',
  UNKNOWN: 'Indéterminée',
}

export const URINE_PROTEIN_LABELS: Record<UrineProtein, string> = {
  NEG: 'Négative',
  TRACE: 'Traces',
  '1+': '+',
  '2+': '++',
  '3+': '+++',
}

export const END_TYPE_LABELS: Record<EndType, string> = {
  MISCARRIAGE: 'Fausse couche',
  TERMINATION: 'Interruption de grossesse',
  ECTOPIC: 'Grossesse extra-utérine',
  MATERNAL_DEATH: 'Décès de la mère',
  OTHER: 'Autre',
}

export const MODE_LABELS: Record<DeliveryMode, string> = {
  VAGINAL: 'Voie basse',
  ASSISTED: 'Voie basse assistée (ventouse, forceps)',
  CESAREAN: 'Césarienne',
}

export const PLACE_LABELS: Record<PlaceOfBirth, string> = {
  FACILITY: 'Dans l’établissement',
  HOME: 'À domicile',
  EN_ROUTE: 'En route',
  OTHER_FACILITY: 'Dans un autre établissement',
}

export const PERINEUM_LABELS: Record<Perineum, string> = {
  INTACT: 'Intact',
  TEAR_1: 'Déchirure du 1er degré',
  TEAR_2: 'Déchirure du 2e degré',
  TEAR_3: 'Déchirure du 3e degré',
  TEAR_4: 'Déchirure du 4e degré',
  EPISIOTOMY: 'Épisiotomie',
}

export const CANCEL_TYPE_LABELS: Record<CancelType, string> = {
  FALSE_LABOR: 'Faux travail, retour à domicile',
  REFERRED: 'Évacuée vers un autre établissement',
  MATERNAL_DEATH: 'Décès de la mère avant l’accouchement',
  ERROR: 'Erreur de saisie',
}

export const DESTINATION_LABELS: Record<DischargeDestination, string> = {
  HOME: 'Retour à domicile',
  TRANSFER: 'Transfert',
  DECEASED: 'Décès de la mère',
}

export const NEWBORN_OUTCOME_LABELS: Record<NewbornOutcome, string> = {
  WITH_MOTHER: 'Sort avec la mère',
  TRANSFERRED: 'Transféré',
  DECEASED: 'Décédé',
}

export const SEX_LABELS: Record<Sex, string> = { F: 'Fille', M: 'Garçon', U: 'Indéterminé' }

export const STILLBIRTH_LABELS: Record<StillbirthType, string> = {
  FRESH: 'Mort-né frais',
  MACERATED: 'Mort-né macéré',
  UNKNOWN: 'Mort-né (type inconnu)',
}

export function options<T extends string>(labels: Record<T, string>): { value: T; label: string }[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }))
}

const DAY = 24 * 3600 * 1000

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY)
}

/**
 * Âge gestationnel en jours à une date (AAAA-MM-JJ) : d'après le terme prévu s'il est connu
 * (280 jours avant), sinon d'après la date des dernières règles. Même calcul que la base.
 */
export function gestationalAgeDays(lmp: string | null, edd: string | null, on: string): number | null {
  if (edd) return 280 - (dayNumber(edd) - dayNumber(on))
  if (lmp) return dayNumber(on) - dayNumber(lmp)
  return null
}

/** « 32 SA + 4 j » ; vide si inconnu ou hors bornes. */
export function formatGestationalAge(days: number | null | undefined): string {
  if (days === null || days === undefined || days < 0 || days > 315) return ''
  const weeks = Math.floor(days / 7)
  const rest = days % 7
  return rest === 0 ? `${weeks} SA` : `${weeks} SA + ${rest} j`
}

/** « G3 P2 » (gestité, parité). */
export function formatGravidaParity(gravida: number | null, parity: number | null): string {
  if (gravida === null && parity === null) return ''
  return `G${gravida ?? '?'} P${parity ?? '?'}`
}

/** Nombre saisi → entier, ou null si vide. NaN si invalide. */
export function parseOptionalInt(value: string): number | null {
  const v = value.trim()
  if (v === '') return null
  return /^\d+$/.test(v) ? Number(v) : Number.NaN
}

/** Nombre décimal saisi (virgule ou point) → nombre, ou null si vide. NaN si invalide. */
export function parseOptionalDecimal(value: string): number | null {
  const v = value.trim().replace(',', '.')
  if (v === '') return null
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : Number.NaN
}

/** Oui / Non / non renseigné pour une liste déroulante. */
export function parseYesNo(value: string): boolean | null {
  return value === 'yes' ? true : value === 'no' ? false : null
}

export function formatYesNo(value: boolean | null | undefined): string {
  return value === true ? 'Oui' : value === false ? 'Non' : ''
}

export const YES_NO_OPTIONS = [{ value: 'yes', label: 'Oui' }, { value: 'no', label: 'Non' }]

/** Décalage horaire du Bénin (UTC+1, sans heure d'été). */
const BENIN_OFFSET = '+01:00'

/** « 2026-12-14T08:30 » (champ date et heure, heure du Bénin) → horodatage ISO ; vide → null. */
export function localInputToIso(value: string): string | null {
  return value === '' ? null : `${value}:00${BENIN_OFFSET}`
}

/** Horodatage → « 2026-12-14T08:30 » pour un champ date et heure (heure du Bénin). */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(new Date(iso).getTime() + 60 * 60 * 1000)
  return date.toISOString().slice(0, 16)
}

/** Paramètres de passage (file d'attente) à garder d'un écran à l'autre. */
export function passageParams(params: URLSearchParams): string {
  const keep = new URLSearchParams()
  for (const key of ['ticket', 'venue']) {
    const value = params.get(key)
    if (value) keep.set(key, value)
  }
  const s = keep.toString()
  return s === '' ? '' : `?${s}`
}

/** Alertes d'une CPN (n'empêchent pas l'enregistrement). */
export function visitAlerts(v: {
  systolic_bp: number | null
  diastolic_bp: number | null
  fetal_heart_rate: number | null
  fetal_movements: boolean | null
  urine_protein: string | null
}): string[] {
  const alerts: string[] = []
  const highBp = (v.systolic_bp ?? 0) >= 140 || (v.diastolic_bp ?? 0) >= 90
  const protein = v.urine_protein !== null && v.urine_protein !== 'NEG' && v.urine_protein !== 'TRACE'
  if (highBp) alerts.push(protein ? 'TA élevée avec protéinurie : pré-éclampsie probable' : 'TA élevée : rechercher une pré-éclampsie')
  if (v.fetal_heart_rate !== null && (v.fetal_heart_rate < 110 || v.fetal_heart_rate > 160)) alerts.push('BCF anormaux (normal : 110 à 160)')
  if (v.fetal_movements === false) alerts.push('Pas de mouvements actifs fœtaux')
  return alerts
}

/** Alertes de la naissance. */
export function deliveryAlerts(bloodLossMl: number | null, weeks: number | null): string[] {
  const alerts: string[] = []
  if (bloodLossMl !== null && bloodLossMl >= 500) alerts.push('Hémorragie du post-partum (≥ 500 ml)')
  if (weeks !== null && weeks < 37) alerts.push('Prématuré (< 37 SA)')
  return alerts
}

/** Faible poids de naissance. */
export function isLowBirthWeight(grams: number | null): boolean {
  return grams !== null && grams < 2500
}

/** Ligne de repères : « 39 SA + 2 j · G1 P0 · VIH : non renseigné ». */
export function pregnancyFlagsLine(
  p: { lmp_date: string | null; expected_due_date: string | null; gravida: number | null; parity: number | null },
  on: string,
): string {
  return [formatGestationalAge(gestationalAgeDays(p.lmp_date, p.expected_due_date, on)) || 'terme inconnu',
          formatGravidaParity(p.gravida, p.parity)].filter(Boolean).join(' · ')
}

/** État du forfait d'accouchement, en clair pour l'équipe de la maternité. */
export function billingLabel(b: DeliveryBilling): string {
  switch (b.status) {
    case 'PAID': return `Payé (facture ${b.invoice_number ?? ''})`
    case 'WAIVED': return `${b.waived_in_full ? 'Dispensé' : 'Réglé, en partie par dispense'} (facture ${b.invoice_number ?? ''})`
    case 'WAIVER_PENDING': return `Dispense demandée, en attente de décision (facture ${b.invoice_number ?? ''})`
    case 'DUE': return `Facturé (${b.invoice_number ?? ''}), pas encore réglé`
    case 'NOT_BILLED': return 'Pas encore facturé : la caisse le voit dans « Forfaits d’accouchement à facturer »'
    default: return 'Pas de forfait d’accouchement (césarienne : forfait du bloc ; naissance hors de la clinique : soins facturés à l’acte)'
  }
}
