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
  description: string
  unitLabel: string
  quantity: string
  price: string
  notes: string
}

/** Total d'une ligne, ou null tant qu'elle n'est pas complète. */
export function lineTotal(line: Pick<LineDraft, 'quantity' | 'price'>): number | null {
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
  } else if (!line.description.trim()) {
    return 'écrivez le matériel ou l’équipement demandé.'
  }
  const qty = parseWhole(line.quantity)
  if (qty == null || qty < 1 || qty > 1_000_000) return 'la quantité est un nombre entier de 1 à 1 000 000, sans virgule ni point.'
  if (kind === 'HEALTH' && !isPrice(line.price)) return 'donnez un prix estimé, en FCFA entiers (sans virgule ni point), même approximatif.'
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

type Decidable = Pick<PurchaseRequest, 'status' | 'round' | 'estimated_total' | 'approval_threshold' | 'approvals' | 'missing'
  | 'requested_by' | 'created_by' | 'priced_by' | 'pricers'>

/** Montant à partir duquel les finances ET la direction s'engagent. */
export function needsBoth(r: Pick<PurchaseRequest, 'estimated_total' | 'approval_threshold'>): boolean {
  return r.estimated_total >= r.approval_threshold
}

export interface Decider {
  userId: string
  finance: boolean
  direction: boolean
}

/** Qualité au titre de laquelle la personne validerait, parmi les accords attendus. */
function capacityOf(r: Pick<PurchaseRequest, 'missing'>, me: Decider): Capacity | null {
  if (me.finance && r.missing.includes('FINANCE')) return 'FINANCE'
  return me.direction && r.missing.includes('DIRECTION') ? 'DIRECTION' : null
}

/** Le directeur accepte le montant que les achats ont fixé pour sa propre demande, à partir du seuil ; les finances valident aussi. */
export function acceptsOwnAmount(r: Omit<Decidable, 'created_by'>, me: Decider): boolean {
  return r.requested_by === me.userId && me.direction && r.priced_by !== null && r.status === 'SUBMITTED' && needsBoth(r) && r.missing.includes('DIRECTION')
}

/** La personne peut-elle décider maintenant ? Confort d'affichage : la base refait le contrôle. */
export function canDecide(r: Decidable, me: Decider): boolean {
  if (r.pricers.includes(me.userId)) return false
  if (acceptsOwnAmount(r, me)) return !r.approvals.some((a) => a.purchase_order_id === null && a.round === r.round && a.decision === 'APPROVED' && a.decided_by === me.userId)
  if (r.requested_by === me.userId || r.created_by === me.userId) return false
  // Renvoyée ou sans prix : elle peut déjà être refusée.
  if (r.status === 'CHANGES_REQUESTED' || r.status === 'TO_PRICE') return me.finance || me.direction
  const already = r.approvals.some((a) => a.purchase_order_id === null && a.round === r.round && a.decision === 'APPROVED' && a.decided_by === me.userId)
  return r.status === 'SUBMITTED' && !already && capacityOf(r, me) !== null
}

const CAPACITY_TEXT: Record<Capacity, string> = { FINANCE: 'l’accord du directeur financier', DIRECTION: 'l’accord du directeur' }

/** Accord qui resterait à obtenir après celui de cette personne, ou null si le sien suffit. */
export function stillNeededAfter(r: Pick<PurchaseRequest, 'missing' | 'estimated_total' | 'approval_threshold'>, me: Decider): string | null {
  if (!needsBoth(r)) return null
  const left = r.missing.filter((c) => c !== capacityOf(r, me))
  return left.length > 0 ? CAPACITY_TEXT[left[0]] : null
}

/** Qui doit encore se prononcer, en une phrase. */
export function awaitingText(r: Pick<PurchaseRequest, 'missing' | 'estimated_total' | 'approval_threshold'>): string {
  if (r.missing.length === 1) return CAPACITY_TEXT[r.missing[0]]
  return needsBoth(r) ? 'l’accord du directeur financier et celui du directeur' : 'l’accord du directeur financier ou du directeur'
}

/** Même phrase pour une commande qui dépasse le montant validé. */
export function orderAwaitingText(o: Pick<PurchaseOrder, 'missing' | 'approval_amount' | 'approval_threshold'>): string {
  return awaitingText({ missing: o.missing, estimated_total: o.approval_amount ?? 0, approval_threshold: o.approval_threshold })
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
