import type { Capacity, GeneralSupplierInput, HealthProduct, PurchaseKind, PurchaseRequest } from '../types'

export const OPEN_STATUSES: readonly string[] = ['SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED']
export const EDITABLE_STATUSES: readonly string[] = ['SUBMITTED', 'CHANGES_REQUESTED']

/** Texte sans accents ni majuscules, pour chercher. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Nombre entier saisi (espaces tolérés), ou null. */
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

/** Ce que la base refuserait, dit avant l'envoi. Renvoie le premier problème, ou null. */
export function checkLines(kind: PurchaseKind, lines: LineDraft[], products: Pick<HealthProduct, 'id' | 'name'>[]): string | null {
  if (lines.length === 0) return 'Ajoutez au moins un article.'
  if (lines.length > 100) return 'Une demande contient 100 articles au plus : faites-en deux.'
  const seen = new Set<string>()
  for (const [i, l] of lines.entries()) {
    let label = `Article ${i + 1}`
    if (kind === 'HEALTH') {
      if (!l.productId) return `${label} : choisissez le produit.`
      const product = products.find((p) => p.id === l.productId)
      if (!product) return `${label} : ce produit est suspendu ou retiré, enlevez-le de la demande.`
      label = `${label} (${product.name})`
      if (seen.has(l.productId)) return `${label} : ce produit figure deux fois, regroupez les quantités.`
      seen.add(l.productId)
    } else if (!l.description.trim()) {
      return `${label} : écrivez ce qu’il faut acheter.`
    }
    const qty = parseWhole(l.quantity)
    if (qty == null || qty < 1 || qty > 1_000_000) return `${label} : la quantité est un nombre entier de 1 à 1 000 000.`
    const price = parseWhole(l.price)
    if (price == null || price < 1 || price > 1_000_000_000) return `${label} : donnez un prix estimé, en FCFA, même approximatif.`
  }
  return null
}

type Decidable = Pick<PurchaseRequest, 'status' | 'round' | 'estimated_total' | 'approval_threshold' | 'approvals' | 'requested_by' | 'created_by'>

export function needsBoth(r: Pick<PurchaseRequest, 'estimated_total' | 'approval_threshold'>): boolean {
  return r.estimated_total >= r.approval_threshold
}

/** Accords donnés à la version actuelle de la demande (une modification les annule). */
function given(r: Decidable) {
  return r.approvals.filter((a) => a.purchase_order_id === null && a.round === r.round && a.decision === 'APPROVED')
}

/**
 * Accords encore attendus. Sous le seuil, un seul des deux suffit ; à partir du seuil, les deux.
 * (La demande du directeur lui-même vaut accord de la direction : la base en tient compte.)
 */
export function missingCapacities(r: Decidable): Capacity[] {
  const got = given(r)
  if (!needsBoth(r)) return got.length > 0 ? [] : ['FINANCE', 'DIRECTION']
  return (['FINANCE', 'DIRECTION'] as const).filter((c) => !got.some((a) => a.capacity === c))
}

export interface Decider {
  userId: string
  finance: boolean
  direction: boolean
}

/** La personne peut-elle décider maintenant ? Confort d'affichage : la base refait le contrôle. */
export function canDecide(r: Decidable, me: Decider): boolean {
  if (r.requested_by === me.userId || r.created_by === me.userId) return false
  if (r.status === 'CHANGES_REQUESTED') return me.finance || me.direction
  if (r.status !== 'SUBMITTED' || given(r).some((a) => a.decided_by === me.userId)) return false
  const missing = missingCapacities(r)
  return (me.finance && missing.includes('FINANCE')) || (me.direction && missing.includes('DIRECTION'))
}

/** Qui doit encore se prononcer, en une phrase. */
export function awaitingText(r: Decidable): string {
  if (!needsBoth(r)) return 'l’accord du directeur financier ou du directeur'
  const missing = missingCapacities(r)
  if (missing.length === 2) return 'l’accord du directeur financier et celui du directeur'
  return missing[0] === 'FINANCE' ? 'l’accord du directeur financier' : 'l’accord du directeur'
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
  return days == null || days > 365 ? 'Le délai de paiement va de 0 à 365 jours (ou laissez vide).' : null
}
