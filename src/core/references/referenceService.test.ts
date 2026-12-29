import { beforeEach, describe, expect, it, vi } from 'vitest'
import { searchMedicines } from './referenceService'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc }) }))

const known = { data: [{ id: 'm1', name: 'Paracétamol 500 mg' }], error: null }
const down = { data: null, error: { message: 'x', code: 'XX000' } }
const product = (id: string, label: string, status = 'VALID') => ({ id, label, status, expires_on: '2025-05-31' })
const answers = (medications: unknown, national: unknown) =>
  rpc.mockImplementation(async (name: string) => (name === 'search_medications' ? medications : national))

describe('Recherche d’un médicament à prescrire', () => {
  beforeEach(() => rpc.mockReset())

  it('montre une seule fois un produit autorisé deux fois, avec l’autorisation en cours', async () => {
    answers(known, { data: [product('n1', 'A (DCI : X)'), product('n2', 'B (DCI : X)', 'EXPIRED'), product('n3', 'A (DCI : X)', 'EXPIRED')], error: null })
    expect((await searchMedicines('x')).map((r) => [r.id, r.note])).toEqual([
      ['m1', null], ['n1', null], ['n2', 'autorisation expirée le 31/05/2025'],
    ])
  })

  it('une liste en panne ne prive pas de l’autre', async () => {
    answers(known, down)
    expect((await searchMedicines('para')).map((r) => r.id)).toEqual(['m1'])
    answers(down, { data: [product('n1', 'A (DCI : X)')], error: null })
    expect((await searchMedicines('para')).map((r) => r.id)).toEqual(['n1'])
  })

  it('ne fait jamais passer une panne pour « aucun résultat »', async () => {
    answers({ data: [], error: null }, down)
    await expect(searchMedicines('para')).rejects.toThrow()
    answers(down, { data: [], error: null })
    await expect(searchMedicines('para')).rejects.toThrow()
  })
})
