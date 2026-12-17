import type { LabOrigin } from '../types'

/** Adresse de retour interne seulement (jamais un autre site). */
export function safeReturn(value: string | null, fallback: string): string {
  return value && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : fallback
}

/** Écran « Demander des examens » pour un patient, depuis son origine (consultation, CPN, intervention). */
export function labRequestPath(patientId: string, origin: LabOrigin, backTo: string): string {
  const params = new URLSearchParams({ patient: patientId })
  if (origin.consultationId) params.set('consultation', origin.consultationId)
  else if (origin.antenatalVisitId) params.set('cpn', origin.antenatalVisitId)
  else if (origin.surgeryId) params.set('intervention', origin.surgeryId)
  params.set('retour', backTo)
  return `/laboratoire/demande?${params.toString()}`
}

export function labOrderPath(orderId: string, backTo?: string): string {
  return backTo ? `/laboratoire/demandes/${orderId}?retour=${encodeURIComponent(backTo)}` : `/laboratoire/demandes/${orderId}`
}

/** Compte rendu imprimable d'une demande ; le retour ramène à la demande. */
export function labReportPath(orderId: string, orderBack?: string): string {
  return `/laboratoire/demandes/${orderId}/compte-rendu?retour=${encodeURIComponent(labOrderPath(orderId, orderBack))}`
}

/** Saisie d'une ordonnance extérieure (patient venu seulement pour des examens). */
export function labExternalPath(patientId: string, backTo: string): string {
  return `/laboratoire/ordonnance-exterieure?${new URLSearchParams({ patient: patientId, retour: backTo }).toString()}`
}
