import { useRef, useState } from 'react'

/** Contrôle puis envoi d'un formulaire, une seule fois même si l'on clique deux fois. */
export function useSubmit() {
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  async function submit(problem: string | null, send: () => Promise<unknown>): Promise<void> {
    if (inFlight.current) return
    setError(problem)
    if (problem) return
    inFlight.current = true
    // Le refus de la base s'affiche depuis l'action elle-même.
    await send().catch(() => undefined).finally(() => { inFlight.current = false })
  }
  return { error, submit }
}
