import { CATALOG_CATEGORIES } from '@/modules/finance/types'
import type { Rates } from '../types'

/** Taux de l'assureur → taux saisis (toutes les catégories, vides si non prises en charge). */
export function ratesToDraft(rates: Rates): Record<string, string> {
  return Object.fromEntries(CATALOG_CATEGORIES.map((c) => [c.value, rates[c.value] ? String(rates[c.value]) : '']))
}
