import type { ImagingItemStatus, ImagingOrderRow } from '../types'

interface SeenItem { id: string; status: ImagingItemStatus; version: number }

/** Compte rendu validé puis examen noté « à refaire » : l'ancien est annulé, le nouveau n'est pas encore validé. */
export function isRetracted(i: { status: ImagingItemStatus; version: number }): boolean {
  return i.version > 1 && i.status !== 'VALIDATED'
}

/** Ce que le médecin doit lire (même règle que la base) : rendu, non réalisé, ou compte rendu annulé. */
export function itemsToRead<T extends SeenItem>(items: T[]): T[] {
  return items.filter((i) => i.status === 'VALIDATED' || i.status === 'NOT_DONE' || i.version > 1)
}

/** La demande attend la lecture d'un médecin de la clinique. */
export function isToRead(order: Pick<ImagingOrderRow, 'status' | 'prescriber_id' | 'results_seen_at'>, items: SeenItem[]): boolean {
  return order.status !== 'CANCELLED' && order.prescriber_id !== null && order.results_seen_at === null && itemsToRead(items).length > 0
}
