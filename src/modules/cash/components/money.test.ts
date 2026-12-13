import { describe, expect, it } from 'vitest'
import type { CatalogItem } from '../types'
import { draftTotal, formatFcfa, lineTotal, parseAmount } from './money'

describe('montants', () => {
  it('affiche les FCFA avec séparateur de milliers', () => {
    expect(formatFcfa(5000).replace(/\s/g, ' ')).toBe('5 000 FCFA')
    expect(formatFcfa(null)).toBe('0 FCFA')
  })
  it('lit un montant saisi', () => {
    expect(parseAmount('10 000')).toBe(10000)
    expect(parseAmount('2500')).toBe(2500)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('12,5')).toBeNull()
    expect(parseAmount('-3')).toBeNull()
  })
  it('calcule les totaux comme la base (taxe arrondie au franc)', () => {
    expect(lineTotal({ unit_price: 1003, tax_rate: 18 }, 3)).toBe(3551)
    const catalog = [
      { id: 'a', unit_price: 5000, tax_rate: 0 },
      { id: 'b', unit_price: 1000, tax_rate: 0 },
    ] as CatalogItem[]
    expect(draftTotal([{ serviceId: 'a', quantity: 1 }, { serviceId: 'b', quantity: 2 }, { serviceId: 'x', quantity: 1 }], catalog))
      .toBe(7000)
  })
})
