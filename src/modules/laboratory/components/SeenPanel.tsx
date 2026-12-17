import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkResultsSeen } from '../hooks/useLab'
import type { LabOrderRow } from '../types'

interface SeenItem { id: string; status: string; version: number }

/**
 * « Résultats vus » : le médecin indique qu'il a pris connaissance des résultats rendus. Il envoie
 * ce qu'il a lu : si le laboratoire a rendu ou corrigé un examen entre-temps, la base refuse et la
 * page se recharge. Une correction du laboratoire remet la demande « à voir ».
 */
export function SeenPanel({ order, items, seenByName, prescriberName }: {
  order: LabOrderRow
  items: SeenItem[]
  seenByName: string | null
  prescriberName: string | null
}) {
  const { user } = useAuth()
  const canRequest = useCan('lab.request')
  const seen = useMarkResultsSeen()
  const [confirming, setConfirming] = useState(false)
  if (order.status !== 'PARTIAL' && order.status !== 'COMPLETED') return null
  if (!order.prescriber_id) {
    return (
      <p className="text-sm text-slate-700">
        Ordonnance extérieure : imprimez le compte rendu et remettez-le au patient
        {order.status === 'PARTIAL' ? ' quand tous les examens seront rendus' : ''}.
      </p>
    )
  }
  const notPrescriber = order.prescriber_id !== user?.userId

  if (order.results_seen_at) {
    const otherDoctor = order.results_seen_by !== order.prescriber_id
    return (
      <p className="text-sm text-slate-700">
        Résultats vus le {formatDayTime(order.results_seen_at)}{seenByName ? ` par ${seenByName}` : ''}
        {otherDoctor ? ' (pas le prescripteur)' : ''}.
      </p>
    )
  }
  if (!canRequest) return <p className="text-sm font-semibold text-amber-900">Résultats pas encore vus par un médecin.</p>

  const done = items.filter((i) => i.status === 'VALIDATED' || i.status === 'NOT_DONE')
    .map((i) => ({ id: i.id, status: i.status, version: i.version }))
  const noneDone = done.every((i) => i.status === 'NOT_DONE')
  const message = noneDone
    ? 'Aucun examen n’a pu être réalisé (motifs ci-dessous).'
    : order.status === 'PARTIAL' ? 'Résultats partiels disponibles (d’autres examens sont en cours).' : 'Résultats disponibles.'
  const send = () => seen.mutate({ orderId: order.id, seen: done }, { onSettled: () => setConfirming(false) })

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-sm border border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] p-3">
      <p className="text-sm font-semibold text-(--mod)">{message}</p>
      {!confirming && (
        <Button variant="module" className="ml-auto" disabled={seen.isPending}
          onClick={() => (notPrescriber ? setConfirming(true) : send())}>
          {seen.isPending ? 'Enregistrement…' : 'J’ai vu les résultats'}
        </Button>
      )}
      {confirming && (
        <div role="group" aria-label="Confirmer : résultats vus" className="w-full space-y-2">
          <p className="text-sm text-slate-800">
            Vous n’êtes pas le prescripteur{prescriberName ? ` (${prescriberName})` : ''}. Une fois marqués « vus », ces
            résultats ne lui seront plus signalés. Pensez à le prévenir si nécessaire.
          </p>
          <div className="flex gap-2">
            <Button variant="module" disabled={seen.isPending} onClick={send}>
              {seen.isPending ? 'Enregistrement…' : 'Confirmer : j’ai vu les résultats'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Annuler</Button>
          </div>
        </div>
      )}
      {seen.error && <p role="alert" className="w-full text-sm text-red-800">{seen.error.message}</p>}
    </div>
  )
}
