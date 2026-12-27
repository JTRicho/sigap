import type { BatchStatus, ExitType, MovementType } from '../types'

export const CATEGORY_LABELS: Record<string, string> = {
  MEDICATION: 'Médicament',
  MEDICAL_DEVICE: 'Dispositif médical',
  CONSUMABLE: 'Consommable',
  REAGENT: 'Réactif',
  LAB_PRODUCT: 'Produit de laboratoire',
  OTHER: 'Autre',
}

export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  AVAILABLE: 'Disponible',
  QUARANTINE: 'En quarantaine',
  SUSPENDED: 'Suspendu',
  RECALLED: 'Rappelé',
  DAMAGED: 'Détérioré',
}

export const PRODUCT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Actif',
  SUSPENDED: 'Suspendu',
  WITHDRAWN: 'Retiré',
}

export const EXIT_LABELS: Record<ExitType, string> = {
  LOSS: 'Perte',
  DAMAGE: 'Casse ou détérioration',
  EXPIRY: 'Péremption',
  RECALL: 'Rappel ou retrait',
}

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  RECEIPT: 'Réception',
  RECEIPT_CANCEL: 'Réception annulée',
  ISSUE_SERVICE: 'Remise à un service',
  ISSUE_PATIENT: 'Remise pour un patient',
  SERVICE_RETURN: 'Retour d’un service',
  TRANSFER_OUT: 'Transfert sortant',
  TRANSFER_IN: 'Transfert entrant',
  LOSS: 'Perte',
  DAMAGE: 'Casse ou détérioration',
  EXPIRY: 'Péremption',
  RECALL: 'Rappel ou retrait',
  ADJUSTMENT: 'Ajustement d’inventaire',
}

const qtyFormat = new Intl.NumberFormat('fr-FR')

const costFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 })

/** Unité au pluriel au-delà de 1 : le premier mot prend un s (« plaquette de 24 » → « plaquettes de 24 »). */
export function pluralUnit(unit: string, quantity: number): string {
  if (Math.abs(quantity) <= 1) return unit
  const [first, ...rest] = unit.split(' ')
  const plural = /[sxz]$/i.test(first) ? first : `${first}s`
  return [plural, ...rest].join(' ')
}

/** Quantité avec son unité de délivrance (« 1 200 comprimés »). */
export function formatQty(quantity: number, unit: string | null | undefined): string {
  return unit ? `${qtyFormat.format(quantity)} ${pluralUnit(unit, quantity)}` : qtyFormat.format(quantity)
}

/** Coût unitaire, avec ses décimales (« 2,5 FCFA »). */
export function formatUnitCost(cost: number): string {
  return `${costFormat.format(cost)} FCFA`
}

/** Mouvement signé (« +200 », « −10 »). */
export function formatSigned(quantity: number): string {
  return quantity > 0 ? `+${qtyFormat.format(quantity)}` : `−${qtyFormat.format(-quantity)}`
}

/** Jours avant la péremption, relativement à aujourd'hui (dates ISO aaaa-mm-jj). */
export function daysUntil(expiryIso: string, todayIso: string): number {
  return Math.round((Date.parse(`${expiryIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000)
}

/** Ce que l'on peut faire d'un lot : statuts proposés, sorties autorisées. */
export function batchStatusChoices(current: BatchStatus, expired = false): BatchStatus[] {
  // Un lot rappelé ou détérioré ne revient pas : son reste sort par rappel ou casse.
  if (current === 'RECALLED' || current === 'DAMAGED') return []
  return (['AVAILABLE', 'QUARANTINE', 'SUSPENDED', 'RECALLED', 'DAMAGED'] as BatchStatus[])
    // Un lot périmé ne redevient jamais utilisable : il sort par « péremption ».
    .filter((s) => s !== current && !(expired && s === 'AVAILABLE'))
}

export function exitChoices(batch: { status: string; expiry_date: string }, productStatus: string, todayIso: string): ExitType[] {
  const out: ExitType[] = ['LOSS', 'DAMAGE']
  if (batch.expiry_date < todayIso) out.push('EXPIRY')
  if (batch.status === 'RECALLED' || productStatus === 'WITHDRAWN') out.push('RECALL')
  return out
}

export const SUPPLIER_TYPE_LABELS: Record<string, string> = {
  WHOLESALER: 'Grossiste-répartiteur',
  MANUFACTURER: 'Fabricant',
  CENTRAL_PURCHASING: 'Centrale d’achat',
  OTHER: 'Autre',
}

export const SUPPLIER_STATUS_LABELS: Record<string, string> = {
  APPROVED: 'Agréé',
  TO_CONFIRM: 'En attente de la direction',
  PENDING: 'À agréer',
  SUSPENDED: 'Suspendu',
}

/** Un fournisseur ne livre que s'il est agréé avec un justificatif encore valable. */
export function canDeliver(s: { status: string; authorization_expires_on: string | null }, today: string): boolean {
  return s.status === 'APPROVED' && !!s.authorization_expires_on && s.authorization_expires_on >= today
}

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  SUBMITTED: 'À examiner',
  CHANGES_REQUESTED: 'À revoir par le demandeur',
  APPROVED: 'Validée, à servir',
  PARTIALLY_SERVED: 'Servie en partie',
  SERVED: 'Servie',
  REFUSED: 'Refusée',
  UNAVAILABLE: 'En rupture',
  CANCELLED: 'Annulée',
  CLOSED: 'Close',
}

export const DECISION_LABELS: Record<string, string> = {
  PENDING: 'À examiner',
  APPROVED: 'Validée',
  PARTIAL: 'En partie',
  REFUSED: 'Refusée',
  UNAVAILABLE: 'En rupture',
}

/** Nom du patient tel qu'affiché partout : NOM Prénom (n° de dossier). */
export function patientLabel(p: { last_name: string; first_name: string; patient_number: string }): string {
  return `${p.last_name.toUpperCase()} ${p.first_name} (${p.patient_number})`
}

export const INVENTORY_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Comptage en cours',
  SUBMITTED: 'À valider',
  APPROVED: 'Validé',
  CANCELLED: 'Abandonné',
}

/** Nature d'un écart d'inventaire (manquant ou excédent). */
export const VARIANCE_LABELS: Record<string, string> = {
  COUNT_ERROR: 'Erreur lors du dernier inventaire',
  RECORDING_ERROR: 'Mouvement mal ou pas enregistré',
  LOSS: 'Perte',
  BREAKAGE: 'Casse',
  EXPIRED: 'Périmé jeté sans être enregistré',
  THEFT_SUSPECTED: 'Vol suspecté',
  UNEXPLAINED: 'Inexpliqué',
  SURPLUS: 'Excédent (trouvé en plus)',
}

const moneyFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Montant arrondi au franc (« −12 500 FCFA »). */
export function formatMoney(amount: number): string {
  const rounded = Math.round(amount)
  return `${rounded < 0 ? '−' : ''}${moneyFormat.format(Math.abs(rounded))} FCFA`
}
