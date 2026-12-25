// Temporaire : dépose les fichiers SQL dans une table d'attente de la base de démonstration.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
const password = process.env.DEMO_LOADER_PASSWORD
if (!password) { console.log('Pas de base à charger.'); process.exit(0) }
const { default: postgres } = await import('postgres')
const dir = 'supabase/migrations'
const files = [...readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => `${dir}/${f}`), 'supabase/seed.sql']
let sent = false
for (const host of ['aws-0', 'aws-1', 'aws-2']) {
  const sql = postgres({ host: `${host}-eu-west-3.pooler.supabase.com`, port: 5432, database: 'postgres', username: 'demo_loader.wojzkvzwuxpfmqbkqpdk', password, ssl: { rejectUnauthorized: false }, max: 1, connect_timeout: 15, prepare: false })
  try {
    await sql`select 1`
    for (const f of files) {
      const body = readFileSync(f, 'utf8')
      const md5 = createHash('md5').update(body).digest('hex')
      await sql`insert into demo_loader.files values (${f}, ${body}, ${md5}) on conflict (name) do update set body = excluded.body, md5 = excluded.md5`
    }
    sent = true
    console.log(`${files.length} fichiers envoyés par ${host}`)
    await sql.end()
    break
  } catch (e) { console.log(host, e.code, e.message); await sql.end({ timeout: 1 }) }
}
if (!sent) process.exit(1)
