import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSupabase } from '@/core/supabase/client'
import { getRequest, listRequests, submitRequest } from './purchasingService'

vi.mock('@/core/supabase/client', () => ({ getSupabase: vi.fn() }))

/** Requête simulée : note chaque appel, rend `data` à la fin. */
function fakeDb(data: unknown[]) {
  const calls: unknown[][] = []
  const query: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data, error: null }) }
  for (const m of ['select', 'eq', 'in', 'not', 'gte', 'order', 'limit']) {
    query[m] = (...args: unknown[]) => { calls.push([m, ...args]); return query }
  }
  const rpc = vi.fn(async () => ({ data: [{ request_id: 'r1', requested_by_direction: true, missing: ['FINANCE'] }], error: null }))
  vi.mocked(getSupabase).mockReturnValue({ from: () => query, rpc } as never)
  return { calls, rpc }
}

const row = (over: object) => ({ id: 'r1', status: 'SUBMITTED', service: null, requester: null, ender: null, items: [], approvals: [], ...over })

beforeEach(() => vi.clearAllMocks())

describe('listRequests', () => {
  it('« Terminées » trouve aussi les demandes refusées, qui n’ont pas de date de fin', async () => {
    const { calls, rpc } = fakeDb([row({ status: 'REFUSED' })])
    await listRequests({ facilityId: 'f1', view: 'ENDED', since: '2026-12-01', mineOnly: 'u1' })
    expect(calls).toContainEqual(['gte', 'updated_at', '2026-12-01T00:00:00+01:00'])
    expect(calls).toContainEqual(['not', 'status', 'in', '(TO_PRICE,SUBMITTED,CHANGES_REQUESTED,APPROVED)'])
    expect(JSON.stringify(calls)).not.toContain('ended_at')
    expect(calls).toContainEqual(['eq', 'requested_by', 'u1'])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('les accords attendus viennent de la base', async () => {
    const { rpc } = fakeDb([row({}), row({ id: 'r2', status: 'APPROVED' })])
    const list = await listRequests({ facilityId: 'f1', view: 'OPEN', since: '', mineOnly: null })
    expect(rpc).toHaveBeenCalledWith('purchase_missing_approvals', { p_request_ids: ['r1'] })
    expect(list[0]).toMatchObject({ missing: ['FINANCE'], requested_by_direction: true })
    expect(list[1]).toMatchObject({ missing: [], requested_by_direction: false })
  })
})

describe('submitRequest', () => {
  it('un matériel part sans aucun prix', async () => {
    const { rpc } = fakeDb([])
    await submitRequest({
      facilityId: 'f1', kind: 'GENERAL', submissionId: 's1', reason: 'R', serviceId: null, neededBy: null, priority: 'NORMAL', medical: false,
      lines: [{ productId: null, description: 'Lit', unitLabel: '', quantity: 2, storeItemId: null, notes: '' }],
    })
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('price')
  })
})

describe('getRequest', () => {
  it('adresse abîmée : introuvable, sans interroger la base', async () => {
    await expect(getRequest('abc')).rejects.toThrow(/introuvable/)
    expect(getSupabase).not.toHaveBeenCalled()
  })
})
