import type { Capacity, InvoiceIssue, SupplierInvoice } from '../types'
import { parseRate, taxOf } from './orderChecks'
import { parseWhole } from './purchasingChecks'
import { formatFcfa } from './purchasingDisplay'

/** Écart toléré entre le total imprimé et la somme des lignes (arrondis du fournisseur), comme la base. */
export const ROUNDING_LIMIT = 10

/** Ligne de facture telle que saisie. `orderItemId` vide : ligne libre. */
export interface InvoiceLineDraft {
  key: string
  orderItemId: string
  description: string
  unitLabel: string
  quantity: string
  price: string
  rate: string
}

/** Article de la commande laissé vide : pas sur cette facture. */
export function isInvoiced(l: InvoiceLineDraft): boolean {
  return l.orderItemId === '' || (l.quantity.trim() !== '' && parseWhole(l.quantity) !== 0)
}

export function invoiceSum(lines: InvoiceLineDraft[], fee: string, aib: string): { subtotal: number; tax: number; sum: number } {
  let subtotal = 0
  let tax = 0
  for (const l of lines) {
    const q = parseWhole(l.quantity)
    const p = parseWhole(l.price)
    if (!q || p == null) continue
    subtotal += q * p
    tax += taxOf(q * p, parseRate(l.rate) ?? 0)
  }
  return { subtotal, tax, sum: subtotal + tax + (parseWhole(fee) ?? 0) + (parseWhole(aib) ?? 0) }
}

/** Ce que la base refuserait, dit avant l'envoi. Renvoie le premier problème, ou null. */
export function checkInvoice(v: {
  supplierId: string
  reference: string
  invoiceDate: string
  dueDate: string
  withOrder: boolean
  subject: string
  lines: InvoiceLineDraft[]
  fee: string
  aib: string
  total: string
  today: string
}): string | null {
  if (!v.supplierId) return 'Choisissez le fournisseur.'
  if (!/[A-Za-z0-9]/.test(v.reference)) return 'Recopiez le numéro écrit sur la facture du fournisseur.'
  if (!v.invoiceDate || v.invoiceDate > v.today) return 'Indiquez la date écrite sur la facture, au plus tard aujourd’hui.'
  if (!v.dueDate || v.dueDate < v.invoiceDate) return 'La date limite de paiement ne peut pas précéder la date de la facture.'
  if (!v.withOrder && !v.subject.trim()) return 'Écrivez ce que paie cette facture.'
  const lines = v.lines.filter(isInvoiced)
  if (lines.length === 0) return 'Indiquez la quantité facturée d’au moins un article.'
  if (lines.length > 100) return 'Une facture contient 100 lignes au plus.'
  for (const [i, l] of lines.entries()) {
    const name = l.description.trim()
    if (!name) return `Ligne ${i + 1} : écrivez ce qui est facturé.`
    const q = parseWhole(l.quantity)
    if (q == null || q < 1 || q > 1_000_000) return `${name} : la quantité est un nombre entier, sans virgule ni point.`
    const p = parseWhole(l.price)
    if (p == null || p < 1 || p > 100_000_000_000) return `${name} : donnez le montant hors taxes, en FCFA entiers (sans virgule ni point).`
    if (!l.rate.trim()) return `${name} : indiquez la TVA (0 s’il n’y en a pas).`
    if (parseRate(l.rate) == null) return `${name} : la TVA est un pourcentage de 0 à 100.`
  }
  for (const [label, text] of [['Les frais de livraison', v.fee], ['L’AIB', v.aib]] as const) {
    const n = parseWhole(text)
    if (text.trim() && (n == null || n > 1_000_000_000)) return `${label} : un nombre entier de FCFA, ou laissez vide.`
  }
  const total = parseWhole(v.total)
  if (total == null || total < 1) return 'Recopiez le total à payer écrit sur la facture.'
  const { sum } = invoiceSum(lines, v.fee, v.aib)
  if (Math.abs(total - sum) > ROUNDING_LIMIT) {
    return `Vos lignes font ${formatFcfa(sum)}, la facture dit ${formatFcfa(total)}. Cherchez l’erreur : quantité, prix, TVA, livraison ou AIB.`
  }
  return null
}

const decimals = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Un écart, en une phrase. */
export function issueText(i: InvoiceIssue): string {
  const n = (v: number | null) => decimals.format(v ?? 0)
  const f = (v: number | null) => formatFcfa(v ?? 0)
  switch (i.code) {
    case 'OVER_ORDERED': return `${i.description} : ${n(i.actual)} facturés en tout, pour ${n(i.expected)} commandés.`
    case 'OVER_RECEIVED': return `${i.description} : ${n(i.actual)} facturés en tout, pour ${n(i.expected)} reçus.`
    case 'PRICE': return `${i.description} : ${f(i.actual)} l’unité taxes comprises, au lieu de ${f(i.expected)} sur le bon de commande.`
    case 'NOT_ORDERED': return `${i.description} : n’est pas dans la commande.`
    case 'DELIVERY_FEE': return `Frais de livraison : ${f(i.actual)} en tout, au lieu de ${f(i.expected)} sur le bon de commande.`
    case 'DUPLICATE': return `Même fournisseur et même montant que la facture ${i.detail}, à quelques jours près. Vérifiez que ce n’est pas la même.`
    default: return 'Écart à vérifier.'
  }
}

/** Accords attendus d'une facture, en une phrase. */
export function invoiceAwaitingText(missing: Capacity[]): string {
  if (missing.length === 2) return 'l’accord du directeur financier et celui du directeur'
  return missing[0] === 'DIRECTION' ? 'l’accord du directeur' : 'l’accord du directeur financier'
}

export function isOverdue(i: Pick<SupplierInvoice, 'status' | 'due_date'>, today: string): boolean {
  return i.status === 'APPROVED' && i.due_date < today
}
