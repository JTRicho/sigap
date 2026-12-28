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

/** Prix imprimé : deux décimales au plus (« 847,46 »), ou null. Une facture au centime près reste au franc entier par ligne. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.')
  return /^\d{1,12}(\.\d{1,2})?$/.test(t) ? Number(t) : null
}

export function priceInput(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',')
}

/** Même calcul que la base : la ligne au franc entier, puis sa TVA ajoutée ou extraite. */
export function lineAmounts(quantity: number, price: number, rate: number, includesTax: boolean): { subtotal: number; tax: number } {
  const amount = Math.round((quantity * Math.round(price * 100)) / 100)
  if (!includesTax) return { subtotal: amount, tax: taxOf(amount, rate) }
  const r = Math.round(rate * 100)
  const tax = Math.round((amount * r) / (10000 + r))
  return { subtotal: amount - tax, tax }
}

/** Montants du bas de la facture, tels que saisis. */
export interface InvoiceExtras {
  fee: string
  aib: string
  deduction: string
}

export function invoiceSum(lines: InvoiceLineDraft[], includesTax: boolean, x: InvoiceExtras): { subtotal: number; tax: number; sum: number } {
  let subtotal = 0
  let tax = 0
  for (const l of lines) {
    const q = parseWhole(l.quantity)
    const p = parsePrice(l.price)
    if (!q || p == null) continue
    const line = lineAmounts(q, p, parseRate(l.rate) ?? 0, includesTax)
    subtotal += line.subtotal
    tax += line.tax
  }
  return { subtotal, tax, sum: subtotal + tax + (parseWhole(x.fee) ?? 0) + (parseWhole(x.aib) ?? 0) - (parseWhole(x.deduction) ?? 0) }
}

/** Ce qui manque à une ligne de facture, ou null. Un article de la commande laissé sans quantité n'y figure pas : rien à dire. */
export function invoiceLineIssue(l: InvoiceLineDraft): string | null {
  if (!isInvoiced(l)) return null
  if (!l.description.trim()) return 'écrivez ce qui est facturé.'
  const q = parseWhole(l.quantity)
  if (q == null || q < 1 || q > 1_000_000) return 'la quantité est un nombre entier, sans virgule ni point.'
  const p = parsePrice(l.price)
  if (p == null || p <= 0 || p > 100_000_000_000) return 'donnez le prix en FCFA, avec deux chiffres au plus après la virgule.'
  if (!l.rate.trim()) return 'indiquez la TVA (0 s’il n’y en a pas).'
  if (parseRate(l.rate) == null) return 'la TVA est un pourcentage de 0 à 100.'
  return null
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
  includesTax: boolean
  extras: InvoiceExtras
  total: string
  today: string
}): string | null {
  if (!v.supplierId) return 'Choisissez le fournisseur.'
  if (!/[A-Za-z0-9]/.test(v.reference)) return 'Recopiez le numéro écrit sur la facture du fournisseur.'
  if (!v.invoiceDate || v.invoiceDate > v.today) return 'Indiquez la date écrite sur la facture, au plus tard aujourd’hui.'
  if (!v.dueDate) return 'Indiquez la date limite de paiement : celle de la facture, ou celle convenue avec le fournisseur.'
  if (v.dueDate < v.invoiceDate) return 'La date limite de paiement ne peut pas précéder la date de la facture.'
  if (!v.withOrder && !v.subject.trim()) return 'Écrivez ce que paie cette facture.'
  const lines = v.lines.filter(isInvoiced)
  if (lines.length === 0) return 'Indiquez la quantité facturée d’au moins un article.'
  if (lines.length > 100) return 'Une facture contient 100 lignes au plus.'
  for (const [i, l] of v.lines.entries()) {
    const issue = invoiceLineIssue(l)
    if (issue) return `${l.description.trim() || `Ligne ${i + 1}`} : ${issue}`
  }
  for (const [label, text] of [['Frais de livraison', v.extras.fee], ['AIB', v.extras.aib], ['Somme à déduire', v.extras.deduction]] as const) {
    const n = parseWhole(text)
    if (text.trim() && (n == null || n > 1_000_000_000)) return `${label} : un nombre entier de FCFA, ou laissez vide.`
  }
  const total = parseWhole(v.total)
  if (total == null || total < 1) return 'Recopiez le total à payer écrit sur la facture.'
  const { sum } = invoiceSum(lines, v.includesTax, v.extras)
  if (Math.abs(total - sum) > ROUNDING_LIMIT) {
    return `Vos lignes font ${formatFcfa(sum)}, la facture dit ${formatFcfa(total)}. Cherchez l’erreur : quantité, prix (hors taxes ou taxes comprises), TVA, livraison, AIB, remise ou acompte à déduire.`
  }
  return null
}

const decimals = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Un écart, en une phrase. */
export function issueText(i: InvoiceIssue): string {
  const n = (v: number | null) => decimals.format(v ?? 0)
  const f = (v: number | null) => formatFcfa(v ?? 0)
  const price = (v: number | null) => `${n(v)} FCFA`
  switch (i.code) {
    case 'OVER_ORDERED': return `${i.description} : ${n(i.actual)} facturés en tout, pour ${n(i.expected)} commandés.`
    case 'OVER_RECEIVED': return `${i.description} : ${n(i.actual)} facturés en tout, pour ${n(i.expected)} reçus.`
    case 'PRICE': return `${i.description} : ${price(i.actual)} l’unité taxes comprises, au lieu de ${price(i.expected)} sur le bon de commande.`
    case 'NOT_ORDERED': return `${i.description} : n’est pas dans la commande. Si c’est un acompte, il devra être déduit de la facture finale.`
    case 'DELIVERY_FEE': return `Frais de livraison : ${f(i.actual)} en tout, au lieu de ${f(i.expected)} sur le bon de commande.`
    case 'ORDER_CANCELLED': return `La commande ${i.detail} a été annulée : cette facture n’a plus de raison d’être, sauf accord avec le fournisseur.`
    case 'ORDER_OPEN': return `Saisie sans commande, alors que ce fournisseur a une commande pas encore facturée : ${i.detail}. Si c’est elle, refusez et faites ressaisir avec la commande.`
    case 'SUPPLIER_SUSPENDED': return 'Ce fournisseur est suspendu.'
    case 'OVER_TOTAL': return `Les factures de cette commande font ${f(i.actual)} en tout, pour une commande de ${f(i.expected)}. Un acompte a-t-il été oublié ?`
    case 'AIB': return `AIB : ${f(i.actual)}, plus de 5 % du montant hors taxes (${f(i.expected)} au plus). Vérifiez ce montant sur la facture.`
    case 'SPLIT': return `Avec ses autres factures sans commande des mêmes jours, ce fournisseur demande ${f(i.actual)} : le seuil d’accord du directeur est de ${f(i.expected)}.`
    case 'DUPLICATE': return `Même fournisseur et même montant que la facture ${i.detail ?? 'd’un autre établissement'}. Vérifiez que ce n’est pas la même.`
    case 'ALREADY_REFUSED': return i.detail ? `Ressemble à une facture déjà refusée : ${i.detail}` : 'Ressemble à une facture déjà refusée dans un autre établissement.'
    case 'ALREADY_APPROVED': return i.detail ? `Ressemble à une facture dont le bon à payer a été retiré : ${i.detail}. A-t-elle déjà été payée ?`
      : 'Ressemble à une facture d’un autre établissement, dont le bon à payer a été retiré.'
    case 'SESSIONS': return `Vacations de ${i.detail} : ${n(i.actual)} facturées en tout, pour ${n(i.expected)} pointées.`
    case 'SESSION_AMOUNT': return `Vacations de ${i.detail} : ${f(i.actual)} facturés en tout, au lieu de ${f(i.expected)} au tarif du contrat.`
    default: return 'Écart à vérifier.'
  }
}

/** Accords attendus d'une facture, en une phrase. */
export function invoiceAwaitingText(missing: Capacity[]): string {
  if (missing.length === 2) return 'l’accord du directeur financier et celui du directeur'
  return missing[0] === 'DIRECTION' ? 'l’accord du directeur' : 'l’accord du directeur financier'
}

/** Entièrement payée. */
export function isPaid(i: Pick<SupplierInvoice, 'status' | 'total_amount' | 'paid_amount'>): boolean {
  return i.status === 'APPROVED' && i.paid_amount >= i.total_amount
}

export function isOverdue(i: Pick<SupplierInvoice, 'status' | 'due_date'>, today: string): boolean {
  return ['TO_APPROVE', 'APPROVED'].includes(i.status) && i.due_date < today
}
