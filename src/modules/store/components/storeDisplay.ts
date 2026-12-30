import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { isExit, REASON_TYPES, withType } from './reasons'
import { equivalenceText } from './units'
import type { AlertKey, CategoryRow, HistoryValue, HoldType, LotState, LotTracking, StockRow } from '../types'

/** « Fournitures de bureau › Papeterie ». */
export function categoryLabel(r: { category: string; subcategory: string | null }): string {
  return r.subcategory ? `${r.category} › ${r.subcategory}` : r.category
}

/** Même texte, à partir de la liste des catégories. */
export function categoryPath(categories: CategoryRow[], id: string | null | undefined): string {
  const c = categories.find((x) => x.id === id)
  if (!c) return '—'
  const parent = categories.find((x) => x.id === c.parent_id)
  return categoryLabel(parent ? { category: parent.name, subcategory: c.name } : { category: c.name, subcategory: null })
}

/** Ce que filtrent les listes : une catégorie prend aussi ses sous-catégories. */
export function categoryOptions(rows: { category: string; subcategory: string | null }[]): { value: string; label: string }[] {
  const labels = new Set(rows.flatMap((r) => [r.category, categoryLabel(r)]))
  return [...labels].sort((a, b) => a.localeCompare(b, 'fr')).map((value) => ({ value, label: value }))
}
export const inCategory = (r: { category: string; subcategory: string | null }, wanted: string) => !wanted || r.category === wanted || categoryLabel(r) === wanted

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  SUBMITTED: 'À servir',
  PARTIALLY_SERVED: 'Servie en partie',
  SERVED: 'Servie',
  REFUSED: 'Non servie',
  CLOSED: 'Terminée sans le reste',
  CANCELLED: 'Annulée',
}

export const MOVEMENT_LABELS: Record<string, string> = {
  RECEIPT: 'Entrée',
  RECEIPT_CANCEL: 'Entrée annulée',
  ISSUE_SERVICE: 'Remise à un service',
  TRANSFER_PHARMACY: 'Envoi à la pharmacie',
  TRANSFER_REFUSED: 'Refusé par la pharmacie, revenu au magasin',
  LOSS: 'Perte',
  DAMAGE: 'Détérioration',
  EXPIRY: 'Péremption',
  INTERNAL_USE: 'Consommation interne',
  DESTRUCTION: 'Destruction',
  SUPPLIER_RETURN: 'Retour au fournisseur',
  OTHER_EXIT: 'Autre sortie',
  RETURN: 'Retour d’un service',
  RETURN_CANCEL: 'Retour d’un service annulé',
  ISSUE_CANCEL: 'Remise ou envoi annulé',
  EXIT_CANCEL: 'Sortie annulée',
  MOVE_IN: 'Rangement',
}

/** Ce que dit un mouvement : son type, et son motif quand il précise. Sans motif : enregistré avant les motifs, ou annulation. */
export function movementLabel(m: { movement_type: string; from_code: string | null; reason_label: string | null }): string {
  const type = m.movement_type === 'MOVE_IN' && m.from_code ? 'Déplacement' : MOVEMENT_LABELS[m.movement_type] ?? m.movement_type
  if (!m.reason_label) return type
  return isExit(m.movement_type) || m.movement_type === 'RECEIPT' || m.movement_type === 'RETURN' ? withType(type, m.reason_label) : m.reason_label
}

/** Une remise, une perte ou une entrée notées par erreur s'annulent dans ce délai. */
export const CANCEL_DAYS = 7

export function withinCancelDays(at: string | null, now: number): boolean {
  return at !== null && now - new Date(at).getTime() < CANCEL_DAYS * 86_400_000
}

export const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

/** Pour qui est la demande. */
export function forWhom(r: { destination: string; service_name: string | null }): string {
  return r.destination === 'PHARMACY' ? 'Pharmacie' : (r.service_name ?? '—')
}

/** « 100 cartons (10 000 seringues) » : ce qui se commande, dans l'emballage d'achat. La base a déjà arrondi à l'emballage. */
export function restockText(r: Pick<StockRow, 'suggested_quantity' | 'purchase_unit' | 'units_per_purchase_unit' | 'unit_label'>): string {
  const units = formatQty(r.suggested_quantity, r.unit_label)
  return !r.purchase_unit || r.units_per_purchase_unit <= 1 ? units : `${formatQty(r.suggested_quantity / r.units_per_purchase_unit, r.purchase_unit)} (${units})`
}

/** Niveau où un achat se propose : le minimum, sinon le stock de sécurité, sinon le seuil critique ; null : aucun. */
export function orderLevel(r: Pick<StockRow, 'is_watched' | 'critical_level' | 'safety_level' | 'minimum_level'>): number | null {
  return r.is_watched ? r.minimum_level ?? r.safety_level ?? (r.critical_level || null) : null
}

// ---------------------------------------------------------------- lots, alertes
export const TRACKING: Record<LotTracking, string> = { REQUIRED: 'obligatoire', OPTIONAL: 'facultatif', NONE: 'sans numéro de lot' }
export const TRACKING_OPTIONS = [{ value: 'REQUIRED', label: 'Obligatoire' }, { value: 'OPTIONAL', label: 'Facultatif' }, { value: 'NONE', label: 'Sans numéro de lot' }]
export const HOLDS: Record<HoldType, string> = { QUARANTINE: 'En quarantaine', BLOCKED: 'Bloqué' }
export const LOT_STATES: Record<LotState, { label: string; tone: 'green' | 'amber' | 'red' }> = {
  USABLE: { label: 'Disponible', tone: 'green' },
  QUARANTINE: { label: HOLDS.QUARANTINE, tone: 'amber' },
  BLOCKED: { label: HOLDS.BLOCKED, tone: 'red' },
  RECALLED: { label: 'Rappelé par la pharmacie', tone: 'red' },
  EXPIRED: { label: 'Périmé, à sortir', tone: 'red' },
}
export const ALERTS: Record<AlertKey, { label: string; text: string }> = {
  OUT_OF_STOCK: { label: 'Rupture', text: 'Plus rien d’utilisable en stock.' },
  CRITICAL: { label: 'Seuil critique atteint', text: 'Le disponible est au seuil critique de l’article, ou en dessous.' },
  MINIMUM: { label: 'Sous le minimum', text: 'Le disponible est au stock minimum de l’article (à défaut, à son stock de sécurité), ou en dessous.' },
  EXPIRED: { label: 'Lot périmé', text: 'Un lot périmé est encore dans le stock : il ne sort plus, il reste à le retirer.' },
  EXPIRING: { label: 'Péremption proche', text: 'Un lot périme avant l’un de ces délais. Vous pouvez en choisir jusqu’à trois.' },
  HELD: { label: 'Lot bloqué ou en quarantaine', text: 'Un lot attend une décision : le remettre en stock, ou le sortir.' },
  DELIVERY: { label: 'Livraison en retard', text: 'Une commande n’est pas arrivée à la date prévue, ou après le délai habituel de l’article.' },
  PURCHASE: { label: 'Demande d’achat sans réponse', text: 'Une demande d’achat que vous avez envoyée attend un prix ou un accord.' },
  NO_LEVEL: { label: 'Article sans niveau d’alerte', text: 'Un article en stock n’a ni seuil critique, ni minimum : rien ne préviendra quand il manquera.' },
}
/** « 90, 60 et 30 jours ». */
export function daysText(days: number[]): string {
  const last = days[days.length - 1]
  const all = days.length > 1 ? `${days.slice(0, -1).join(', ')} et ${last}` : String(last)
  return `${all} ${days.length === 1 && last < 2 ? 'jour' : 'jours'}`
}

// ---------------------------------------------------------------- paramètres
/** Anciens codes des catégories, encore lisibles dans l'historique. */
const OLD_CATEGORIES: Record<string, string> = {
  CLEANING: 'Entretien', OFFICE: 'Bureau', IT: 'Informatique', LINEN: 'Linge', MAINTENANCE: 'Petites réparations', OTHER: 'Autre',
}
export const SERVICE_TYPES: Record<string, string> = {
  MEDICAL: 'Soins',
  SURGICAL: 'Chirurgie',
  DIAGNOSTIC: 'Examens (laboratoire, imagerie)',
  PHARMACY: 'Pharmacie',
  ADMINISTRATIVE: 'Administration',
  FINANCIAL: 'Finances',
  LOGISTICS: 'Logistique, entretien',
  OTHER: 'Autre',
}
/** Services qui ne soignent pas : le magasinier peut les créer. */
export const SUPPORT_TYPES = ['ADMINISTRATIVE', 'LOGISTICS', 'FINANCIAL']

export const HISTORY_SECTIONS: Record<string, string> = {
  LOCATIONS: 'Emplacements',
  CODE_RULES: 'Règles des codes',
  ITEM_LOCATIONS: 'Emplacements des articles',
  DESTINATIONS: 'Destinations',
  UNITS: 'Unités et conditionnements',
  CATEGORIES: 'Catégories',
  RULES: 'Règles de stock',
  CATEGORY_RULES: 'Règles par catégorie',
  LOTS: 'Lots en quarantaine ou bloqués',
  ALERTS: 'Alertes',
  REASONS: 'Motifs des mouvements',
  ITEMS: 'Fiches des articles',
}

export const HISTORY_FIELDS: Record<string, string> = {
  full_code: 'Code',
  code: 'Code',
  name: 'Désignation',
  description: 'Description',
  is_active: 'En service',
  prefix: 'Préfixe',
  digits: 'Nombre de chiffres',
  separator: 'Séparateur',
  is_primary: 'Emplacement principal',
  service_type: 'Type',
  manager_id: 'Responsable',
  store_destination: 'Ouverte aux demandes',
  category: 'Catégorie',
  category_id: 'Catégorie',
  parent_id: 'Dans la catégorie',
  equivalence: 'Équivalence',
  issue_unit: 'Unité de distribution',
  consumption_unit: 'Unité de consommation',
  unit_label: 'Unité de stock',
  purchase_unit: 'Emballage d’achat',
  units_per_purchase_unit: 'Unités par emballage',
  critical_level: 'Seuil critique',
  maximum_level: 'Stock maximum',
  safety_level: 'Stock de sécurité',
  minimum_level: 'Stock minimum',
  is_watched: 'Surveillé',
  lead_days: 'Délai de livraison (jours)',
  reorder_quantity: 'Quantité à commander',
  lot_tracking: 'Numéro de lot',
  location_id: 'Emplacement proposé',
  instructions: 'Consigne de rangement',
  hold_type: 'État du lot',
  reason_label: 'Motif',
  reason: 'Explication',
  movement_type: 'Type de mouvement',
  requires_note: 'Explication obligatoire',
  is_default: 'Proposé en premier',
  end_reason: 'Suite donnée',
  delays: 'Délais',
  storage_location: 'Emplacement (ancien texte)',
  notes: 'Remarques',
  status: 'État',
  status_reason: 'Raison',
}

const ITEM_STATUS: Record<string, string> = { ACTIVE: 'en service', SUSPENDED: 'suspendu', WITHDRAWN: 'abandonné' }

export function historyValue(field: string, value: HistoryValue): string {
  if (field === 'lot_tracking') return value === null ? 'comme la catégorie' : TRACKING[value as LotTracking] ?? String(value)
  if (value === null || value === '') return 'aucun'
  if (Array.isArray(value)) return value.length === 0 ? 'aucun' : daysText(value)
  if (field === 'critical_level' && value === 0) return 'aucun'
  if (field === 'hold_type') return HOLDS[value as HoldType] ?? String(value)
  if (field === 'movement_type') return REASON_TYPES.find((t) => t.type === value)?.label ?? String(value)
  if (typeof value === 'boolean') return value ? 'oui' : 'non'
  if (field === 'service_type') return SERVICE_TYPES[value] ?? String(value)
  if (field === 'category') return OLD_CATEGORIES[value] ?? String(value)
  if (field === 'equivalence') return equivalenceText(String(value))
  if (field === 'status') return ITEM_STATUS[value] ?? String(value)
  return String(value)
}
