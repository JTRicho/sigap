export const REQUEST_STATUS_LABELS: Record<string, string> = {
  TO_PRICE: 'Prix à indiquer',
  SUBMITTED: 'À l’étude',
  CHANGES_REQUESTED: 'À revoir par le demandeur',
  APPROVED: 'Approuvée',
  REFUSED: 'Refusée',
  CANCELLED: 'Retirée',
  CLOSED: 'Close',
}

export const KIND_LABELS: Record<string, string> = {
  HEALTH: 'Produits de santé',
  GENERAL: 'Matériels et équipements',
}

/** « 3 articles ». */
export function articlesText(count: number): string {
  return `${count} article${count > 1 ? 's' : ''}`
}

export const CAPACITY_LABELS: Record<string, string> = {
  MEDICAL: 'Médecin-chef',
  FINANCE: 'Directeur financier',
  DIRECTION: 'Directeur',
  PURCHASING: 'Responsable des achats',
}

const DECISION_LABELS: Record<string, string> = {
  APPROVED: 'Approuvée',
  REFUSED: 'Refusée',
  CHANGES_REQUESTED: 'Renvoyée au demandeur',
}

const OPINION_LABELS: Record<string, string> = {
  APPROVED: 'Avis favorable',
  UNFAVORABLE: 'Avis défavorable',
}

const SIGNATURE_LABELS: Record<string, string> = {
  APPROVED: 'Bon signé',
  REFUSED: 'Signature refusée',
}

/** Un avis sur la demande, l'accord du directeur, ou la signature d'un bon de commande (tour 2 de la commande). */
export function decisionLabel(a: { capacity: string; decision: string; purchase_order_id: string | null; round: number }): string {
  if (a.purchase_order_id !== null && a.capacity === 'FINANCE' && a.round === 2) return SIGNATURE_LABELS[a.decision] ?? a.decision
  const advice = a.purchase_order_id === null && (a.capacity === 'MEDICAL' || a.capacity === 'FINANCE')
  return (advice ? OPINION_LABELS[a.decision] : undefined) ?? DECISION_LABELS[a.decision] ?? a.decision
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

/** Total d'une demande ; un prix vaut au moins 1 FCFA, donc zéro veut dire « pas encore chiffrée ». */
export function requestTotal(r: { estimated_total: number }): string {
  return r.estimated_total > 0 ? formatFcfa(r.estimated_total) : 'Pas encore de prix'
}

/** Délai de paiement en toutes lettres. */
export function paymentDaysLabel(days: number | null): string {
  if (days == null) return 'Non convenu'
  if (days === 0) return 'Comptant'
  return `${days} jour${days > 1 ? 's' : ''}`
}
