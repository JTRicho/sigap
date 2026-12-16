import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { useCollectSamples } from '../hooks/useLab'
import type { LabItemDetail } from '../types'
import { SAMPLE_LABELS } from './labDisplay'
import { isoToLocalInput, localInputToIso } from './labTime'

interface Props {
  orderId: string
  items: LabItemDetail[]
  /** Payée, dispensée ou urgente : le prélèvement est permis. */
  canCollect: boolean
  waitingReason: string
  /** « NOM Prénom, PAT-…, Féminin, 38 ans » : à vérifier avant de piquer. */
  patientLine: string
}

/** Prélèvement : un tube par type, pour les examens encore « à prélever ». */
export function CollectSection({ orderId, items, canCollect, waitingReason, patientLine }: Props) {
  const collect = useCollectSamples()
  const pending = items.filter((i) => i.status === 'PENDING')
  const types = [...new Set(pending.map((i) => i.test.sample_type))]
  // Tubes décochés (les autres sont proposés d'office, y compris ceux à reprélever plus tard).
  const [unchecked, setUnchecked] = useState<string[]>([])
  // Heure laissée vide = maintenant, au moment d'enregistrer (la page peut rester ouverte longtemps).
  const [at, setAt] = useState('')
  const [maxAt] = useState(() => isoToLocalInput(new Date(Date.now() + 3_600_000).toISOString()))
  const [error, setError] = useState<string | null>(null)
  if (pending.length === 0) return null
  const chosenCount = types.filter((t) => !unchecked.includes(t)).length

  function submit() {
    const chosen = types.filter((t) => !unchecked.includes(t))
    if (chosen.length === 0) return setError('Cochez au moins un tube.')
    setError(null)
    const collectedAt = at ? localInputToIso(at) : new Date().toISOString()
    collect.mutate(
      { orderId, samples: chosen.map((sample_type) => ({ sample_type, collected_at: collectedAt })) },
      { onSuccess: () => { setUnchecked([]); setAt('') } },
    )
  }

  return (
    <section aria-labelledby="lab-collect" className="space-y-3 rounded-sm border border-(--mod) p-4">
      <h3 id="lab-collect" className="font-semibold text-(--mod)">Prélèvement</h3>
      {!canCollect ? (
        <p className="text-sm font-semibold text-amber-900">{waitingReason}</p>
      ) : (
        <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <fieldset disabled={collect.isPending} className="space-y-1">
            <legend className="mb-1 text-sm text-slate-700">Tubes prélevés :</legend>
            {types.map((t) => (
              <label key={t} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={!unchecked.includes(t)}
                  onChange={() => setUnchecked((c) => (c.includes(t) ? c.filter((x) => x !== t) : [...c, t]))} />
                <span>
                  <span className="font-medium">{SAMPLE_LABELS[t] ?? t}</span>
                  <span className="block text-xs text-slate-600">
                    {pending.filter((i) => i.test.sample_type === t).map((i) => i.test.name).join(', ')}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block max-w-xs text-sm">
            <span className="mb-1 block font-semibold text-(--mod)">Heure du prélèvement, si ce n’est pas maintenant</span>
            <input type="datetime-local" value={at} disabled={collect.isPending} onChange={(e) => setAt(e.target.value)}
              max={maxAt}
              className="w-full rounded-sm border border-slate-300 px-2 py-1.5" />
          </label>
          {patientLine && <p className="text-sm">Vérifiez l’identité du patient : <span className="font-semibold">{patientLine}</span>.</p>}
          {(error ?? collect.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? collect.error?.message}</p>}
          <Button type="submit" variant="module" disabled={collect.isPending}>
            {collect.isPending ? 'Enregistrement…' : `Enregistrer ${chosenCount} tube${chosenCount > 1 ? 's' : ''} prélevé${chosenCount > 1 ? 's' : ''}`}
          </Button>
        </form>
      )}
    </section>
  )
}
