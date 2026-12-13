import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc }) }))

const { callNext } = await import('./queueService')

describe('callNext', () => {
  beforeEach(() => rpc.mockReset())

  it('renvoie null quand la base répond une ligne vide (personne n’attend)', async () => {
    rpc.mockResolvedValue({ data: { id: null }, error: null })
    expect(await callNext('q1')).toBeNull()
  })

  it('renvoie le ticket appelé', async () => {
    rpc.mockResolvedValue({ data: { id: 't1', status: 'CALLED' }, error: null })
    expect(await callNext('q1')).toMatchObject({ id: 't1' })
    expect(rpc).toHaveBeenCalledWith('call_next_ticket', { p_queue_id: 'q1' })
  })
})
