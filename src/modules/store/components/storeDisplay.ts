import { CATEGORY_LABELS as MEDICAL_CATEGORIES, formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import type { StockRow } from '../types'

/** Catégories d'une fourniture (celles des produits médicaux viennent de la pharmacie). */
export const CATEGORIES: Record<string, string> = {
  CLEANING: 'Entretien',
  OFFICE: 'Bureau',
  IT: 'Informatique',
  LINEN: 'Linge',
  MAINTENANCE: 'Petites réparations',
  OTHER: 'Autre',
}

export function categoryLabel(kind: string, category: string | null): string {
  if (!category) return '—'
  return (kind === 'MEDICAL' ? MEDICAL_CATEGORIES : CATEGORIES)[category] ?? category
}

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
