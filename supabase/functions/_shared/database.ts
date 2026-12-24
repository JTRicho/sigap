/** Appelle une fonction de la base avec la clé secrète du projet (jamais dans le navigateur). */
export type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>
export type Env = (name: string) => string | undefined

export function databaseRpc(env: Env, fetcher: typeof fetch = fetch): Rpc {
  const key = secretKey(env)
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key }
  // Les anciennes clés (JWT) se présentent aussi dans Authorization ; les nouvelles (sb_secret_…), non.
  if (key.startsWith('ey')) headers.Authorization = `Bearer ${key}`
  return async <T>(name: string, args: Record<string, unknown>) => {
    const response = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) })
    const text = await response.text()
    if (!response.ok) throw new Error(`${name} : ${response.status} ${text.slice(0, 300)}`)
    return (text ? JSON.parse(text) : null) as T
  }
}

function secretKey(env: Env): string {
  const keys = env('SUPABASE_SECRET_KEYS')
  const named = keys ? (JSON.parse(keys) as Record<string, string>).default : undefined
  const key = named ?? env('SUPABASE_SERVICE_ROLE_KEY')
  if (!key) throw new Error('Clé secrète du projet absente.')
  return key
}

/** Compare deux textes sans que la durée renseigne sur l'endroit où ils diffèrent. */
export function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let difference = x.length ^ y.length
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ (y[i % (y.length || 1)] ?? 0)
  return difference === 0
}
