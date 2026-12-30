import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { equivalenceText } from './units'
import type { CategoryRow, StockRow } from '../types'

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
  DAMAGE: 'Casse',
  EXPIRY: 'Péremption',
  ISSUE_CANCEL: 'Remise ou envoi annulé',
  EXIT_CANCEL: 'Perte, casse ou péremption annulée',
  MOVE_IN: 'Rangement',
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

/** Quantité à racheter pour revenir au stock maximum (sinon au double du seuil). */
export function toRestock(r: Pick<StockRow, 'critical_level' | 'maximum_level' | 'quantity_available'>): number {
  return Math.max(0, (r.maximum_level ?? r.critical_level * 2) - r.quantity_available)
}

/** « 100 cartons (10 000 seringues) » : ce qui se commande, dans l'emballage d'achat. */
export function restockText(r: StockRow): string {
  const units = toRestock(r)
  if (!r.purchase_unit || r.units_per_purchase_unit <= 1) return formatQty(units, r.unit_label)
  const packs = Math.ceil(units / r.units_per_purchase_unit)
  return `${formatQty(packs, r.purchase_unit)} (${formatQty(packs * r.units_per_purchase_unit, r.unit_label)})`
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
  ITEMS: 'Fiches et seuils des articles',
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
  storage_location: 'Emplacement (ancien texte)',
  notes: 'Remarques',
  status: 'État',
  status_reason: 'Raison',
}

const ITEM_STATUS: Record<string, string> = { ACTIVE: 'en service', SUSPENDED: 'suspendu', WITHDRAWN: 'abandonné' }

export function historyValue(field: string, value: string | number | boolean | null): string {
  if (value === null || value === '') return 'aucun'
  if (typeof value === 'boolean') return value ? 'oui' : 'non'
  if (field === 'service_type') return SERVICE_TYPES[value] ?? String(value)
  if (field === 'category') return OLD_CATEGORIES[value] ?? String(value)
  if (field === 'equivalence') return equivalenceText(String(value))
  if (field === 'status') return ITEM_STATUS[value] ?? String(value)
  return String(value)
}
