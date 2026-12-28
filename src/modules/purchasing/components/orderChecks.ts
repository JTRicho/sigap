import type { DeliveryLine, PurchaseKind, PurchaseOrder, Quote, SupplierRow } from '../types'
import { formatFcfa, formatNumber } from './purchasingDisplay'
import { parseWhole } from './purchasingChecks'

/** Fournisseur utilisable pour cette nature d'achat (mêmes règles que la base). */
export function usableSupplier(s: SupplierRow, kind: PurchaseKind, today: string): boolean {
  if (s.status === 'SUSPENDED') return false
  if (kind === 'GENERAL') return true
  return s.supplies_health_products && s.status === 'APPROVED' && !(s.authorization_expires_on && s.authorization_expires_on < today)
}

/** Devis en cours et pas périmé : le seul qui compte pour choisir. */
export function isValidQuote(q: Pick<Quote, 'status' | 'valid_until'>, today: string): boolean {
  return q.status === 'ACTIVE' && (q.valid_until === null || q.valid_until >= today)
}

/** Taux de taxe saisi (« 18 », « 5,5 »), ou null. */
export function parseRate(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null
  const rate = Number(t)
  return rate > 100 ? null : rate
}

/** Taxe au franc entier, arrondie comme la base (0,5 vers le haut), sans passer par des décimales. */
export function taxOf(subtotal: number, rate: number): number {
  return Math.floor((subtotal * Math.round(rate * 100) + 5000) / 10_000)
}

/** Ligne de commande telle que saisie (textes bruts). Quantité vide : article pas commandé cette fois. */
export interface OrderLineDraft {
  requestItemId: string
  description: string
  unitLabel: string
  left: number
  quantity: string
  /** Prix hors taxes pour une unité d'achat. */
  price: string
  rate: string
}

export function isOrdered(l: Pick<OrderLineDraft, 'quantity'>): boolean {
  return l.quantity.trim() !== '' && parseWhole(l.quantity) !== 0
}

export interface Totals {
  subtotal: number
  tax: number
  total: number
}

/** Totaux des lignes complètes, frais de livraison compris. */
export function orderTotals(lines: OrderLineDraft[], deliveryFee: string): Totals {
  let subtotal = 0
  let tax = 0
  for (const l of lines) {
    const q = parseWhole(l.quantity)
    const p = parseWhole(l.price)
    if (!q || p == null) continue
    subtotal += q * p
    tax += taxOf(q * p, parseRate(l.rate) ?? 0)
  }
  return { subtotal, tax, total: subtotal + tax + (parseWhole(deliveryFee) ?? 0) }
}

/** Ce qui manque à une ligne de commande, ou null. Un article laissé sans quantité n'est pas commandé : rien à dire. */
export function orderLineIssue(l: OrderLineDraft): string | null {
  if (!isOrdered(l)) return null
  const qty = parseWhole(l.quantity)
  if (qty == null) return 'la quantité est un nombre entier, sans virgule ni point.'
  if (qty > l.left) return `il reste ${l.left} × ${l.unitLabel} à commander, pas plus.`
  const price = parseWhole(l.price)
  if (price == null || price < 1 || price > 1_000_000_000) return 'donnez le prix hors taxes, en FCFA entiers (sans virgule ni point).'
  if (!l.rate.trim()) return 'indiquez la TVA (0 s’il n’y en a pas).'
  if (parseRate(l.rate) == null) return 'la TVA est un pourcentage de 0 à 100.'
  return null
}

/** Ce que la base refuserait, dit avant l'envoi. Renvoie le premier problème, ou null. */
export function checkOrderLines(lines: OrderLineDraft[], deliveryFee: string): string | null {
  if (!lines.some(isOrdered)) return 'Indiquez la quantité d’au moins un article.'
  for (const l of lines) {
    const issue = orderLineIssue(l)
    if (issue) return `${l.description} : ${issue}`
  }
  const fee = parseWhole(deliveryFee)
  if (deliveryFee.trim() && (fee == null || fee > 1_000_000_000)) return 'Les frais de livraison sont un nombre entier de FCFA (ou laissez vide).'
  if (orderTotals(lines, deliveryFee).total > 100_000_000_000) return 'Le total est trop grand : vérifiez les quantités et les prix.'
  return null
}

/**
 * Pourquoi la base demandera une raison écrite pour ce fournisseur, ou null. La base refait le calcul,
 * en ajoutant ce qui est déjà commandé chez lui.
 */
export function whyReasonNeeded(input: {
  supplierId: string
  total: number
  requestTotal: number
  committed: number
  threshold: number
  quotesRequired: number
  quotes: Quote[]
  today: string
}): string | null {
  const valid = input.quotes.filter((q) => isValidQuote(q, input.today))
  if (Math.max(input.requestTotal, input.committed + input.total) >= input.threshold && valid.length < input.quotesRequired) {
    return `À partir de ${formatFcfa(input.threshold)}, il faut ${input.quotesRequired} devis valables ou une raison écrite. Il y en a ${valid.length}.`
  }
  const quote = valid.find((q) => q.supplier_id === input.supplierId)
  if (valid.length > 0 && !quote) return 'Aucun devis valable de ce fournisseur n’est noté.'
  if (quote && valid.some((q) => q.total_amount < quote.total_amount)) return 'Ce fournisseur n’a pas fait l’offre la moins chère.'
  if (quote && input.total > quote.total_amount) return `La commande dépasse son devis de ${formatFcfa(quote.total_amount)}.`
  return null
}

/** Un bon a été (ou a pu être) remis au fournisseur : il s'imprime, ou son annulation. */
export function isPrintable(o: Pick<PurchaseOrder, 'status' | 'issued_at'>): boolean {
  return ['ISSUED', 'CLOSED'].includes(o.status) || (o.status === 'CANCELLED' && o.issued_at !== null)
}

/** La commande attend-elle encore des articles ? */
export function awaitsDelivery(o: Pick<PurchaseOrder, 'status' | 'delivery' | 'correctable'>): boolean {
  return (o.status === 'ISSUED' || (o.status === 'CLOSED' && o.correctable)) && o.delivery !== 'COMPLETE'
}

export function isLate(o: Pick<PurchaseOrder, 'status' | 'delivery' | 'correctable' | 'expected_on'>, today: string): boolean {
  return o.status === 'ISSUED' && awaitsDelivery(o) && o.expected_on !== null && o.expected_on < today
}

/** Ligne de livraison telle que saisie. */
export interface ReceivedLineDraft {
  received: string
  rejected: string
  rejectReason: string
}

export function checkReceivedLines(items: DeliveryLine[], drafts: Record<string, ReceivedLineDraft>): string | null {
  let any = false
  for (const i of items) {
    const d = drafts[i.order_item_id]
    if (!d) continue
    const received = d.received.trim() ? parseWhole(d.received) : 0
    const rejected = d.rejected.trim() ? parseWhole(d.rejected) : 0
    if (received == null || rejected == null || rejected > 1_000_000) return `${i.description} : les quantités sont des nombres entiers, sans virgule ni point.`
    if (received > i.quantity_left) {
      return `${i.description} : il reste ${i.quantity_left} × ${i.unit_label} à recevoir. Ce qui est livré en trop n’est pas à noter : rendez-le ou prévenez le responsable des achats.`
    }
    if (rejected > 0 && !d.rejectReason.trim()) return `${i.description} : indiquez pourquoi des articles sont refusés.`
    if (received + rejected > 0) any = true
  }
  return any ? null : 'Indiquez ce qui a été livré.'
}

/** « 3 » ou « 3 et 20 unités » : la pharmacie reçoit parfois des boîtes entamées. */
export function inPurchaseUnits(units: number, perUnit: number): string {
  const whole = Math.floor(units / perUnit)
  const rest = units % perUnit
  return rest === 0 ? formatNumber(whole) : `${formatNumber(whole)} et ${formatNumber(rest)} unités`
}
