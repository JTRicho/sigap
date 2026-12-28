import type { Capacity, GeneralSupplierInput, HealthProduct, PurchaseKind, PurchaseOrder, PurchaseRequest } from '../types'

export const OPEN_STATUSES: readonly string[] = ['TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED']
export const EDITABLE_STATUSES: readonly string[] = ['TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED']

/** Texte sans accents ni majuscules, pour chercher. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Garde les séparateurs tapés : « 2,5 » doit être refusé, pas devenir 25. */
export function numberInput(text: string): string {
  return text.replace(/[^0-9 .,]/g, '')
}

/** Nombre entier saisi (espaces tolérés, ni virgule ni point), ou null. */
export function parseWhole(text: string): number | null {
  const t = text.replace(/\s/g, '')
  return /^\d{1,15}$/.test(t) ? Number(t) : null
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Article tel que saisi (textes bruts). */
export interface LineDraft {
  key: string
  productId: string
  /** Fourniture du magasin, ou vide pour un article écrit librement. */
  storeItemId: string
  description: string
  unitLabel: string
  quantity: string
  notes: string
}

/** Total d'une ligne, ou null tant qu'elle n'est pas complète. */
export function lineTotal(line: { quantity: string; price: string }): number | null {
  const q = parseWhole(line.quantity)
  const p = parseWhole(line.price)
  return q == null || p == null ? null : q * p
}

function isPrice(text: string): boolean {
  const price = parseWhole(text)
  return price != null && price >= 1 && price <= 1_000_000_000
}

/** Prix saisis par les achats, dans l'ordre des articles. Renvoie le premier problème, ou null. */
export function checkPrices(items: { description: string }[], prices: string[]): string | null {
  const missing = items.findIndex((_, i) => !isPrice(prices[i] ?? ''))
  if (missing < 0) return null
  return `Article ${missing + 1} (${items[missing].description}) : donnez un prix estimé, en FCFA entiers (sans virgule ni point), même approximatif.`
}

/** Ce qui manque à un article, ou null. `others` : articles avec lesquels il ne doit pas faire double emploi. */
export function lineIssue(kind: PurchaseKind, line: LineDraft, others: LineDraft[], products: Pick<HealthProduct, 'id' | 'name'>[]): string | null {
  if (kind === 'HEALTH') {
    if (!line.productId) return 'choisissez le produit.'
    if (!products.some((p) => p.id === line.productId)) return 'ce produit est suspendu ou retiré, enlevez-le de la demande.'
    if (others.some((o) => o.productId === line.productId)) return 'ce produit figure deux fois, regroupez les quantités.'
  } else if (line.storeItemId) {
    if (others.some((o) => o.storeItemId === line.storeItemId)) return 'cet article figure deux fois, regroupez les quantités.'
  } else if (!line.description.trim()) {
    return 'écrivez l’article demandé.'
  }
  const qty = parseWhole(line.quantity)
  if (qty == null || qty < 1 || qty > 1_000_000) return 'la quantité est un nombre entier de 1 à 1 000 000, sans virgule ni point.'
  return null
}

/** Ce que la base refuserait, dit avant l'envoi. Renvoie le premier problème, ou null. */
export function checkLines(kind: PurchaseKind, lines: LineDraft[], products: Pick<HealthProduct, 'id' | 'name'>[]): string | null {
  if (lines.length === 0) return 'Ajoutez au moins un article.'
  if (lines.length > 100) return 'Une demande contient 100 articles au plus : faites-en deux.'
  for (const [i, l] of lines.entries()) {
    const product = kind === 'HEALTH' ? products.find((p) => p.id === l.productId) : undefined
    const issue = lineIssue(kind, l, lines.slice(0, i), products)
    if (issue) return `Article ${i + 1}${product ? ` (${product.name})` : ''} : ${issue}`
  }
  return null
}

const CAPACITY_TEXT: Record<Capacity, string> = {
  MEDICAL: 'l’avis du médecin-chef', FINANCE: 'l’avis du directeur financier', DIRECTION: 'l’accord du directeur',
}

/** Qui doit se prononcer maintenant : l'avis d'abord, puis le directeur. */
export function awaitingText(r: Pick<PurchaseRequest, 'missing'>): string {
  return CAPACITY_TEXT[r.missing[0] ?? 'DIRECTION']
}

/** Où en est une demande, quand son état seul ne le dit pas. */
export function progressText(r: Pick<PurchaseRequest, 'status' | 'missing'>): string | null {
  // L'avis du médecin-chef ne porte pas sur les prix : il peut venir avant eux.
  if (r.status === 'TO_PRICE') return `attend les prix du responsable des achats${r.missing[0] === 'MEDICAL' ? ' et l’avis du médecin-chef' : ''}`
  return r.status === 'SUBMITTED' ? `attend ${awaitingText(r)}` : null
}

/** Commande qui dépasse le montant approuvé : les finances et la direction, sans ordre. */
export function orderAwaitingText(o: Pick<PurchaseOrder, 'missing'>): string {
  if (o.missing.length > 1) return 'l’accord du directeur financier et celui du directeur'
  return o.missing[0] === 'FINANCE' ? 'l’accord du directeur financier' : 'l’accord du directeur'
}

export function checkSupplier(v: GeneralSupplierInput): string | null {
  if (!v.name.trim()) return 'Écrivez le nom du fournisseur.'
  if (!v.supplierType) return 'Choisissez la catégorie du fournisseur.'
  if (v.suspended && !v.statusReason.trim()) return 'Indiquez pourquoi ce fournisseur est suspendu.'
  if (v.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) return 'Le courriel n’est pas valide.'
  return checkPaymentDays(v.paymentDays)
}

export function checkPaymentDays(text: string): string | null {
  if (!text.trim()) return null
  const days = parseWhole(text)
  return days == null || days > 365 ? 'Le délai de paiement est un nombre entier de 0 à 365 jours (ou laissez vide).' : null
}
