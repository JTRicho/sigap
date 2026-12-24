import { useRef, useState } from 'react'
import type { UseMutationResult } from '@tanstack/react-query'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import type { Decision } from '../services/treasuryService'
import type { ConfirmedDocument } from '../types'

/** Qui a saisi, confirmé, refusé ou annulé. */
export function DocumentHistory({ d }: { d: ConfirmedDocument }) {
  return (
    <p className="text-xs text-slate-600">
      Saisi par {d.recorded_by_name ?? '—'} le {formatDayTime(d.recorded_at)}.
      {d.confirmed_at && ` Confirmé par ${d.confirmed_by_name ?? '—'} le ${formatDayTime(d.confirmed_at)}.`}
      {d.ended_at && ` ${d.status === 'REFUSED' ? 'Refusé' : 'Annulé'} par ${d.ended_by_name ?? '—'} le ${formatDayTime(d.ended_at)} : ${d.end_reason}`}
    </p>
  )
}

/** Boutons d'un règlement d'assureur ou d'un mouvement de fonds : confirmer, refuser, retirer, annuler. */
export function DocumentActions({ d, number, decide, cancelWarning = '' }: { d: ConfirmedDocument; number: string; cancelWarning?: string; decide: UseMutationResult<void, Error, Decision> }) {
  const { user } = useAuth()
  const records = useCan('treasury.record')
  const confirms = useCan('treasury.sign')
  const [ending, setEnding] = useState(false)
  const inFlight = useRef(false)
  const waiting = d.status === 'TO_CONFIRM'
  const canConfirm = waiting && confirms && d.recorded_by !== user?.userId
  const canEnd = waiting ? canConfirm || records : d.status === 'CONFIRMED' && confirms && d.recorded_by !== user?.userId
  if (!canEnd) return waiting ? <p className="text-sm text-slate-700">Attend la confirmation du directeur financier.</p> : null
  // Le directeur financier refuse ; le comptable retire sa propre saisie ; après confirmation, on annule.
  const decision = canConfirm ? 'REFUSED' : 'CANCELLED'
  const verb = canConfirm ? 'Refuser' : waiting ? 'Retirer' : 'Annuler'
  if (ending) {
    return (
      <ReasonForm title={`${verb} ${number}`} label="Motif" placeholder={waiting ? 'ex. montant différent du relevé' : 'ex. chèque rejeté par la banque'} submitLabel={verb} missing="Indiquez le motif."
        warning={waiting ? 'Ce document restera visible, sans effet. Il pourra être saisi de nouveau, corrigé.' : `S’il est déjà passé en comptabilité, une écriture d’annulation suivra toute seule. ${cancelWarning}`}
        action={{ mutateAsync: (reason) => decide.mutateAsync({ id: d.id, decision, reason }), isPending: decide.isPending, error: decide.error }} onDone={() => setEnding(false)} />
    )
  }
  return (
    <div className="space-y-1">
      {waiting && !canConfirm && <p className="text-sm text-slate-700">Attend la confirmation du directeur financier.</p>}
      <div className="flex flex-wrap gap-2">
        {canConfirm && (
          <Button variant="module" disabled={decide.isPending} aria-label={`Confirmer ${number}`} onClick={() => {
            if (inFlight.current) return
            inFlight.current = true
            decide.mutateAsync({ id: d.id, decision: 'CONFIRMED' }).catch(() => undefined).finally(() => { inFlight.current = false })
          }}>{decide.isPending ? 'Envoi…' : 'Confirmer'}</Button>
        )}
        <Button variant="outline" disabled={decide.isPending} aria-label={`${verb} ${number}`} onClick={() => { decide.reset(); setEnding(true) }}>{verb}…</Button>
      </div>
      {decide.error && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}
