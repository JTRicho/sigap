import { CATEGORY_LABELS as MEDICAL_CATEGORIES } from '@/modules/pharmacy/components/pharmacyDisplay'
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
  CLOSED: 'Close',
  CANCELLED: 'Retirée',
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
