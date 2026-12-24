import { databaseRpc, sameText } from '../_shared/database.ts'
import { sendReminders, smsSender, whatsAppSender } from '../_shared/sendReminders.ts'

const env = (name: string) => Deno.env.get(name)

/** Lancée toutes les cinq minutes par la base (app.launch_reminders), avec un mot de passe partagé. */
Deno.serve(async (request) => {
  const secret = env('REMINDERS_SECRET')
  if (!secret || !sameText(request.headers.get('x-reminders-secret') ?? '', secret)) return new Response('Refusé', { status: 403 })
  const rpc = databaseRpc(env)
  const whatsApp = whatsAppSender(env)
  const sms = smsSender(env)
  return Response.json({
    whatsapp: whatsApp && (await sendReminders(rpc, 'WHATSAPP', whatsApp)),
    sms: sms && (await sendReminders(rpc, 'SMS', sms)),
  })
})
