import type { DeliveryToBill, ForfaitToBill } from '../types'

/** Prix TTC d'une ligne, arrondi comme la base (prix × quantité, plus la taxe arrondie). */
const ttc = (price: number, taxRate: number | null, quantity: number) =>
  price * quantity + Math.round((price * quantity * (taxRate ?? 0)) / 100)

/** Enfants en plus du premier (jumeaux, triplés…). */
export const extraBabies = (t: DeliveryToBill) => t.extra_babies ?? 0

/** Pourquoi l'accouchement ne peut pas être encaissé, ou null. */
export function deliveryProblem(t: DeliveryToBill): string | null {
  if (t.service_id === null) return 'Forfait absent du catalogue'
  if (!t.service_active) return 'Forfait désactivé au catalogue'
  if (extraBabies(t) > 0) {
    if (t.extra_service_id === null) return 'Supplément par enfant en plus absent du catalogue'
    if (!t.extra_service_active) return 'Supplément par enfant en plus désactivé au catalogue'
  }
  return null
}

/** Tarif non assuré du forfait et des suppléments, ou null si un prix manque. */
export function deliveryTotal(t: DeliveryToBill): number | null {
  if (t.unit_price === null) return null
  const extra = extraBabies(t)
  if (extra > 0 && t.extra_unit_price === null) return null
  return ttc(t.unit_price, t.tax_rate, 1) + (extra > 0 ? ttc(t.extra_unit_price ?? 0, t.extra_tax_rate, extra) : 0)
}

/** Prépare la facture : le forfait du mode, puis le supplément × enfants en plus (comme la base). */
export function deliveryToForfait(t: DeliveryToBill): ForfaitToBill {
  const extra = extraBabies(t)
  const ok = deliveryProblem(t) === null
  const serviceIds = ok && t.service_id ? [t.service_id, ...(extra > 0 && t.extra_service_id ? [t.extra_service_id] : [])] : []
  return {
    kind: 'delivery', id: t.delivery_id, number: t.delivery_number, serviceIds,
    quantities: extra > 0 && t.extra_service_id ? { [t.extra_service_id]: extra } : undefined,
    details: extra > 0 && t.extra_service_id
      ? { [t.extra_service_id]: `${extra + 1} enfants nés : ${extra} supplément${extra > 1 ? 's' : ''}` }
      : undefined,
  }
}
