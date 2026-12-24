import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkImagingSeen } from '../hooks/useImaging'
import type { ImagingOrderDetail } from '../types'
import { reportedFiles } from './fileRules'
import { isRetracted, itemsToRead } from './seenRules'

/**
 * « J'ai vu » : le médecin envoie ce qu'il a lu à l'écran. Si la radiologie a rendu, corrigé ou annulé
 * un compte rendu, ajouté ou retiré une image entre-temps, la base refuse et la page se recharge.
 */
export function SeenPanel({ order }: { order: ImagingOrderDetail }) {
  const { user } = useAuth()
  const canRequest = useCan('imaging.request')
  const seen = useMarkImagingSeen()
  const [confirming, setConfirming] = useState(false)
  const items = itemsToRead(order.items)
  // Ce qui était affiché à l'ouverture : si la page se met à jour pendant la lecture, il faut relire avant « J'ai vu ».
  const displayed = items.map((i) => [i.id, i.status, i.version, ...reportedFiles(i).map((f) => f.id)].join(' ')).join('|')
  const [read, setRead] = useState(displayed)
  const contact = order.external_contact ? ` (${order.external_contact})` : ''
  if (order.status === 'CANCELLED' || items.length === 0) return null
  if (!order.prescriber_id) {
    return (
      <div className="space-y-1">
        {items.some((i) => i.version > 1) && (
          <p className="text-sm font-semibold text-red-800">
            Compte rendu annulé ou corrigé. Si l’ancien a déjà été remis, prévenez le patient et son médecin{contact}.
          </p>
        )}
        {items.some((i) => i.critical) && (
          <p className="text-sm font-semibold text-red-800">Résultat grave : vérifiez que le médecin de l’ordonnance est prévenu{contact}.</p>
        )}
        <p className="text-sm text-slate-700">
          Ordonnance extérieure : imprimez le compte rendu et remettez-le au patient
          {order.status === 'COMPLETED' ? '' : ' quand tous les examens seront rendus'}.
        </p>
      </div>
    )
  }
  if (order.results_seen_at) {
    return (
      <p className="text-sm text-slate-700">
        Comptes rendus vus le {formatFullDayTime(order.results_seen_at)}{order.seen_by_name ? ` par ${order.seen_by_name}` : ''}
        {order.results_seen_by !== order.prescriber_id ? ' (pas le prescripteur)' : ''}.
      </p>
    )
  }
  if (!canRequest) return <p className="text-sm font-semibold text-amber-900">Pas encore vu par un médecin.</p>

  const withdrawn = items.some((i) => i.files.some((f) => f.status === 'WITHDRAWN' && f.performance_id === i.performance_id))
  // Ajout après la validation : le médecin a peut-être déjà lu le compte rendu sans cette image.
  const added = items.some((i) => {
    const validatedAt = i.reports.find((r) => r.version === i.version)?.validated_at
    return validatedAt != null && reportedFiles(i).some((f) => Date.parse(f.added_at) > Date.parse(validatedAt))
  })
  const message = items.some(isRetracted) ? 'Un compte rendu a été ANNULÉ : ne tenez plus compte de l’ancien.'
    : items.some((i) => i.version > 1) ? 'Il y a une nouvelle version d’un compte rendu : relisez-la, elle remplace l’ancienne.'
    : items.every((i) => i.status === 'NOT_DONE') ? 'Aucun examen n’a pu être réalisé (raisons ci-dessus).'
      : items.length < order.items.length ? 'Comptes rendus partiels : d’autres examens sont en cours.'
        : 'Tous les comptes rendus sont disponibles.'
  if (displayed !== read) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-sm border border-red-300 bg-red-50 p-3">
        <p role="alert" className="text-sm font-semibold text-red-900">La radiologie vient de rendre ou de changer un compte rendu ou une image : relisez les examens ci-dessus.</p>
        <Button variant="outline" className="ml-auto" onClick={() => { setRead(displayed); setConfirming(false); seen.reset() }}>J’ai relu</Button>
      </div>
    )
  }
  const send = () => seen.mutate(
    { orderId: order.id, seen: items.map((i) => ({ id: i.id, status: i.status, version: i.version, files: reportedFiles(i).map((f) => f.id) })) },
    { onSettled: () => setConfirming(false) },
  )
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-sm border border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] p-3">
      <p className="text-sm font-semibold text-(--mod)">{withdrawn && 'Un fichier joint a été RETIRÉ (raison ci-dessus) : n’en tenez plus compte. '}{added && 'Une image ou un document a été ajouté après le compte rendu. '}{message}</p>
      {!confirming && (
        <Button variant="module" className="ml-auto" disabled={seen.isPending}
          onClick={() => (order.prescriber_id !== user?.userId ? setConfirming(true) : send())}>
          {seen.isPending ? 'Enregistrement…' : 'J’ai vu les comptes rendus'}
        </Button>
      )}
      {confirming && (
        <div role="group" aria-label="Confirmer : comptes rendus vus" className="w-full space-y-2">
          <p className="text-sm text-slate-800">
            Vous n’êtes pas le prescripteur{order.prescriber_name ? ` (${order.prescriber_name})` : ''}. Une fois marqués « vus », ces
            comptes rendus ne lui seront plus signalés. Pensez à le prévenir si nécessaire.
          </p>
          <div className="flex gap-2">
            <Button variant="module" disabled={seen.isPending} onClick={send}>{seen.isPending ? 'Enregistrement…' : 'Confirmer : j’ai vu'}</Button>
            {!seen.isPending && <Button variant="ghost" onClick={() => setConfirming(false)}>Annuler</Button>}
          </div>
        </div>
      )}
      {seen.error && <p role="alert" className="w-full text-sm text-red-800">{seen.error.message}</p>}
    </div>
  )
}
