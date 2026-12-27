// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Rpc } from './database.ts'
import { access, handleNormalization } from './normalizeInvoice.ts'

const ENV: Record<string, string> = { SUPABASE_URL: 'http://base', EMECEF_TEST_TOKEN: 'jeton-secret' }
const PREPARED = { normalization_id: 'n1', environment: 'TEST', amount: 5000, request: { type: 'FV' } }
const DONE = { codeMECeFDGI: 'TEST-CODE', nim: 'XX01', counters: '1/1 FV', dateTime: '27/12/2026 10:00:00', qrCode: 'F;X' }

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  rpc = vi.fn(async () => null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

/** Réponses dans l'ordre : base, dépôt, validation (ou annulation). */
async function run(answers: (unknown | Error)[], env = ENV) {
  const queue = [...answers]
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = queue.shift()
    if (next instanceof Error) throw next
    return next instanceof Response ? next : Response.json(next)
  })
  const request = new Request('http://f', { method: 'POST', headers: { authorization: 'Bearer caissier' }, body: JSON.stringify({ invoiceId: 'i1' }) })
  const response = await handleNormalization(request, (n) => env[n], () => rpc as unknown as Rpc, fetcher as unknown as typeof fetch)
  return { body: await response.json(), fetcher, ended: rpc.mock.calls.filter(([n]) => n === 'complete_invoice_normalization').map(([, a]) => a) }
}

describe('normalisation d’une facture', () => {
  it('dépose, note l’identifiant, valide, range le code', async () => {
    const { body, fetcher, ended } = await run([PREPARED, { uid: 'u1', total: 5000 }, DONE])
    expect(body).toEqual({ code: 'TEST-CODE' })
    expect(fetcher.mock.calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      'POST http://base/rest/v1/rpc/request_invoice_normalization',
      'POST https://developper.impots.bj/sygmef-emcf/api/invoice',
      'PUT https://developper.impots.bj/sygmef-emcf/api/invoice/u1/confirm',
    ])
    expect((fetcher.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe('Bearer caissier')
    expect((fetcher.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe('Bearer jeton-secret')
    expect(rpc.mock.calls[0]).toEqual(['record_normalization_uid', { p_id: 'n1', p_uid: 'u1' }])
    expect(ended).toEqual([{ p_id: 'n1', p_status: 'NORMALIZED', p_result: DONE, p_problem: null }])
  })

  it('un refus de la base arrive tel quel, sans rien envoyer', async () => {
    const { body, fetcher } = await run([Response.json({ code: '22023', message: 'Déjà normalisée.' }, { status: 400 })])
    expect(body).toEqual({ problem: 'Déjà normalisée.', code: '22023' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('sans jeton : dit que l’accès manque', async () => {
    const { body, fetcher, ended } = await run([PREPARED], { SUPABASE_URL: 'http://base' })
    expect(body.problem).toContain('pas encore l’accès')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(ended[0]).toMatchObject({ p_status: 'FAILED' })
  })

  it('total différent : dépôt annulé, rien de validé', async () => {
    const { body, fetcher, ended } = await run([PREPARED, { uid: 'u1', total: 5900 }, {}])
    expect(body.problem).toContain('5900 FCFA au lieu de 5000')
    expect(fetcher.mock.calls[2][0]).toContain('/u1/cancel')
    expect(ended[0]).toMatchObject({ p_status: 'FAILED' })
  })

  it('refus ou panne avant validation : à refaire', async () => {
    expect((await run([PREPARED, { errorCode: '3', errorDesc: 'Type inconnu' }])).body.problem).toContain('Type inconnu')
    expect((await run([PREPARED, new Error('coupure')])).ended.at(-1)).toMatchObject({ p_status: 'FAILED' })
    expect((await run([PREPARED, new Response('', { status: 401 })])).body.problem).toContain('jeton')
  })

  it.each([
    ['coupure', new Error('coupure')],
    ['erreur du service', new Response('', { status: 500 })],
    ['réponse sans code', { errorCode: '20' }],
  ])('validation incertaine (%s) : à vérifier, jamais renvoyée', async (_, last) => {
    const { body, fetcher, ended } = await run([PREPARED, { uid: 'u1', total: 5000 }, last])
    expect(body.problem).toContain('le directeur financier doit vérifier')
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(ended).toEqual([expect.objectContaining({ p_status: 'TO_CHECK' })])
  })

  it('le service réel demande son adresse et son propre jeton', () => {
    expect(access((n) => ENV[n], 'PRODUCTION')).toBeNull()
    expect(access((n) => ({ EMECEF_PRODUCTION_TOKEN: 'p', EMECEF_PRODUCTION_URL: 'https://reel/api/' })[n], 'PRODUCTION')).toEqual({ url: 'https://reel/api', token: 'p' })
  })
})
