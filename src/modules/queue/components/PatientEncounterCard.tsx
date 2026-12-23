import { useState, type FormEvent } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { usePatientVisit } from '@/modules/emergency/hooks/useEmergency'
import { useCancelEncounter, useNow, useOpenEncounter, useOpenEncounterMutation } from '../hooks/useQueues'
import { TICKET_STATUS_LABELS } from '../types'
import { formatWait } from './queueDisplay'

/**
 * Encadré « Venue » de la fiche patient : où en est le patient aujourd'hui,
 * et pour l'accueil, envoi en file d'attente ou annulation de la venue.
 */
export function PatientEncounterCard({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const canView = useCan('queue.view')
  const canManage = useCan('queue.manage') && Boolean(user?.facilityId)
  const { data, isPending, isError, error } = useOpenEncounter(patientId)
  // Aux urgences : pas de file d'attente, et la venue se termine ou s'annule depuis les urgences.
  const { row: emergency } = usePatientVisit(patientId)
  const openMutation = useOpenEncounterMutation()
  const cancelMutation = useCancelEncounter()
  const now = useNow()
  const [reason, setReason] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  if (!canView) return null

  function handleOpen(event: FormEvent) {
    event.preventDefault()
    if (!user?.facilityId) return
    openMutation.mutate(
      { patientId, facilityId: user.facilityId, reason, priority: urgent ? 'URGENT' : 'NORMAL' },
      { onSuccess: () => { setReason(''); setUrgent(false) } },
    )
  }

  function handleCancel(event: FormEvent) {
    event.preventDefault()
    if (!data) return
    cancelMutation.mutate(
      { encounterId: data.encounter.id, reason: cancelReason },
      { onSuccess: () => { setCancelling(false); setCancelReason('') } },
    )
  }

  return (
    <section aria-labelledby="encounter-title" className="rounded-sm border border-slate-200 p-4">
      <h3 id="encounter-title" className="text-base font-semibold text-slate-800">Venue du jour</h3>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data ? (
        <div className="mt-2 space-y-3 text-sm">
          <p className="text-slate-800">
            <span className="font-mono font-semibold text-(--mod)">N° {data.encounter.daily_number}</span>
            {' · '}
            {data.ticket && data.queueName
              ? `${TICKET_STATUS_LABELS[data.ticket.status] ?? data.ticket.status} : ${data.queueName} (${formatWait(data.ticket.enqueued_at, now)})`
              : emergency ? 'Venue en cours aux urgences' : 'Venue en cours'}
            {data.encounter.priority === 'URGENT' && (
              <span className="ml-2 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">URGENT</span>
            )}
          </p>
          {data.encounter.reason && <p className="text-slate-600">Motif : {data.encounter.reason}</p>}
          {canManage && !emergency && !cancelling && (
            <Button variant="outline" onClick={() => setCancelling(true)}>Annuler la venue</Button>
          )}
          {canManage && !emergency && cancelling && (
            <form onSubmit={handleCancel} className="flex flex-wrap items-end gap-2">
              <TextField
                label="Motif de l’annulation *"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                maxLength={200}
                required
              />
              <Button type="submit" variant="dark" disabled={cancelMutation.isPending}>Confirmer l’annulation</Button>
              <Button type="button" variant="outline" onClick={() => setCancelling(false)}>Garder la venue</Button>
            </form>
          )}
          {cancelMutation.error && <p role="alert" className="text-red-800">{cancelMutation.error.message}</p>}
        </div>
      ) : canManage ? (
        <form onSubmit={handleOpen} className="mt-2 flex flex-wrap items-end gap-3 text-sm">
          <TextField
            label="Motif de la venue"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="ex. fièvre, contrôle"
          />
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="size-4 accent-red-700" />
            Urgent
          </label>
          <Button type="submit" variant="module" disabled={openMutation.isPending}>Envoyer en file d’attente</Button>
          {openMutation.error && <p role="alert" className="w-full text-red-800">{openMutation.error.message}</p>}
        </form>
      ) : (
        <p className="mt-2 text-sm text-slate-600">Pas de venue en cours.</p>
      )}
    </section>
  )
}
