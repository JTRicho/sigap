import type { WaiverReason, WaiverStatus } from '../types'

export const WAIVER_REASON_LABELS: Record<WaiverReason, string> = {
  EMERGENCY: 'Urgence',
  INDIGENT: 'Patient sans ressources',
  ABORTED_SURGERY: 'Intervention interrompue',
}

export const WAIVER_STATUS_LABELS: Record<WaiverStatus, string> = {
  REQUESTED: 'En attente de décision',
  GRANTED: 'Accordée',
  REFUSED: 'Refusée',
  CANCELLED: 'Retirée ou annulée',
}

/** Longueur maximale de l'explication du caissier (comme la base). */
export const WAIVER_COMMENT_MAX = 500

export interface WaiverDraft {
  reason: WaiverReason | ''
  comment: string
}

/** Message à afficher si la demande est incomplète, sinon null. */
export function waiverDraftError(draft: WaiverDraft): string | null {
  if (!draft.reason) return 'Choisissez le motif de la dispense.'
  if (!draft.comment.trim()) return 'Expliquez la situation du patient au responsable.'
  return null
}
