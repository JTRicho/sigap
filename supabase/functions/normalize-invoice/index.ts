import { databaseRpc } from '../_shared/database.ts'
import { handleNormalization } from '../_shared/normalizeInvoice.ts'

const env = (name: string) => Deno.env.get(name)

/** Appelée par le reçu (« Normaliser la facture »). Les jetons de l'administration restent dans les secrets de la fonction. */
Deno.serve((request) => handleNormalization(request, env, () => databaseRpc(env)))
