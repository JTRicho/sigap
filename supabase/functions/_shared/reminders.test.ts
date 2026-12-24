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

/** Rend un rappel à la fois, comme la base. */
function fakeRpc(claimed: Reminder[] = [], fail?: (name: string) => boolean) {
  const queue = [...claimed]
  const calls: [string, Record<string, unknown>][] = []
  const rpc = (async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args])
    if (fail?.(name)) throw new Error('base injoignable')
    return name === 'claim_appointment_reminders' ? queue.splice(0, 1) : null
  }) as Rpc
  return { rpc, calls }
}

describe('envoi des rappels', () => {
  const named = (calls: [string, Record<string, unknown>][], name: string) => calls.filter(([n]) => n === name).map(([, args]) => args)
  const three = [reminder('r1'), reminder('r2'), reminder('r3')]

  it('prend les rappels un par un et note chaque résultat ; sans réponse, le message n’est pas renvoyé', async () => {
    const { rpc, calls } = fakeRpc(three)
    const results: SendResult[] = [{ kind: 'unknown' }, { kind: 'refused', error: '131026 : x' }, { kind: 'sent', messageId: 'wamid.1' }]
    expect(await sendReminders(rpc, 'WHATSAPP', async () => results.shift()!)).toEqual({ sent: 1, refused: 1, problem: null })
    expect(calls.map(([name]) => name).slice(0, 3)).toEqual(['claim_appointment_reminders', 'claim_appointment_reminders', 'record_reminder_status'])
    expect(named(calls, 'record_reminder_status')).toEqual([
      { p_reminder_id: 'r2', p_status: 'FAILED', p_error: '131026 : x' },
      { p_reminder_id: 'r3', p_status: 'SENT', p_provider_message_id: 'wamid.1' },
    ])
    expect(calls.at(-1)).toEqual(['record_reminder_run', { p_channel: 'WHATSAPP', p_problem: null, p_sent: 2 }])
  })

  it('compte bloqué : on s’arrête au deuxième refus, les messages attendent, la panne est notée', async () => {
    const { rpc, calls } = fakeRpc(three)
    const send = vi.fn<() => Promise<SendResult>>().mockResolvedValue({ kind: 'blocked', error: '190 : clé expirée' })
    await sendReminders(rpc, 'WHATSAPP', send)
    expect(send).toHaveBeenCalledTimes(2)
    expect(named(calls, 'record_reminder_status').map((c) => c.p_status)).toEqual(['WAITING', 'WAITING'])
    expect(calls.at(-1)).toEqual(['record_reminder_run', { p_channel: 'WHATSAPP', p_problem: '190 : clé expirée', p_sent: 0 }])
  })

  it('un seul message fautif n’arrête pas les autres', async () => {
    const { rpc } = fakeRpc(three)
    const send = vi.fn<() => Promise<SendResult>>().mockResolvedValueOnce({ kind: 'blocked', error: '100 : x' }).mockResolvedValue({ kind: 'sent', messageId: null })
    expect(await sendReminders(rpc, 'WHATSAPP', send)).toEqual({ sent: 2, refused: 0, problem: null })
  })

  it('base injoignable en plein envoi : un seul message touché, panne notée', async () => {
    const { rpc, calls } = fakeRpc(three, (name) => name === 'record_reminder_status')
    const send = vi.fn<() => Promise<SendResult>>().mockResolvedValue({ kind: 'sent', messageId: null })
    expect((await sendReminders(rpc, 'WHATSAPP', send)).problem).toContain('envoi interrompu')
    expect(send).toHaveBeenCalledTimes(1)
    expect(named(calls, 'record_reminder_status')).toHaveLength(2)
  })

  it('un seul ennui sans autre envoi n’annonce pas une panne du compte', async () => {
    const { rpc } = fakeRpc([reminder()])
    expect((await sendReminders(rpc, 'WHATSAPP', async () => ({ kind: 'blocked', error: '100 : x' }))).problem).toBeNull()
  })

  it('s’arrête au bout du temps permis', async () => {
    let time = 0
    const send = vi.fn<() => Promise<SendResult>>().mockImplementation(async () => { time += 50_000; return { kind: 'sent', messageId: null } })
    await sendReminders(fakeRpc(three).rpc, 'WHATSAPP', send, () => time)
    expect(send).toHaveBeenCalledTimes(2)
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
    expect((await answer(json({ error: { code: 0, message: 'auth' } }, 401))).kind).toBe('blocked')
    expect((await answer(json({ error: { code: 131000, message: 'x' } }, 500))).kind).toBe('unknown')
    expect(await answer(json({ error: { code: 131026, message: 'undeliverable' } }, 400))).toEqual({ kind: 'refused', error: '131026 : undeliverable' })
    expect(await whatsAppSender(ACCOUNT, async () => { throw new Error('réseau') })!(reminder())).toEqual({ kind: 'unknown' })
    expect((await whatsAppSender(ACCOUNT, async () => { throw new TypeError('error trying to connect: dns error') })!(reminder())).kind).toBe('blocked')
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
        { status: 'failed', id: 'wamid.2', biz_opaque_callback_data: ID, errors: [{ code: 131042, title: 'Payment' }] },
        { status: 'sent', id: 'wamid.9', biz_opaque_callback_data: 'autre logiciel' },
      ],
      messages: [{ from: '2290197001122', text: { body: 'Stop.' } }, { from: '2290197001133', text: { body: 'Merci, je viendrai' } }],
    })
    expect((await handleWebhook(await post(body), env, () => rpc)).status).toBe(200)
    expect(calls).toEqual([
      ['record_reminder_status', { p_reminder_id: ID, p_status: 'DELIVERED', p_provider_message_id: 'wamid.1' }],
      ['record_reminder_status', { p_reminder_id: ID, p_status: 'FAILED', p_provider_message_id: 'wamid.1', p_error: '131026 : Undeliverable' }],
      ['record_reminder_status', { p_reminder_id: ID, p_status: 'WAITING', p_provider_message_id: 'wamid.2', p_error: '131042 : Payment' }],
      ['stop_reminders_for_phone', { p_phone: '2290197001122' }],
    ])
  })

  it('reconnaît STOP, pas une phrase qui le contient', () => {
    expect(['STOP', ' stop ! ', 'Arrêt', 'arrêtez', 'Stop merci', 'STOP STOP', 'Je veux arrêter', 'STOP je ne veux plus de messages', 'Arrête ça', 'Veuillez arrêter ces messages svp', 'Merci d’arrêter les messages', 'Svp arrêtez les messages', 'Stoppez les messages'].every(isStop)).toBe(true)
    expect(['Ne pas stopper', 'Je descends à l’arrêt de bus', 'Arrêt de travail à renouveler, je viendrai demain', 'Je suis à l’arrêt', 'Il ne faut pas arrêter', 'Ne pas arrêter', '', 'ok'].some(isStop)).toBe(false)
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
