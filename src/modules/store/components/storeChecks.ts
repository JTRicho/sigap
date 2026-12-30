import { parseExpiry } from '@/modules/pharmacy/components/pharmacyChecks'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import type { Counted, DeliveryItem, HandoverLine, ItemInput, LotTracking, Outcome, StoreRequestItemRow } from '../types'

// Ce que la base refuserait, dit avant l'envoi. Chaque contrôle rend le premier problème, ou null.

export function checkLevels(critical: string, maximum: string): string | null {
  const c = parseWhole(critical)
  if (c == null || c > 1_000_000) return 'Indiquez le seuil critique : un nombre entier, ou 0 s’il n’y en a pas.'
  if (!maximum.trim()) return null
  const m = parseWhole(maximum)
  if (m == null || m > 1_000_000) return 'Stock maximum : un nombre entier, ou laissez vide.'
  return m > c ? null : 'Le stock maximum doit dépasser le seuil critique.'
}

export interface RuleDraft { watched: boolean; critical: string; safety: string; minimum: string; maximum: string; leadDays: string; reorder: string; reason: string }

/** Critique ≤ sécurité ≤ minimum < maximum ; un champ vide ne compte pas. `wasWatched` : l'article était surveillé. */
export function checkRule(v: RuleDraft, wasWatched: boolean): string | null {
  const fields = [['Seuil critique', v.critical, 0], ['Stock de sécurité', v.safety, 1], ['Stock minimum', v.minimum, 1], ['Stock maximum', v.maximum, 1], ['Quantité à commander', v.reorder, 1]] as const
  for (const [label, text, least] of fields) {
    const n = parseWhole(text)
    if (text.trim() && (n == null || n < least || n > 1_000_000)) return `${label} : un nombre entier${least ? ' à partir de 1' : ''}, ou laissez vide.`
  }
  const lead = parseWhole(v.leadDays)
  if (v.leadDays.trim() && (lead == null || lead < 1 || lead > 365)) return 'Délai de livraison : de 1 à 365 jours, ou laissez vide.'
  const [critical, safety, minimum, maximum] = [v.critical, v.safety, v.minimum, v.maximum].map((t) => parseWhole(t) ?? 0)
  if (safety && safety < critical) return 'Le stock de sécurité ne peut pas être sous le seuil critique.'
  if (minimum && minimum < Math.max(critical, safety)) return 'Le stock minimum ne peut pas être sous le seuil critique ni sous le stock de sécurité.'
  if (maximum && maximum <= Math.max(critical, safety, minimum)) return 'Le stock maximum doit dépasser tous les autres seuils.'
  if (wasWatched && !v.watched && !v.reason.trim()) return 'Indiquez pourquoi cet article n’est plus surveillé.'
  return null
}

/** Numéro de lot et péremption, selon ce qui est réglé pour l'article. */
function lotIssue(line: { batchNumber: string; expiry: string }, tracking: LotTracking, today: string, expired: string): string | null {
  const batch = tracking !== 'NONE' && line.batchNumber.trim()
  if (tracking === 'REQUIRED' && !batch) return 'indiquez le numéro de lot écrit sur la boîte.'
  if (!batch && !line.expiry.trim()) return null
  const expiry = parseExpiry(line.expiry)
  if (!expiry) return 'indiquez la péremption, par exemple 03/2028.'
  return expiry < today ? expired : null
}

export function checkItem(v: Pick<ItemInput, 'name' | 'categoryId' | 'unitLabel' | 'purchaseUnit' | 'withdrawn' | 'statusReason'>, perPack: string): string | null {
  if (!v.name.trim()) return 'Indiquez le nom de l’article.'
  if (!v.categoryId) return 'Choisissez la catégorie.'
  if (!v.unitLabel.trim()) return 'Choisissez l’unité dans laquelle le stock se compte (pièce, ramette, flacon…).'
  const n = parseWhole(perPack)
  if (v.purchaseUnit.trim() && (n == null || n < 1 || n > 100_000)) return 'Indiquez combien d’unités contient le conditionnement d’achat.'
  if (v.withdrawn && !v.statusReason.trim()) return 'Indiquez pourquoi cet article est retiré.'
  return null
}

export interface ReceiptLineDraft {
  key: string
  itemId: string
  batchNumber: string
  expiry: string
  quantity: string
  /** Conditionnement compté, avec le contenu vu au moment du choix ; null : l'unité de l'article. */
  counted: Counted | null
  cost: string
  /** Absent : l'emplacement principal de l'article ; vide : à ranger plus tard. */
  locationId?: string
}

export interface ReceiptItem {
  item_id: string
  name: string
  lot_tracking: LotTracking
}

export function receiptLineIssue(line: ReceiptLineDraft, items: ReceiptItem[], today: string): string | null {
  const item = items.find((i) => i.item_id === line.itemId)
  if (!item) return 'choisissez l’article.'
  const lot = lotIssue(line, item.lot_tracking, today, 'cet article est périmé, il n’entre pas en stock.')
  if (lot) return lot
  const quantity = parseWhole(line.quantity)
  if (!quantity) return 'indiquez la quantité reçue.'
  if (line.cost.trim() && parseWhole(line.cost) == null) return 'le coût est un nombre entier de FCFA.'
  return null
}

/** Lot d'un article livré, tel que saisi. Un article arrive parfois en plusieurs lots : une ligne par lot. */
export interface DeliveryLineDraft {
  key: string
  orderItemId: string
  batchNumber: string
  expiry: string
  quantity: string
  inPacks: boolean
  /** En unités de la commande, comme le reste de la ligne. */
  rejected: string
  rejectReason: string
  /** Absent : l'emplacement principal de l'article ; vide : à ranger plus tard. */
  locationId?: string
}

/** Quantité reçue en unités de stock, ou null si elle n'est pas lisible. */
export function deliveryUnits(line: Pick<DeliveryLineDraft, 'quantity' | 'inPacks'>, item: Pick<DeliveryItem, 'units_per_unit'>): number | null {
  const quantity = parseWhole(line.quantity)
  return quantity == null ? null : line.inPacks ? quantity * item.units_per_unit : quantity
}

/** « 3 cartons », ou « 260 gants » quand il reste une boîte entamée. */
export function unitsText(units: number, item: Pick<DeliveryItem, 'units_per_unit' | 'unit_label' | 'stock_unit' | 'packaging_changed'>): string {
  return units % item.units_per_unit === 0 && !item.packaging_changed ? formatQty(units / item.units_per_unit, item.unit_label) : formatQty(units, item.stock_unit ?? 'unité')
}

export function deliveryLineIssue(line: DeliveryLineDraft, lines: DeliveryLineDraft[], item: DeliveryItem, today: string): string | null {
  const refusedOnly = !line.quantity.trim() && (parseWhole(line.rejected) ?? 0) > 0
  const units = refusedOnly ? 0 : deliveryUnits(line, item)
  if (units == null) return 'comptez ce qui est livré, et écrivez 0 si rien n’arrive.'
  const rejected = line.rejected.trim() ? parseWhole(line.rejected) : 0
  if (rejected == null) return 'la quantité refusée est un nombre entier.'
  if (rejected > 0 && !line.rejectReason.trim()) return 'indiquez pourquoi des articles sont refusés.'
  const same = lines.filter((l) => l.orderItemId === line.orderItemId)
  const refused = same.reduce((sum, l) => sum + (parseWhole(l.rejected) ?? 0), 0)
  if (refused > item.quantity_ordered) return `${formatQty(refused, item.unit_label)} en refus pour ${formatQty(item.quantity_ordered, item.unit_label)} au bon de commande : vérifiez le nombre.`
  if (same.reduce((sum, l) => sum + (deliveryUnits(l, item) ?? 0), 0) > item.units_left) {
    return `${same.length > 1 ? 'tous lots ensemble, ' : ''}il reste ${unitsText(item.units_left, item)} à recevoir. Rendez ce qui est en trop. Des unités gratuites se notent à part, dans « Entrées », une fois la commande reçue, en ajoutant « gratuit » au numéro du bon de livraison.`
  }
  if (units === 0 || !item.store_item_id) return null
  return lotIssue(line, item.lot_tracking ?? 'NONE', today, 'cet article est périmé : ne le recevez pas, notez-le comme refusé.')
}

export interface RequestLineDraft {
  key: string
  itemId: string
  /** Article qui n'est pas au magasin : il est décrit au lieu d'être choisi. */
  free: boolean
  description: string
  unitLabel: string
  /** Unité de distribution comptée, avec le contenu vu au moment du choix ; null : l'unité de l'article. */
  counted: Counted | null
  quantity: string
  note: string
}

export function requestLineIssue(line: RequestLineDraft, others: RequestLineDraft[], items: { item_id: string }[]): string | null {
  if (line.free ? !line.description.trim() : !items.some((i) => i.item_id === line.itemId)) {
    return line.free ? 'écrivez l’article dont vous avez besoin.' : 'choisissez l’article.'
  }
  if (!line.free && others.some((o) => !o.free && o.itemId === line.itemId)) return 'cet article figure déjà dans la demande.'
  const quantity = parseWhole(line.quantity)
  if (!quantity || quantity > 100_000) return 'indiquez la quantité.'
  return null
}

const left = (i: StoreRequestItemRow) => i.quantity_requested - i.quantity_served

/** Quantités à remettre, saisies ligne par ligne (vide ou 0 : rien pour cette ligne). */
export function checkServe(items: StoreRequestItemRow[], values: Record<string, string>, available: Map<string, number>): string | null {
  let some = false
  for (const i of items) {
    const text = (values[i.id] ?? '').trim()
    const quantity = text ? parseWhole(text) : 0
    if (quantity == null) return `${i.description} : la quantité est un nombre entier.`
    if (quantity > left(i)) return `${i.description} : il reste ${formatQty(left(i), i.unit_label)} à remettre.`
    if (i.item_id && quantity > (available.get(i.item_id) ?? 0)) return `${i.description} : il y a ${formatQty(available.get(i.item_id) ?? 0, i.unit_label)} au magasin.`
    if (quantity > 0) some = true
  }
  return some ? null : 'Indiquez au moins une quantité remise.'
}

export const OUTCOMES: { value: Outcome; label: string }[] = [
  { value: 'DAMAGED', label: 'Abîmé (noté en casse)' },
  { value: 'MISSING', label: 'Manquant (noté en perte)' },
  { value: 'RETURNED', label: 'En bon état, rendu' },
]

export interface TransferDraft { accepted: string; outcome: Outcome | ''; reason: string; quarantine: boolean }

export function checkTransfer(lines: HandoverLine[], drafts: Record<string, TransferDraft>): string | null {
  for (const l of lines) {
    const d = drafts[l.movement_id]
    const accepted = d ? parseWhole(d.accepted) : null
    if (accepted == null || accepted > l.quantity) return `${l.name}, lot ${l.batch_number} : indiquez la quantité acceptée, de 0 à ${formatQty(l.quantity, l.unit_label)}.`
    if (accepted > 0 && !l.usable) return `${l.name}, lot ${l.batch_number} : ce lot est bloqué, rappelé ou périmé, refusez-le (0 accepté).`
    if (accepted < l.quantity && !d.outcome) return `${l.name}, lot ${l.batch_number} : dites ce qu’il en est du reste (abîmé, manquant, rendu).`
    if (accepted < l.quantity && !d.reason.trim()) return `${l.name}, lot ${l.batch_number} : expliquez en quelques mots pourquoi une partie est refusée.`
  }
  return null
}
