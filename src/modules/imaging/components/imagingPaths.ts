import type { ImagingOrigin } from '../types'

/** Écran « Demander un examen de radiologie », depuis son origine (consultation, CPN, intervention). */
export function imagingRequestPath(patientId: string, origin: ImagingOrigin, backTo: string): string {
  const params = new URLSearchParams({ patient: patientId })
  if (origin.consultationId) params.set('consultation', origin.consultationId)
  else if (origin.antenatalVisitId) params.set('cpn', origin.antenatalVisitId)
  else if (origin.surgeryId) params.set('intervention', origin.surgeryId)
  params.set('retour', backTo)
  return `/radiologie/demande?${params.toString()}`
}

export function imagingOrderPath(orderId: string, backTo?: string): string {
  return backTo ? `/radiologie/demandes/${orderId}?retour=${encodeURIComponent(backTo)}` : `/radiologie/demandes/${orderId}`
}

/** Compte rendu imprimable ; « Retour » ramène à la demande, telle qu'elle était ouverte. */
export function imagingReportPath(orderId: string, orderPath: string): string {
  return `/radiologie/demandes/${orderId}/compte-rendu?retour=${encodeURIComponent(orderPath)}`
}

/** Saisie d'une ordonnance extérieure (patient venu seulement pour des examens). */
export function imagingExternalPath(patientId: string, backTo: string): string {
  return `/radiologie/ordonnance-exterieure?${new URLSearchParams({ patient: patientId, retour: backTo }).toString()}`
}
