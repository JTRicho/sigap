import type { DeliveryToBill, ForfaitToBill } from '../types'

/** « 1 enfant », « 2 enfants », « 3 enfants ou plus » (mort-nés compris). */
export const babyCountText = (n: number) => (n <= 1 ? '1 enfant' : n === 2 ? '2 enfants' : '3 enfants ou plus')

/** Pourquoi l'accouchement ne peut pas être encaissé, ou null. */
export function deliveryProblem(t: DeliveryToBill): string | null {
  if (t.service_id === null) return `Pas de prix au catalogue pour cet accouchement (${babyCountText(t.baby_count)})`
  return t.service_active ? null : 'Forfait désactivé au catalogue'
}

/** Tarif non assuré du forfait, arrondi comme la base (prix plus la taxe arrondie), ou null sans prix. */
export function deliveryTotal(t: DeliveryToBill): number | null {
  if (t.unit_price === null) return null
  return t.unit_price + Math.round((t.unit_price * (t.tax_rate ?? 0)) / 100)
}

/** Prépare la facture : une seule ligne, le forfait du mode et du nombre d'enfants. */
export function deliveryToForfait(t: DeliveryToBill): ForfaitToBill {
  return {
    kind: 'delivery', id: t.delivery_id, number: t.delivery_number,
    serviceIds: deliveryProblem(t) === null && t.service_id ? [t.service_id] : [],
  }
}
