// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type Answer, type AskModel, handleReview, maskAll, maskIdentity, readRemarks } from './consultationReview.ts'
import type { Rpc } from './database.ts'

const REMARK = { kind: 'INCONSISTENCY', section: 'PRESCRIPTION', message: 'Amoxicilline malgré une allergie.', explanation: 'Allergie à la pénicilline notée.' }
const answer = (over: Partial<Answer> = {}): Answer =>
  ({ model: 'claude-opus-5-6', stopReason: 'end_turn', text: JSON.stringify({ remarks: [REMARK] }), ...over })

describe('masquage de l’identité', () => {
  const ids = {
    names: ['HOUNGBÉDJI', 'Jean-Marc', 'Sa', 'Rose Adjovi 97001122', 'Mère', 'INCONNU', 'ali', 'Adétɔ́kpé', 'DONNÉ'],
    numbers: ['PAT-2026-000002', '+229 01 97 00 11 22', 'NSIA/4471-B', '14051980'],
  }

  it.each([
    ['M. Houngbedji se plaint', 'M. [masqué] se plaint'],
    ['HOUNGBÉDJI, jean-marc', '[masqué], [masqué]-[masqué]'],
    ['Jean dort mal', '[masqué] dort mal'],
    ['dossier PAT-2026-000002, pat 2026 000002', 'dossier [masqué], [masqué]'],
    ['joindre au 01 97 00 11 22 ou +22997001122', 'joindre au [masqué] ou [masqué]'],
    ['97 00 1122, 9700 11 22, 97 001 122', '[masqué], [masqué], [masqué]'],
    ['97/00/11/22 ou 97 – 00 – 11 – 22 ou 97  00  11  22', '[masqué] ou [masqué] ou [masqué]'],
    ['autre numéro : 01 66 12 34 56', 'autre numéro : [masqué]'],
    ['autre numéro : 66–12–34–56', 'autre numéro : [masqué]'],
    ['carte nsia 4471 b', 'carte [masqué]'],
    ['né le 14/05/1980', 'né le [masqué]'],
    ['écrire à jean@exemple.bj demain', 'écrire à [masqué] demain'],
    ['Sa toux persiste, sa fille aussi', '[masqué] toux persiste, sa fille aussi'],
    ['adjovi et ali l’accompagnent', '[masqué] et [masqué] l’accompagnent'],
    ['Adétɔ́kpé, ADETOKPE', '[masqué], [masqué]'],
    ['Adétɔ́kpé tousse'.normalize('NFD'), '[masqué] tousse'],
    ['M. Donné a donné son accord', 'M. [masqué] a donné son accord'],
  ])('%s', (text, expected) => expect(maskIdentity(text, ids)).toBe(expected))

  it.each([
    'DDR 26.12.2026, TA 120/80, T 39,5 °C', 'le 2026-12-26', 'parasites 12 000 000', 'Jeannette et marché', 'œdème, 3 x 500 mg',
    'T 38.5 39.2 40.1', 'TA 120 80 130 85', 'Mère diabétique, contage inconnu', 'depuis 2026',
  ])('laisse le contenu médical : %s', (text) => expect(maskIdentity(text, ids)).toBe(text))

  it('ne touche pas aux valeurs des listes', () => {
    const fer = { names: ['FER'], numbers: [] }
    expect(maskAll({ medication: 'Fer 200 mg', free_text: 'M. Fer' }, fer)).toEqual({ medication: 'Fer 200 mg', free_text: 'M. [masqué]' })
  })

  it('parcourt tout le contenu', () => {
    expect(maskAll({ a: ['Jean', 3, null], b: { c: 'Marc' } }, ids)).toEqual({ a: ['[masqué]', 3, null], b: { c: '[masqué]' } })
  })
})

describe('réponse de l’IA', () => {
  it('accepte des remarques, ou aucune', () => {
    expect(readRemarks(answer())).toEqual([REMARK])
    expect(readRemarks(answer({ text: '{"remarks":[]}' }))).toEqual([])
  })
  it('garde huit remarques au plus et coupe un texte trop long', () => {
    const long = Array.from({ length: 12 }, () => ({ ...REMARK, message: 'x'.repeat(900) }))
    const remarks = readRemarks(answer({ text: JSON.stringify({ remarks: long }) }))
    expect(remarks).toHaveLength(8)
    expect(remarks[0].message).toHaveLength(500)
  })
  it.each([
    ['refus', answer({ stopReason: 'refusal' })],
    ['réponse coupée', answer({ stopReason: 'max_tokens' })],
    ['schéma non respecté', answer({ stopReason: 'schema_enforcement_failed' })],
    ['remarque vide', answer({ text: JSON.stringify({ remarks: [{ ...REMARK, message: ' ' }] }) })],
    ['type inconnu', answer({ text: JSON.stringify({ remarks: [{ ...REMARK, kind: 'X' }] }) })],
  ])('refuse : %s', (_, bad) => expect(() => readRemarks(bad)).toThrow())
  it('ne cite pas la réponse illisible dans l’erreur', () => {
    expect(() => readRemarks(answer({ text: 'Le patient…' }))).toThrow('réponse illisible')
  })
})

describe('demande de relecture', () => {
  const env = (name: string) => (name === 'SUPABASE_URL' ? 'https://base' : undefined)
  const post = () => new Request('https://f', {
    method: 'POST', headers: { apikey: 'publique', authorization: 'Bearer medecin' }, body: JSON.stringify({ consultationId: 'c1', updatedAt: 'v1' }),
  })
  const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>()
  const connect = () => rpc as unknown as Rpc
  const base = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body, { status }))
  const REQUESTED = { review_id: 'r1', identifiers: { names: ['DOSSOU'], numbers: [] }, content: { consultation: { reason: 'Dossou tousse' } } }

  beforeEach(() => {
    rpc.mockReset().mockResolvedValue(null)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('interroge la base avec le jeton du médecin, envoie un texte masqué et range les remarques', async () => {
    const fetcher = base(REQUESTED)
    const ask = vi.fn<AskModel>().mockResolvedValue(answer())
    expect(await (await handleReview(post(), env, connect, ask, fetcher)).json()).toEqual({ reviewId: 'r1' })
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://base/rest/v1/rpc/request_consultation_review')
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer medecin', apikey: 'publique' })
    expect(ask.mock.calls[0][1]).toBe('{"consultation":{"reason":"[masqué] tousse"}}')
    expect(rpc).toHaveBeenCalledExactlyOnceWith('complete_consultation_review', { p_review_id: 'r1', p_model: 'claude-opus-5-6', p_remarks: [REMARK] })
  })

  it('refus de la base : le message est rendu, l’IA n’est pas appelée', async () => {
    const ask = vi.fn<AskModel>()
    const response = await handleReview(post(), env, connect, ask, base({ code: '42501', message: 'Seul le médecin…' }, 403))
    expect(await response.json()).toEqual({ problem: 'Seul le médecin…', code: '42501' })
    expect(ask).not.toHaveBeenCalled()
  })

  it('panne : message général, sans détail technique', async () => {
    const response = await handleReview(post(), env, connect, vi.fn<AskModel>(), base({ code: 'XX000', message: 'relation…' }, 500))
    expect((await response.json()).problem).toMatch(/vous pouvez signer sans elle/)
  })

  it('l’IA échoue : l’échec est noté, le médecin peut signer quand même', async () => {
    const response = await handleReview(post(), env, connect, vi.fn<AskModel>().mockRejectedValue(Object.assign(new Error('Le patient…'), { status: 429 })), base(REQUESTED))
    expect((await response.json()).problem).toMatch(/vous pouvez signer sans elle/)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('complete_consultation_review', { p_review_id: 'r1', p_model: null, p_problem: 'Erreur Error 429' })
  })

  it('sans compte relié, la base n’est pas interrogée', async () => {
    const fetcher = base(REQUESTED)
    expect((await (await handleReview(post(), env, connect, null, fetcher)).json()).problem).toMatch(/pas encore reliée/)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('répond au navigateur qui demande l’autorisation d’appeler', async () => {
    const response = await handleReview(new Request('https://f', { method: 'OPTIONS' }), env, connect, null)
    expect(response.status).toBe(204)
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })
})
