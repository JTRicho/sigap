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

/** Quantité avec son unité de délivrance (« 1 200 comprimés »). */
export function formatQty(quantity: number, unit: string | null | undefined): string {
  return unit ? `${qtyFormat.format(quantity)} ${unit}` : qtyFormat.format(quantity)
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
export function batchStatusChoices(current: BatchStatus): BatchStatus[] {
  // Un lot rappelé ou détérioré ne revient pas : son reste sort par rappel ou casse.
  if (current === 'RECALLED' || current === 'DAMAGED') return []
  return (['AVAILABLE', 'QUARANTINE', 'SUSPENDED', 'RECALLED', 'DAMAGED'] as BatchStatus[])
    .filter((s) => s !== current)
}

export function exitChoices(batch: { status: string; expiry_date: string }, productStatus: string, todayIso: string): ExitType[] {
  const out: ExitType[] = ['LOSS', 'DAMAGE']
  if (batch.expiry_date < todayIso) out.push('EXPIRY')
  if (batch.status === 'RECALLED' || productStatus === 'WITHDRAWN') out.push('RECALL')
  return out
}
