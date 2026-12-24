// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { databaseRpc, sameText, type Rpc } from './database.ts'
import { longDay, type Reminder, sendReminders, type SendResult, whatsAppSender } from './sendReminders.ts'
import { handleWebhook, isStop } from './whatsAppWebhook.ts'

const ID = '11111111-1111-4111-8111-111111111111'
const reminder = (id = ID): Reminder => ({
  reminder_id: id, phone: '2290197001122', facility_name: 'Clinique', facility_phone: '01 21 00 00 00', day: '2027-01-04', at_time: '08:20',
})
const envOf = (values: Record<string, string>) => (name: string) => values[name]
const ACCOUNT = envOf({ WHATSAPP_TOKEN: 'jeton', WHATSAPP_PHONE_NUMBER_ID: '555' })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function fakeRpc(claimed: Reminder[] = []) {
  const calls: [string, Record<string, unknown>][] = []
  const rpc = (async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args])
    return name === 'claim_appointment_reminders' ? claimed : null
  }) as Rpc
  return { rpc, calls }
}

describe('envoi des rappels', () => {
  it('note chaque résultat ; sans réponse, le message n’est ni renvoyé ni rendu', async () => {
    const { rpc, calls } = fakeRpc([reminder('r1'), reminder('r2'), reminder('r3')])
    const results: SendResult[] = [{ kind: 'sent', messageId: 'wamid.1' }, { kind: 'refused', error: '131026 : x' }, { kind: 'unknown' }]
    expect(await sendReminders(rpc, 'WHATSAPP', async () => results.shift()!)).toEqual({ sent: 1, refused: 1, problem: null })
    expect(calls.slice(1)).toEqual([
      ['record_reminder_status', { p_reminder_id: 'r1', p_status: 'SENT', p_provider_message_id: 'wamid.1' }],
      ['record_reminder_status', { p_reminder_id: 'r2', p_status: 'FAILED', p_error: '131026 : x' }],
      ['record_reminder_run', { p_channel: 'WHATSAPP', p_problem: null }],
    ])
  })

  it('compte bloqué : on s’arrête, on rend le reste et on note la panne', async () => {
    const { rpc, calls } = fakeRpc([reminder('r1'), reminder('r2'), reminder('r3')])
    const send = vi.fn<() => Promise<SendResult>>().mockResolvedValueOnce({ kind: 'sent', messageId: null }).mockResolvedValue({ kind: 'blocked', error: '190 : clé expirée' })
    await sendReminders(rpc, 'WHATSAPP', send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(calls).toContainEqual(['release_appointment_reminders', { p_reminder_ids: ['r2', 'r3'] }])
    expect(calls.at(-1)).toEqual(['record_reminder_run', { p_channel: 'WHATSAPP', p_problem: '190 : clé expirée' }])
  })

  it('rien à envoyer : la panne notée avant reste affichée', async () => {
    const { rpc, calls } = fakeRpc([])
    await sendReminders(rpc, 'WHATSAPP', async () => ({ kind: 'unknown' }))
    expect(calls).toHaveLength(1)
  })

  it('WhatsApp : seulement la clinique, le jour, l’heure et le téléphone', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ messages: [{ id: 'wamid.1' }] }))
    expect(await whatsAppSender(ACCOUNT, fetcher)!(reminder())).toEqual({ kind: 'sent', messageId: 'wamid.1' })
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://graph.facebook.com/v24.0/555/messages')
    expect(JSON.parse(init!.body as string)).toEqual({
      messaging_product: 'whatsapp', to: '2290197001122', type: 'template', biz_opaque_callback_data: ID,
      template: {
        name: 'rappel_rendez_vous', language: { code: 'fr' },
        components: [{ type: 'body', parameters: ['Clinique', 'lundi 4 janvier', '08:20', '01 21 00 00 00'].map((text) => ({ type: 'text', text })) }],
      },
    })
    expect(longDay('2026-12-25')).toBe('vendredi 25 décembre')
  })

  it('WhatsApp : compte bloqué, patient sans WhatsApp, coupure', async () => {
    const answer = (response: Response) => whatsAppSender(ACCOUNT, async () => response)!(reminder())
    expect((await answer(json({ error: { code: 190, message: 'expired' } }, 401))).kind).toBe('blocked')
    expect((await answer(json({ error: { code: 131042, message: 'payment' } }, 400))).kind).toBe('blocked')
    expect((await answer(json({}, 503))).kind).toBe('blocked')
    expect(await answer(json({ error: { code: 131026, message: 'undeliverable' } }, 400))).toEqual({ kind: 'refused', error: '131026 : undeliverable' })
    expect(await whatsAppSender(ACCOUNT, async () => { throw new Error('réseau') })!(reminder())).toEqual({ kind: 'unknown' })
    expect(whatsAppSender(envOf({}))).toBeNull()
  })
})

describe('nouvelles reçues de WhatsApp', () => {
  const env = envOf({ WHATSAPP_APP_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'verif' })
  async function sign(body: string) {
    const bytes = new TextEncoder()
    const key = await crypto.subtle.importKey('raw', bytes.encode('secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes.encode(body)))
    return `sha256=${Array.from(signature, (b) => b.toString(16).padStart(2, '0')).join('')}`
  }
  const post = async (body: string, signature?: string) =>
    new Request('https://x/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signature ?? (await sign(body)) } })
  const payload = (value: unknown) => JSON.stringify({ entry: [{ changes: [{ value }] }] })

  it('vérifie le mot de passe donné à Meta', async () => {
    const get = (token: string) => handleWebhook(new Request(`https://x/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`), env, () => fakeRpc().rpc)
    expect(await (await get('verif')).text()).toBe('42')
    expect((await get('autre')).status).toBe(403)
  })

  it('refuse un message mal signé, ou sans secret réglé', async () => {
    const { rpc, calls } = fakeRpc()
    const body = payload({ messages: [{ from: '2290197001122', text: { body: 'STOP' } }] })
    expect((await handleWebhook(await post(body, 'sha256=00'), env, () => rpc)).status).toBe(403)
    expect((await handleWebhook(await post(body), envOf({}), () => rpc)).status).toBe(403)
    expect(calls).toEqual([])
  })

  it('note l’état des messages et le STOP des patients', async () => {
    const { rpc, calls } = fakeRpc()
    const body = payload({
      statuses: [
        { status: 'delivered', id: 'wamid.1', biz_opaque_callback_data: ID },
        { status: 'failed', id: 'wamid.1', biz_opaque_callback_data: ID, errors: [{ code: 131026, title: 'Undeliverable' }] },
        { status: 'sent', id: 'wamid.9', biz_opaque_callback_data: 'autre logiciel' },
      ],
      messages: [{ from: '2290197001122', text: { body: 'Stop.' } }, { from: '2290197001133', text: { body: 'Merci, je viendrai' } }],
    })
    expect((await handleWebhook(await post(body), env, () => rpc)).status).toBe(200)
    expect(calls).toEqual([
      ['record_reminder_status', { p_reminder_id: ID, p_status: 'DELIVERED', p_provider_message_id: 'wamid.1', p_error: null }],
      ['record_reminder_status', { p_reminder_id: ID, p_status: 'FAILED', p_provider_message_id: 'wamid.1', p_error: '131026 : Undeliverable' }],
      ['stop_reminders_for_phone', { p_phone: '2290197001122' }],
    ])
  })

  it('reconnaît STOP, pas une phrase qui le contient', () => {
    expect(['STOP', ' stop ! ', 'Arrêt', 'arrêtez'].every(isStop)).toBe(true)
    expect(['Ne pas stopper', 'arrêt de bus ?', '', 'ok'].some(isStop)).toBe(false)
  })
})

describe('appel de la base', () => {
  it('nouvelle clé sans Authorization, ancienne clé avec', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json([1]))
    await databaseRpc(envOf({ SUPABASE_URL: 'http://b', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' }), fetcher)('f', { a: 1 })
    await databaseRpc(envOf({ SUPABASE_URL: 'http://b', SUPABASE_SERVICE_ROLE_KEY: 'eyJx' }), fetcher)('f', {})
    expect(fetcher.mock.calls[0][0]).toBe('http://b/rest/v1/rpc/f')
    expect(fetcher.mock.calls.map(([, init]) => (init!.headers as Record<string, string>).Authorization)).toEqual([undefined, 'Bearer eyJx'])
  })

  it('une erreur de la base arrête l’envoi ; une réponse vide est acceptée', async () => {
    const env = envOf({ SUPABASE_URL: 'http://b', SUPABASE_SERVICE_ROLE_KEY: 'eyJx' })
    await expect(databaseRpc(env, async () => json({ message: 'non' }, 400))('f', {})).rejects.toThrow('400')
    expect(await databaseRpc(env, async () => new Response(null, { status: 204 }))('f', {})).toBeNull()
  })

  it('compare deux textes', () => {
    expect([sameText('a', 'a'), sameText('a', 'b'), sameText('a', ''), sameText('', 'a'), sameText('aa', 'a')]).toEqual([true, false, false, false, false])
  })
})
