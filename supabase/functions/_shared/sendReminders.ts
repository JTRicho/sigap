import type { Env, Rpc } from './database.ts'

export type Channel = 'WHATSAPP' | 'SMS'

/** Un rappel à envoyer. Ni nom, ni motif, ni service : la base ne les donne pas. */
export interface Reminder {
  reminder_id: string
  /** Format international sans « + » : 2290197001122. */
  phone: string
  facility_name: string
  facility_phone: string
  day: string
  at_time: string
}

export type SendResult =
  | { kind: 'sent'; messageId: string | null }
  /** Ce message est refusé (numéro sans WhatsApp…) : on passe au moyen suivant. */
  | { kind: 'refused'; error: string }
  /** Le compte est bloqué (clé, facture, limite) : rien ne part, on réessaiera plus tard. */
  | { kind: 'blocked'; error: string }
  /** Pas de réponse : le message est peut-être parti. On ne le renvoie pas. */
  | { kind: 'unknown' }

export type Sender = (reminder: Reminder) => Promise<SendResult>

const BATCH = 20

/** Prend les rappels dus et les envoie un par un. S'arrête si le compte est bloqué. */
export async function sendReminders(rpc: Rpc, channel: Channel, send: Sender): Promise<{ sent: number; refused: number; problem: string | null }> {
  const reminders = await rpc<Reminder[]>('claim_appointment_reminders', { p_channel: channel, p_limit: BATCH })
  let sent = 0
  let refused = 0
  let problem: string | null = null
  for (const [index, reminder] of reminders.entries()) {
    const result = await send(reminder)
    if (result.kind === 'blocked') {
      problem = result.error
      await rpc('release_appointment_reminders', { p_reminder_ids: reminders.slice(index).map((r) => r.reminder_id) })
      break
    }
    if (result.kind === 'unknown') continue
    if (result.kind === 'sent') sent++
    else refused++
    await rpc('record_reminder_status', result.kind === 'sent'
      ? { p_reminder_id: reminder.reminder_id, p_status: 'SENT', p_provider_message_id: result.messageId }
      : { p_reminder_id: reminder.reminder_id, p_status: 'FAILED', p_error: result.error })
  }
  // Sans rien à envoyer, on ne sait pas si la panne est réglée : on garde la précédente.
  if (reminders.length > 0) await rpc('record_reminder_run', { p_channel: channel, p_problem: problem })
  return { sent, refused, problem }
}

/** « 2026-12-25 » → « vendredi 25 décembre » */
export function longDay(day: string): string {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}

/**
 * Envoi par WhatsApp (API officielle de Meta), avec le modèle de message approuvé :
 * « Bonjour, {{1}} vous rappelle votre rendez-vous du {{2}} à {{3}}. Pour le déplacer ou l'annuler,
 * appelez le {{4}}. Répondez STOP pour ne plus recevoir ces messages. »
 * Null tant que le compte n'est pas relié.
 */
export function whatsAppSender(env: Env, fetcher: typeof fetch = fetch): Sender | null {
  const token = env('WHATSAPP_TOKEN')
  const from = env('WHATSAPP_PHONE_NUMBER_ID')
  if (!token || !from) return null
  const url = `https://graph.facebook.com/${env('WHATSAPP_API_VERSION') ?? 'v24.0'}/${from}/messages`
  const template = env('WHATSAPP_TEMPLATE') ?? 'rappel_rendez_vous'
  return async (r) => {
    const values = [r.facility_name, longDay(r.day), r.at_time, r.facility_phone]
    let response: Response
    let body: { messages?: { id?: string }[]; error?: { code?: number; message?: string } }
    try {
      response = await fetcher(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: r.phone,
          type: 'template',
          template: {
            name: template,
            language: { code: 'fr' },
            components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }],
          },
          // Meta nous le renvoie avec chaque nouvelle du message.
          biz_opaque_callback_data: r.reminder_id,
        }),
      })
      body = await response.json()
    } catch {
      return { kind: 'unknown' }
    }
    if (response.ok) return { kind: 'sent', messageId: body.messages?.[0]?.id ?? null }
    const error = `${body.error?.code ?? response.status} : ${body.error?.message ?? 'message refusé'}`
    return { kind: ACCOUNT_ERRORS.includes(body.error?.code ?? response.status) ? 'blocked' : 'refused', error }
  }
}
/**
 * Erreurs du compte, pas du patient : clé (190, 10, 200, 401, 131005), limite d'envoi (4, 429, 80007, 130429, 131048),
 * facture (131042), compte suspendu ou pas inscrit (368, 131031, 133010), modèle de message absent ou mal rempli
 * (100, 131008, 132000 à 132016), service en panne (131016, 131057, 503).
 * Toute autre erreur (numéro sans WhatsApp, 131026…) ne vaut que pour ce message.
 */
const ACCOUNT_ERRORS = [
  4, 10, 100, 190, 200, 368, 401, 403, 429, 503, 80007, 130429, 131005, 131008, 131016, 131031, 131042, 131048, 131057,
  132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010,
]

/** Le fournisseur de SMS n'est pas encore choisi : quand il le sera, son envoi s'écrit ici. */
export function smsSender(_env: Env): Sender | null {
  return null
}
