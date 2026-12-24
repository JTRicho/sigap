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
  /** Ce patient ne peut pas le recevoir (numéro sans WhatsApp…) : on passe au moyen suivant. */
  | { kind: 'refused'; error: string }
  /** Sûrement pas parti (clé, facture, limite, service en panne) : on réessaiera plus tard. */
  | { kind: 'blocked'; error: string }
  /** Pas de réponse : le message est peut-être parti. On ne le renvoie pas. */
  | { kind: 'unknown' }

export type Sender = (reminder: Reminder) => Promise<SendResult>

/** Un passage dure au plus 90 secondes ; le suivant vient cinq minutes plus tard. */
const TIME_BUDGET = 90_000
/** Un seul ennui peut venir d'un message ; deux de suite viennent du compte ou du réseau. */
const MAX_TROUBLES = 2

/**
 * Envoie les rappels dus, un par un : chacun n'est pris qu'au moment de partir, une coupure n'en perd donc qu'un,
 * et une annulation ou un STOP reçu entre-temps est respecté.
 */
export async function sendReminders(
  rpc: Rpc, channel: Channel, send: Sender, now: () => number = Date.now,
): Promise<{ sent: number; refused: number; problem: string | null }> {
  const end = now() + TIME_BUDGET
  let sent = 0
  let refused = 0
  let troubles = 0
  let problem: string | null = null
  try {
    while (now() < end && troubles < MAX_TROUBLES) {
      const [reminder] = await rpc<Reminder[]>('claim_appointment_reminders', { p_channel: channel })
      if (!reminder) break
      const result = await send(reminder)
      const p_reminder_id = reminder.reminder_id
      if (result.kind === 'sent') {
        sent++
        troubles = 0
        problem = null
        await record(rpc, { p_reminder_id, p_status: 'SENT', p_provider_message_id: result.messageId })
      } else if (result.kind === 'refused') {
        // Un refus propre au patient prouve que le compte marche.
        refused++
        troubles = 0
        problem = null
        await record(rpc, { p_reminder_id, p_status: 'FAILED', p_error: result.error })
      } else {
        // Un ennui isolé peut venir de ce seul message : la ligne du rendez-vous le montre, sans annoncer une panne.
        troubles++
        if (troubles >= MAX_TROUBLES) problem = result.kind === 'blocked' ? result.error : 'pas de réponse du service'
        if (result.kind === 'blocked') await record(rpc, { p_reminder_id, p_status: 'WAITING', p_error: result.error })
      }
    }
  } catch (error) {
    problem = `envoi interrompu : ${error instanceof Error ? error.message : String(error)}`
  }
  await rpc('record_reminder_run', { p_channel: channel, p_problem: problem, p_sent: sent + refused })
  return { sent, refused, problem }
}

/** Le message est déjà parti : on essaie deux fois de le noter. */
async function record(rpc: Rpc, args: Record<string, unknown>): Promise<void> {
  try {
    await rpc('record_reminder_status', args)
  } catch {
    await rpc('record_reminder_status', args)
  }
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
    } catch (error) {
      // Connexion jamais établie : rien n'est parti. Toute autre coupure laisse un doute.
      return isConnectError(error) ? { kind: 'blocked', error: 'service injoignable' } : { kind: 'unknown' }
    }
    if (response.ok) return { kind: 'sent', messageId: body.messages?.[0]?.id ?? null }
    // Panne chez Meta : le message a pu être accepté quand même.
    if (response.status >= 500) return { kind: 'unknown' }
    const code = body.error?.code ?? response.status
    return { kind: isRecipientError(code) ? 'refused' : 'blocked', error: `${code} : ${body.error?.message ?? 'message refusé'}` }
  }
}

function isConnectError(error: unknown): boolean {
  return error instanceof Error && error.name !== 'TimeoutError' && /dns error|tcp connect|error trying to connect|connection refused/i.test(`${error.message} ${String(error.cause ?? '')}`)
}

/**
 * Erreurs propres au patient : numéro sans WhatsApp (131026), numéro de l'expéditeur (131021), hors liste d'essai (131030),
 * bloqué (130403), écarté par Meta (130472, 131049), messages refusés par le patient (131050).
 * Toute autre erreur est traitée comme une panne : on attend et on prévient, au lieu de perdre les rappels.
 */
const RECIPIENT_ERRORS = [130403, 130472, 131021, 131026, 131030, 131049, 131050]
export function isRecipientError(code: number | undefined): boolean {
  return code !== undefined && RECIPIENT_ERRORS.includes(code)
}

/** Le fournisseur de SMS n'est pas encore choisi : quand il le sera, son envoi s'écrit ici. */
export function smsSender(_env: Env): Sender | null {
  return null
}
