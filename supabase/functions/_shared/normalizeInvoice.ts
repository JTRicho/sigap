import type { Env, Rpc } from './database.ts'

/**
 * Normalise une facture auprès de l'administration fiscale (e-MECeF) : { invoiceId } → { code } ou { problem }.
 * Deux étapes chez elle : la facture est déposée (elle rend un identifiant et le total), puis validée (elle rend le code).
 * Une facture validée ne s'efface plus : si la réponse à la validation se perd, on ne renvoie jamais à l'aveugle.
 */
interface Prepared {
  normalization_id: string
  environment: 'TEST' | 'PRODUCTION'
  amount: number
  request: Record<string, unknown>
}
interface Deposited { uid?: string; total?: number; errorCode?: string | null; errorDesc?: string | null }
interface Validated { codeMECeFDGI?: string; nim?: string; counters?: string; dateTime?: string; qrCode?: string; errorCode?: string | null; errorDesc?: string | null }

const TEST_URL = 'https://developper.impots.bj/sygmef-emcf/api'
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST',
}
const reply = (body: { code: string } | { problem: string; code?: string }) => Response.json(body, { headers: CORS })
const UNAVAILABLE = 'L’administration fiscale ne répond pas. La facture reste payée : réessayez dans quelques minutes.'
const LOST = 'La réponse de l’administration s’est perdue. Ne renvoyez pas la facture : le directeur financier doit vérifier dans Finances, Normalisation.'

/** Adresse et jeton de l'environnement ; null si la clinique n'a pas encore son accès. */
export function access(env: Env, environment: Prepared['environment']): { url: string; token: string } | null {
  const token = env(`EMECEF_${environment}_TOKEN`)
  // L'adresse du service réel est donnée par l'administration avec le jeton.
  const url = environment === 'TEST' ? (env('EMECEF_TEST_URL') ?? TEST_URL) : env('EMECEF_PRODUCTION_URL')
  return token && url ? { url: url.replace(/\/+$/, ''), token } : null
}

const isError = (code: string | null | undefined) => Boolean(code) && code !== '0'

export async function handleNormalization(request: Request, env: Env, connect: () => Rpc, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return new Response('Refusé', { status: 405, headers: CORS })
  const body = await request.json().catch(() => null) as { invoiceId?: unknown } | null

  let prepared: Prepared
  let rpc: Rpc
  try {
    rpc = connect()
    // Les droits sont ceux de la personne connectée : c'est son jeton qui interroge la base.
    const response = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/request_invoice_normalization`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: request.headers.get('apikey') ?? '',
        Authorization: request.headers.get('authorization') ?? '',
      },
      body: JSON.stringify({ p_invoice_id: body?.invoiceId }),
    })
    const result = await response.json()
    if (!response.ok) {
      // Un refus de la base porte un message pour le caissier ; une panne, non.
      const known = ['22023', '42501', 'P0002', '40001'].includes(result.code)
      return reply(known ? { problem: result.message, code: result.code } : { problem: UNAVAILABLE })
    }
    prepared = result
  } catch {
    return reply({ problem: UNAVAILABLE })
  }

  const id = prepared.normalization_id
  const finish = (status: 'NORMALIZED' | 'FAILED' | 'TO_CHECK', result: Validated | null, problem: string | null) =>
    rpc('complete_invoice_normalization', { p_id: id, p_status: status, p_result: result, p_problem: problem })
  const fail = async (problem: string) => {
    console.error('normalisation', id, problem)
    await finish('FAILED', null, problem).catch(() => undefined)
    return reply({ problem })
  }

  const dgi = access(env, prepared.environment)
  if (!dgi) return fail('SIGAP n’a pas encore l’accès de l’administration fiscale (jeton e-MECeF).')
  const call = async <T>(method: string, path: string, payload?: unknown): Promise<T> => {
    const response = await fetcher(`${dgi.url}/invoice${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${dgi.token}` },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 401 || response.status === 403) throw new Refused('L’administration refuse le jeton d’accès : il est peut-être expiré.')
    if (!response.ok) throw new Error(`réponse ${response.status}`)
    return await response.json() as T
  }

  let uid: string
  try {
    const deposited = await call<Deposited>('POST', '', prepared.request)
    if (isError(deposited.errorCode) || !deposited.uid) {
      return fail(`Refus de l’administration : ${deposited.errorDesc ?? deposited.errorCode ?? 'réponse incomplète'}`.slice(0, 300))
    }
    uid = deposited.uid
    if (deposited.total !== prepared.amount) {
      await call('PUT', `/${encodeURIComponent(uid)}/cancel`).catch(() => undefined)
      return fail(`L’administration calcule ${deposited.total} FCFA au lieu de ${prepared.amount} : rien n’a été validé. Prévenez le directeur financier.`)
    }
    // Noté avant la validation : si tout s'arrête après, on sait qu'il faut vérifier.
    await rpc('record_normalization_uid', { p_id: id, p_uid: uid })
  } catch (error) {
    // Rien n'est validé : la facture déposée s'efface toute seule chez l'administration.
    return fail(error instanceof Refused ? error.message : UNAVAILABLE)
  }

  let validated: Validated
  try {
    validated = await call<Validated>('PUT', `/${encodeURIComponent(uid)}/confirm`)
    if (!validated.codeMECeFDGI) throw new Error(`validation sans code (${validated.errorCode ?? '?'})`)
  } catch (error) {
    console.error('normalisation', id, 'validation incertaine', error instanceof Error ? error.message.slice(0, 200) : '')
    await finish('TO_CHECK', null, 'Réponse de l’administration perdue pendant la validation.').catch(() => undefined)
    return reply({ problem: LOST })
  }
  try {
    await finish('NORMALIZED', validated, null)
    return reply({ code: validated.codeMECeFDGI })
  } catch {
    // Validée, mais pas rangée : le code est dans les journaux de la fonction, et l'envoi passera « à vérifier ».
    console.error('normalisation', id, 'code obtenu mais non enregistré', validated.codeMECeFDGI)
    return reply({ problem: LOST })
  }
}

/** Refus dont le texte peut être montré. */
class Refused extends Error {}
