import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0'
import { type AskModel, handleReview, REMARKS_SCHEMA } from '../_shared/consultationReview.ts'
import { databaseRpc } from '../_shared/database.ts'

const env = (name: string) => Deno.env.get(name)

/** Une seule question, une seule réponse : l'IA n'a accès à rien d'autre que le texte envoyé. */
function claude(apiKey: string): AskModel {
  // Le service coupe une fonction après 150 secondes : on répond avant, sans nouvel essai.
  const client = new Anthropic({ apiKey, timeout: 110_000, maxRetries: 0 })
  return async (instructions, content) => {
    const message = await client.beta.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 16_000,
      // Si le modèle refuse à tort un contenu médical, un autre modèle prend le relais.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: REMARKS_SCHEMA } },
      system: instructions,
      messages: [{ role: 'user', content }],
    })
    const text = message.content.filter((block) => block.type === 'text').at(-1)?.text ?? ''
    return { model: message.model, stopReason: message.stop_reason, text }
  }
}

/** Appelée par l'écran de consultation. Les droits sont contrôlés par la base, avec le jeton du médecin. */
Deno.serve((request) => {
  const apiKey = env('ANTHROPIC_API_KEY')
  return handleReview(request, env, () => databaseRpc(env), apiKey ? claude(apiKey) : null)
})
