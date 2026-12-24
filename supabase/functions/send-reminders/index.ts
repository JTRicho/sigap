import { databaseRpc, sameText } from '../_shared/database.ts'
import { type Channel, type Sender, sendReminders, smsSender, whatsAppSender } from '../_shared/sendReminders.ts'

const env = (name: string) => Deno.env.get(name)

/** Lancée toutes les cinq minutes par la base (app.launch_reminders), avec un mot de passe partagé. */
Deno.serve(async (request) => {
  const secret = env('REMINDERS_SECRET')
  if (!secret || !sameText(request.headers.get('x-reminders-secret') ?? '', secret)) return new Response('Refusé', { status: 403 })
  const rpc = databaseRpc(env)
  // Un moyen en panne n'empêche pas l'autre.
  const run = (channel: Channel, sender: Sender) =>
    sendReminders(rpc, channel, sender).catch((error: unknown) => ({ problem: String(error) }))
  const whatsApp = whatsAppSender(env)
  const sms = smsSender(env)
  if (!whatsApp) await rpc('record_reminder_run', { p_channel: 'WHATSAPP', p_problem: 'compte pas encore relié' })
  return Response.json({
    whatsapp: whatsApp && (await run('WHATSAPP', whatsApp)),
    sms: sms && (await run('SMS', sms)),
  })
})
