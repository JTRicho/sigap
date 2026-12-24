import { databaseRpc } from '../_shared/database.ts'
import { handleWebhook } from '../_shared/whatsAppWebhook.ts'

const env = (name: string) => Deno.env.get(name)

/** Adresse à donner à Meta pour recevoir les nouvelles des messages. */
Deno.serve((request) => handleWebhook(request, env, () => databaseRpc(env)))
