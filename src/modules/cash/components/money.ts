import type { CatalogItem, DraftLine } from '../types'

const amountFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** « 5 000 FCFA ». */
export function formatFcfa(amount: number | null | undefined): string {
  return `${amountFormat.format(amount ?? 0)} FCFA`
}

/** Prix taxe comprise d'un acte du catalogue, ou « prix à fixer » tant que les finances ne l'ont pas saisi. */
export function formatServicePrice(item: { unit_price: number; tax_rate: number; price_to_set?: boolean }): string {
  return item.price_to_set ? 'prix à fixer' : formatFcfa(Math.round((item.unit_price * (100 + item.tax_rate)) / 100))
}

/**
 * Montant saisi par le caissier : chiffres seulement, espaces tolérés (« 10 000 »).
 * Renvoie null si vide ou invalide.
 */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[\s  .]/g, '')
  if (!/^\d{1,10}$/.test(cleaned)) return null
  return Number(cleaned)
}

/** Total d'une ligne, taxe comprise, arrondi au franc comme la base. */
export function lineTotal(item: Pick<CatalogItem, 'unit_price' | 'tax_rate'>, quantity: number): number {
  const subtotal = quantity * item.unit_price
  return subtotal + Math.round((subtotal * item.tax_rate) / 100)
}

/** Total de la facture en préparation (lignes dont l'acte est connu). */
export function draftTotal(lines: DraftLine[], catalog: CatalogItem[]): number {
  return lines.reduce((sum, line) => {
    const item = catalog.find((c) => c.id === line.serviceId)
    return item ? sum + lineTotal(item, line.quantity) : sum
  }, 0)
}
