import { type Env, type Rpc, sameText } from './database.ts'
import { isRecipientError } from './sendReminders.ts'

interface Status { status?: string; biz_opaque_callback_data?: string; id?: string; errors?: { code?: number; title?: string }[] }
interface Message { from?: string; type?: string; text?: { body?: string }; button?: { text?: string } }
interface Payload { entry?: { changes?: { value?: { statuses?: Status[]; messages?: Message[] } }[] }[] }

const STATUSES: Record<string, string> = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' }
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Nouvelles envoyées par WhatsApp : message reçu, lu, refusé, ou réponse STOP du patient. */
export async function handleWebhook(request: Request, env: Env, rpc: () => Rpc): Promise<Response> {
  if (request.method === 'GET') {
    // Vérification demandée une fois par Meta quand on relie le compte.
    const params = new URL(request.url).searchParams
    const expected = env('WHATSAPP_VERIFY_TOKEN')
    const ok = !!expected && params.get('hub.mode') === 'subscribe' && sameText(params.get('hub.verify_token') ?? '', expected)
    return ok ? new Response(params.get('hub.challenge') ?? '') : new Response('Refusé', { status: 403 })
  }
  if (request.method !== 'POST') return new Response('Refusé', { status: 405 })
  const body = await request.text()
  const secret = env('WHATSAPP_APP_SECRET')
  if (!secret || !(await isSigned(body, request.headers.get('x-hub-signature-256'), secret))) return new Response('Refusé', { status: 403 })

  let payload: Payload
  try {
    payload = JSON.parse(body) as Payload
  } catch {
    return new Response('Illisible', { status: 400 })
  }
  const call = rpc()
  for (const { value } of (payload.entry ?? []).flatMap((e) => e.changes ?? [])) {
    for (const s of value?.statuses ?? []) {
      const status = STATUSES[s.status ?? '']
      const id = s.biz_opaque_callback_data ?? ''
      if (!status || !UUID.test(id)) continue
      const p_provider_message_id = s.id ?? null
      if (status !== 'FAILED') {
        await call('record_reminder_status', { p_reminder_id: id, p_status: status, p_provider_message_id })
        continue
      }
      const e = s.errors?.[0]
      const error = `${e?.code ?? '?'} : ${e?.title ?? 'message non remis'}`
      const refused = isRecipientError(e?.code)
      await call('record_reminder_status', { p_reminder_id: id, p_status: refused ? 'FAILED' : 'WAITING', p_provider_message_id, p_error: error })
      // Meta accepte parfois l'envoi, puis annonce que le compte est bloqué (facture, limite…).
      if (!refused) await call('record_reminder_run', { p_channel: 'WHATSAPP', p_problem: error })
    }
    for (const m of value?.messages ?? []) {
      if (m.from && isStop(m.text?.body ?? m.button?.text ?? '')) await call('stop_reminders_for_phone', { p_phone: m.from })
    }
  }
  return new Response('OK')
}

/** « STOP je ne veux plus rien », « Arrête », « Je veux arrêter » : le message commence par ce mot, ou finit par lui s'il est court. */
export function isStop(text: string): boolean {
  const words = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]+/g) ?? []
  const stop = (word: string | undefined) => /^(stop|arrete[rsz]?|arret)$/.test(word ?? '')
  return stop(words[0]) || (words.length <= 5 && stop(words.at(-1))) || /^veuillez arreter/.test(words.join(' '))
}

async function isSigned(body: string, header: string | null, secret: string): Promise<boolean> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)))
  const hex = Array.from(signature, (b) => b.toString(16).padStart(2, '0')).join('')
  return sameText(header ?? '', `sha256=${hex}`)
}
