import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkResultsSeen } from '../hooks/useLab'
import type { LabOrderRow } from '../types'

/**
 * « Résultats vus » : le médecin indique qu'il a pris connaissance des résultats validés. Une
 * correction du laboratoire remet la demande « à voir ».
 */
export function SeenPanel({ order, seenByName }: { order: LabOrderRow; seenByName: string | null }) {
  const canRequest = useCan('lab.request')
  const seen = useMarkResultsSeen()
  if (order.status !== 'PARTIAL' && order.status !== 'COMPLETED') return null
  if (order.results_seen_at) {
    return (
      <p className="text-sm text-slate-700">
        Résultats vus le {formatDayTime(order.results_seen_at)}{seenByName ? ` par ${seenByName}` : ''}.
      </p>
    )
  }
  if (!canRequest) return <p className="text-sm font-semibold text-amber-900">Résultats pas encore vus par un médecin.</p>
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-sm border border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] p-3">
      <p className="text-sm font-semibold text-(--mod)">
        {order.status === 'PARTIAL' ? 'Premiers résultats disponibles (d’autres examens sont en cours).' : 'Résultats disponibles.'}
      </p>
      <Button variant="module" className="ml-auto" disabled={seen.isPending} onClick={() => seen.mutate(order.id)}>
        {seen.isPending ? 'Enregistrement…' : 'J’ai vu les résultats'}
      </Button>
      {seen.error && <p role="alert" className="w-full text-sm text-red-800">{seen.error.message}</p>}
    </div>
  )
}
