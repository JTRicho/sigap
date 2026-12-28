export const REQUEST_STATUS_LABELS: Record<string, string> = {
  TO_PRICE: 'Prix à indiquer',
  SUBMITTED: 'En attente d’accord',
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

/** Les deux grandes catégories d'articles : elles décident de qui donne l'avis. */
export function categoryLabel(r: { medical: boolean }): string {
  return r.medical ? 'Articles médicaux' : 'Articles non médicaux'
}

/** Nombre d'articles et catégorie, pour les listes : « 3 articles médicaux ». */
export function articlesText(r: { medical: boolean; item_count: number }): string {
  const s = r.item_count > 1 ? 's' : ''
  return `${r.item_count} article${s}${r.medical ? ` ${r.item_count > 1 ? 'médicaux' : 'médical'}` : ` non ${r.item_count > 1 ? 'médicaux' : 'médical'}`}`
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

/** Un avis sur la demande, ou une décision (celle du directeur, ou sur une commande qui dépasse). */
export function decisionLabel(a: { capacity: string; decision: string; purchase_order_id: string | null }): string {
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
