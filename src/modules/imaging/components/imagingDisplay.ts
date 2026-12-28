import { BILLING_LABELS } from '@/modules/laboratory/components/labDisplay'
import type { ImagingBillingStatus, ImagingItemStatus, ImagingModality, ImagingOrderStatus, ImagingSide } from '../types'

export const MODALITY_LABELS: Record<ImagingModality, string> = {
  XRAY: 'Radiographie',
  ULTRASOUND: 'Échographie',
  MAMMOGRAPHY: 'Mammographie',
  CT: 'Scanner',
  MRI: 'IRM',
  FLUOROSCOPY: 'Radioscopie',
}
export const MODALITY_ORDER: ImagingModality[] = ['XRAY', 'ULTRASOUND', 'MAMMOGRAPHY', 'CT', 'MRI', 'FLUOROSCOPY']

export const SIDE_LABELS: Record<ImagingSide, string> = {
  RIGHT: 'côté droit',
  LEFT: 'côté gauche',
  BOTH: 'les deux côtés',
}
/** Ordre des boutons. */
export const SIDES: ImagingSide[] = ['RIGHT', 'LEFT', 'BOTH']

/** « Radiographie du genou, côté droit ». */
export function examLabel(name: string, side: ImagingSide | null): string {
  return side ? `${name}, ${SIDE_LABELS[side]}` : name
}

export const ORDER_STATUS_LABELS: Record<ImagingOrderStatus, string> = {
  REQUESTED: 'Demandée',
  IN_PROGRESS: 'En cours en radiologie',
  PARTIAL: 'Comptes rendus partiels',
  COMPLETED: 'Terminée',
  CANCELLED: 'Annulée',
}

/** Paiement en clair. Un examen non réalisé n'est pas facturé : s'il n'y a que cela, rien à payer. */
export function paymentDisplay(status: ImagingBillingStatus, items: { status: ImagingItemStatus }[]): { label: string; toPay: boolean } {
  if ((status === 'NOT_BILLED' || status === 'DEFERRED') && items.every((i) => i.status === 'NOT_DONE')) return { label: 'Rien à payer', toPay: false }
  return { label: BILLING_LABELS[status], toPay: status === 'NOT_BILLED' || status === 'DUE' }
}

export const ITEM_STATUS_LABELS: Record<ImagingItemStatus, string> = {
  PENDING: 'À réaliser',
  PERFORMED: 'Réalisé, compte rendu à faire',
  REPORTED: 'Compte rendu en cours',
  VALIDATED: 'Compte rendu validé',
  NOT_DONE: 'Non réalisé',
}

/** Demandes lues pour l'encadré du dossier du patient. */
export const PATIENT_ORDERS_LIMIT = 50
