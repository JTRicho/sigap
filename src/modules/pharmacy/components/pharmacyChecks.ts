import { formatQty } from './pharmacyDisplay'
import type { AvailabilityRow, BatchRow, ProductInput, RequestItem, SupplierInput } from '../types'

/** Ce que la base refuserait, dit avant l'envoi. */
export function checkProduct(v: ProductInput): string | null {
  if (!/^[A-Z][A-Z0-9_-]{0,29}$/.test(v.code.trim().toUpperCase())) {
    return 'Code : commence par une lettre ; lettres, chiffres, tiret ou tiret bas (30 caractères au plus).'
  }
  if (!v.name.trim()) return 'Indiquez la désignation du produit.'
  if (!v.dispensingUnit.trim()) return 'Indiquez l’unité de délivrance (comprimé, ampoule, flacon…).'
  if (!Number.isInteger(v.unitsPerPurchaseUnit) || v.unitsPerPurchaseUnit < 1 || v.unitsPerPurchaseUnit > 100000) {
    return 'Nombre d’unités par conditionnement d’achat : entre 1 et 100 000.'
  }
  if (v.unitsPerPurchaseUnit > 1 && !v.purchaseUnit.trim()) return 'Précisez le conditionnement d’achat (boîte, carton…).'
  if (!Number.isInteger(v.minimumStock) || v.minimumStock < 0 || v.minimumStock > 1000000) {
    return 'Stock minimum : un nombre entier entre 0 et 1 000 000.'
  }
  if (v.maximumStock != null && (!Number.isInteger(v.maximumStock) || v.maximumStock > 1000000 || v.maximumStock < Math.max(1, v.minimumStock))) {
    return 'Stock maximum : au moins 1 et au moins égal au stock minimum (1 000 000 au plus), ou laissez vide.'
  }
  if (v.status !== 'ACTIVE' && !v.statusReason.trim()) return 'Indiquez pourquoi ce produit est suspendu ou retiré.'
  return null
}

/** Ce que la base refuserait, dit avant l'envoi. */
export function checkSupplier(v: SupplierInput): string | null {
  if (!v.name.trim()) return 'Indiquez la raison sociale du fournisseur.'
  if (v.status === 'SUSPENDED' && !v.statusReason.trim()) return 'Indiquez pourquoi ce fournisseur est suspendu.'
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return 'Courriel invalide.'
  return null
}

/** Agrément donné par le médecin-chef : numéro et date de fin encore valable. */
export function checkApproval(reference: string, expiresOn: string, today: string): string | null {
  if (!reference.trim()) return 'Indiquez le numéro d’agrément ou d’autorisation du fournisseur.'
  if (!expiresOn) return 'Indiquez jusqu’à quand l’agrément est valable.'
  if (expiresOn < today) return 'Cet agrément a expiré : il ne permet pas d’agréer ce fournisseur.'
  return null
}

function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}

function lastDayOfMonth(y: number, m: number): string | null {
  if (m < 1 || m > 12) return null
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

/**
 * Date de péremption lue comme la base : « 31/03/2028 », « 03/2028 » (= dernier jour du mois),
 * ou AAAA-MM-JJ / AAAA-MM. Renvoie AAAA-MM-JJ, ou null si illisible.
 */
export function parseExpiry(text: string): string | null {
  const v = text.trim()
  let m: RegExpMatchArray | null
  if ((m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return isoDate(+m[1], +m[2], +m[3])
  if ((m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) return isoDate(+m[3], +m[2], +m[1])
  if ((m = v.match(/^(\d{4})-(\d{2})$/))) return lastDayOfMonth(+m[1], +m[2])
  if ((m = v.match(/^(\d{2})\/(\d{4})$/))) return lastDayOfMonth(+m[2], +m[1])
  return null
}

/** Date de fabrication : jour précis, ou mois (= PREMIER jour du mois). */
export function parseManufacturing(text: string): string | null {
  const v = text.trim()
  let m: RegExpMatchArray | null
  if ((m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return isoDate(+m[1], +m[2], +m[3])
  if ((m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) return isoDate(+m[3], +m[2], +m[1])
  if ((m = v.match(/^(\d{4})-(\d{2})$/))) return isoDate(+m[1], +m[2], 1)
  if ((m = v.match(/^(\d{2})\/(\d{4})$/))) return isoDate(+m[2], +m[1], 1)
  return null
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Ligne de réception telle que saisie (textes bruts). */
export interface ReceiptLineDraft {
  key: string
  productId: string
  batchNumber: string
  expiry: string
  manufactured: string
  quantity: string
  inPacks: boolean
  cost: string
  quarantine: boolean
}

export interface ReceiptProduct {
  id: string
  name: string
  status: string
  units_per_purchase_unit: number
}

/** Lot déjà connu dans l'établissement pour ce produit et ce numéro (null si nouveau ou vidé par une annulation). */
export function existingBatch(batches: BatchRow[], productId: string, batchNumber: string): BatchRow | null {
  const n = batchNumber.trim().toUpperCase()
  if (!productId || !n) return null
  const b = batches.find((x) => x.product_id === productId && x.batch_number === n)
  // Lot vidé par l'annulation de sa réception : la base le fait repartir de zéro.
  return b && !(b.quantity_received === 0 && b.quantity_available === 0) ? b : null
}

/** Nombre entier saisi (espaces tolérés), ou null. */
export function parseWhole(text: string): number | null {
  const t = text.replace(/\s/g, '')
  return /^\d+$/.test(t) ? Number(t) : null
}

/** Ce qui manque à une ligne de réception, ou null. `others` : lignes avec lesquelles elle ne doit pas faire double emploi. */
export function receiptLineIssue(
  l: ReceiptLineDraft, others: ReceiptLineDraft[], products: ReceiptProduct[], receivedOn: string, today: string, batches: BatchRow[] = [],
): string | null {
  const product = products.find((p) => p.id === l.productId)
  if (!product) return 'choisissez le produit.'
  if (product.status !== 'ACTIVE') return 'ce produit n’est plus actif, il ne se reçoit plus.'
  const batch = l.batchNumber.trim().toUpperCase()
  if (!batch || batch.length > 50) return 'numéro de lot obligatoire (50 caractères au plus).'
  const expiry = parseExpiry(l.expiry)
  if (!expiry) return 'date de péremption au format 31/03/2028 ou 03/2028.'
  if (expiry < today) return `le lot ${batch} est périmé, il n’entre pas en stock.`
  if (expiry > addDays(today, 3653)) return 'date de péremption invraisemblable (plus de 10 ans).'
  let mfg: string | null = null
  if (l.manufactured.trim()) {
    mfg = parseManufacturing(l.manufactured)
    if (!mfg) return 'date de fabrication au format 15/03/2026 ou 03/2026 (ou laissez vide).'
    if (mfg > receivedOn || mfg >= expiry) return 'la date de fabrication doit précéder la réception et la péremption.'
  }
  const known = existingBatch(batches, product.id, batch)
  if (known) {
    const shown = known.expiry_date.split('-').reverse().join('/')
    if (known.expiry_date !== expiry) return `le lot ${batch} est déjà en stock avec la péremption du ${shown}. Vérifiez la date.`
    if (known.status === 'RECALLED' || known.status === 'DAMAGED') {
      return `le lot ${batch} est ${known.status === 'RECALLED' ? 'rappelé' : 'détérioré'}, il ne se reçoit plus.`
    }
    if (l.quarantine && known.status !== 'QUARANTINE') {
      return `le lot ${batch} est déjà en stock et utilisable ; pour le contrôler, mettez d’abord tout le lot en quarantaine (fiche du produit).`
    }
    if (mfg && known.manufactured_on && known.manufactured_on !== mfg) {
      return `le lot ${batch} est déjà en stock avec une autre date de fabrication (${known.manufactured_on.split('-').reverse().join('/')}).`
    }
  }
  const qty = parseWhole(l.quantity)
  const units = qty == null ? null : (l.inPacks ? qty * product.units_per_purchase_unit : qty)
  if (units == null || units < 1 || units > 1000000) return 'quantité reçue, un nombre entier (1 000 000 unités au plus).'
  if (l.cost.trim()) {
    const cost = parseWhole(l.cost)
    const perUnit = cost == null ? null : (l.inPacks ? cost / product.units_per_purchase_unit : cost)
    if (perUnit == null || perUnit > 100000000) return 'coût d’achat en FCFA, nombre entier (ou laissez vide).'
  }
  if (others.some((o) => o.productId === product.id && o.batchNumber.trim().toUpperCase() === batch)) return `le lot ${batch} figure deux fois, regroupez les quantités.`
  return null
}

/**
 * Ce que la base refuserait, dit avant l'envoi, ligne par ligne. `today` = date du jour (AAAA-MM-JJ).
 * Renvoie le premier problème, ou null.
 */
export function checkReceiptLines(
  lines: ReceiptLineDraft[], products: ReceiptProduct[], receivedOn: string, today: string, batches: BatchRow[] = [],
): string | null {
  if (lines.length === 0) return 'Ajoutez au moins un produit reçu.'
  if (lines.length > 100) return 'Une réception ne peut pas dépasser 100 lignes : faites-en deux.'
  for (const [i, l] of lines.entries()) {
    const product = products.find((p) => p.id === l.productId)
    const issue = receiptLineIssue(l, lines.slice(0, i), products, receivedOn, today, batches)
    if (issue) return `Ligne ${i + 1}${product ? ` (${product.name})` : ''} : ${issue}`
  }
  return null
}

/** Produit demandé tel que saisi (textes bruts). */
export interface RequestLineDraft {
  key: string
  productId: string
  quantity: string
  note: string
}

/** Ce qui manque à une ligne, ou null. `others` : lignes avec lesquelles elle ne doit pas faire double emploi. */
export function requestLineIssue(line: RequestLineDraft, others: RequestLineDraft[], products: AvailabilityRow[]): string | null {
  const p = products.find((x) => x.product_id === line.productId)
  if (!p) return line.productId ? 'ce produit n’est plus disponible à la demande, retirez-le.' : 'choisissez le produit.'
  const q = parseWhole(line.quantity)
  if (q == null || q < 1 || q > 100000) return `quantité demandée entre 1 et 100 000 (unité : ${p.dispensing_unit}).`
  if (line.note.length > 300) return 'remarque de 300 caractères au plus.'
  if (others.some((o) => o.productId === line.productId)) return 'ce produit figure deux fois, regroupez les quantités.'
  return null
}

/** Ce que la base refuserait, dit avant l'envoi. */
export function checkRequestLines(lines: RequestLineDraft[], products: AvailabilityRow[]): string | null {
  if (lines.length === 0) return 'Ajoutez au moins un produit à la demande.'
  if (lines.length > 50) return 'Une demande ne peut pas dépasser 50 produits : faites-en deux.'
  for (const [i, l] of lines.entries()) {
    const p = products.find((x) => x.product_id === l.productId)
    const issue = requestLineIssue(l, lines.slice(0, i), products)
    if (issue) return `Ligne ${i + 1}${p ? ` (${p.name})` : ''} : ${issue}`
  }
  return null
}


/** États où le demandeur peut encore modifier sa demande (comme update_pharmacy_request). */
export const EDITABLE_REQUEST_STATUSES: readonly string[] = ['SUBMITTED', 'CHANGES_REQUESTED']

/** Ligne de l'examen du pharmacien, telle que saisie. */
export interface ReviewLineDraft {
  itemId: string
  quantity: string
  /** Sans quantité : refusé ou rupture. */
  zeroAs: 'REFUSED' | 'UNAVAILABLE'
  note: string
}

/**
 * Ce que review_pharmacy_request refuserait (validation), dit avant l'envoi : quantité entre 0 et
 * la demande, pas plus que le disponible, motif si on n'autorise pas tout, au moins un produit.
 * `available` = quantité disponible par produit (null si inconnue).
 */
export function checkReviewLines(
  lines: ReviewLineDraft[],
  items: RequestItem[],
  available: (productId: string) => number | null,
): string | null {
  let granted = 0
  let unavailable = 0
  for (const item of items) {
    const line = lines.find((l) => l.itemId === item.id)
    const label = `Ligne ${item.line_no} (${item.product_name})`
    const qty = line ? parseWhole(line.quantity) : null
    if (!line || qty == null || qty > item.quantity_requested) {
      return `${label} : quantité autorisée entre 0 et ${item.quantity_requested} (la quantité demandée).`
    }
    const free = available(item.product_id)
    if (qty > 0 && free == null) return `${label} : ce produit est suspendu ou retiré, il ne peut pas être autorisé.`
    if (qty > 0 && free != null && qty > free) {
      return `${label} : il n’en reste que ${formatQty(Math.max(free, 0), item.dispensing_unit ?? '')} de disponible.`
    }
    if (qty < item.quantity_requested && !line.note.trim()) {
      return `${label} : indiquez pourquoi vous n’autorisez pas toute la quantité (le demandeur le verra).`
    }
    if (line.note.trim().length > 300) return `${label} : motif de 300 caractères au plus.`
    if (qty > 0) granted += 1
    else if (line.zeroAs === 'UNAVAILABLE') unavailable += 1
  }
  if (granted === 0 && unavailable === 0) return 'Aucun produit autorisé : refusez plutôt la demande, avec un motif.'
  return null
}

/** Ce que serve_pharmacy_request refuserait, dit avant l'envoi. */
export function checkServeLines(
  lines: { itemId: string; quantity: string }[],
  items: RequestItem[],
  receiverId: string,
): string | null {
  if (!receiverId) return 'Choisissez la personne du service qui reçoit les produits.'
  let count = 0
  for (const item of items) {
    const left = (item.quantity_authorized ?? 0) - item.quantity_served
    if (left <= 0) continue
    const line = lines.find((l) => l.itemId === item.id)
    const raw = line?.quantity.trim() ?? ''
    if (raw === '' || raw === '0') continue
    const qty = parseWhole(raw)
    if (qty == null || qty < 1 || qty > left) {
      return `Ligne ${item.line_no} (${item.product_name}) : quantité remise entre 0 et ${formatQty(left, item.dispensing_unit ?? '')} (reste autorisé ; vide ou 0 pour ne rien remettre maintenant).`
    }
    count += 1
  }
  if (count === 0) return 'Indiquez au moins un produit remis.'
  return null
}


// ---------------------------------------------------------------------------
// Inventaire
// ---------------------------------------------------------------------------

/** Saisie d'un comptage (texte tel que tapé). */
export interface CountDraft {
  quantity: string
  category: string
  reason: string
}

/** Natures d'écart possibles selon le sens : un excédent n'est pas une perte, un manquant pas un excédent. */
export const SHORTAGE_CATEGORIES = ['COUNT_ERROR', 'RECORDING_ERROR', 'LOSS', 'BREAKAGE', 'EXPIRED', 'THEFT_SUSPECTED', 'UNEXPLAINED']
export const SURPLUS_CATEGORIES = ['SURPLUS', 'COUNT_ERROR', 'RECORDING_ERROR', 'UNEXPLAINED']

export function varianceCategories(difference: number): string[] {
  return difference > 0 ? SURPLUS_CATEGORIES : difference < 0 ? SHORTAGE_CATEGORIES : []
}

/**
 * Ce que la base refuserait, dit avant l'envoi. `theoretical` = stock actuel du lot (la base le
 * relève à nouveau à l'enregistrement).
 */
export function checkCountDraft(label: string, draft: CountDraft, theoretical: number): string | null {
  const qty = parseWhole(draft.quantity)
  if (qty == null || qty > 1_000_000) return `${label} : quantité comptée en chiffres, 0 si le lot est introuvable.`
  const difference = qty - theoretical
  if (difference === 0) return null
  if (!draft.category || !varianceCategories(difference).includes(draft.category)) return `${label} : choisissez la nature de l’écart.`
  if (!draft.reason.trim()) return `${label} : expliquez l’écart en quelques mots.`
  return null
}
