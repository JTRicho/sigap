export const REQUEST_STATUS_LABELS: Record<string, string> = {
  SUBMITTED: 'À valider',
  CHANGES_REQUESTED: 'À revoir par le demandeur',
  APPROVED: 'Validée',
  REFUSED: 'Refusée',
  CANCELLED: 'Retirée',
  CLOSED: 'Close',
}

export const KIND_LABELS: Record<string, string> = {
  HEALTH: 'Produits de santé',
  GENERAL: 'Autre achat',
}

export const CAPACITY_LABELS: Record<string, string> = {
  FINANCE: 'Directeur financier',
  DIRECTION: 'Directeur',
}

export const DECISION_LABELS: Record<string, string> = {
  APPROVED: 'Validée',
  REFUSED: 'Refusée',
  CHANGES_REQUESTED: 'Renvoyée au demandeur',
}

export const SUPPLIER_TYPE_LABELS: Record<string, string> = {
  WHOLESALER: 'Grossiste',
  MANUFACTURER: 'Fabricant',
  CENTRAL_PURCHASING: 'Centrale d’achat',
  OTHER: 'Autre (commerçant, prestataire…)',
}

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** « 12 500 ». */
export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

/** « 12 500 FCFA ». */
export function formatFcfa(amount: number): string {
  return `${formatNumber(amount)} FCFA`
}

/** Délai de paiement en toutes lettres. */
export function paymentDaysLabel(days: number | null): string {
  if (days == null) return 'Non convenu'
  if (days === 0) return 'Comptant'
  return `${days} jour${days > 1 ? 's' : ''}`
}
