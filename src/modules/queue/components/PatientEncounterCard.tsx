import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { bookingPath } from '@/modules/appointments/components/appointmentPaths'
import { usePatientVisit } from '@/modules/emergency/hooks/useEmergency'
import { imagingExternalPath } from '@/modules/imaging/components/imagingPaths'
import { labExternalPath } from '@/modules/laboratory/components/labPaths'
import { useCancelEncounter, useNow, useOpenEncounter, useOpenEncounterMutation, useVisitTypes } from '../hooks/useQueues'
import { TICKET_STATUS_LABELS } from '../types'
import { formatWait } from './queueDisplay'
import { ReorientForm } from './ReorientForm'
import { unavailableText } from './visitTypes'

/** Choix de la liste qui ne sont pas des consultations : ils mènent à l'ordonnance extérieure. */
const EXTERNAL_LAB = 'external-lab'
const EXTERNAL_IMAGING = 'external-imaging'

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
  const canExternalLab = useCan('lab.request_external')
  const canExternalImaging = useCan('imaging.request_external')
  const canBook = useCan('appointment.manage')
  const visitTypes = useVisitTypes(canManage && data === null ? (user?.facilityId ?? '') : '')
  const [choice, setChoice] = useState('')
  const [reorienting, setReorienting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  if (!canView) return null

  const types = visitTypes.data ?? []
  const chosen = types.find((t) => t.id === choice)
  const unavailable = chosen ? unavailableText(chosen) : null
  const here = `/patients/${patientId}`
  const externalPath =
    choice === EXTERNAL_LAB ? labExternalPath(patientId, here) : choice === EXTERNAL_IMAGING ? imagingExternalPath(patientId, here) : null

  function handleOpen(event: FormEvent) {
    event.preventDefault()
    if (!user?.facilityId || externalPath) return
    setNotice(null)
    openMutation.mutate(
      { patientId, facilityId: user.facilityId, reason, priority: urgent ? 'URGENT' : 'NORMAL', visitTypeId: chosen?.id },
      { onSuccess: () => { setReason(''); setUrgent(false); setChoice('') } },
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
          {data.visitTypeName && <p className="font-medium text-slate-800">{data.visitTypeName}</p>}
          {data.encounter.reason && <p className="text-slate-600">Motif : {data.encounter.reason}</p>}
          {notice && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sky-900">{notice}</p>}
          {canManage && !emergency && !cancelling && !reorienting && (
            <div className="flex flex-wrap gap-2">
              {data.ticket && <Button variant="outline" onClick={() => { setNotice(null); setReorienting(true) }}>Réorienter</Button>}
              <Button variant="outline" onClick={() => setCancelling(true)}>Annuler la venue</Button>
            </div>
          )}
          {canManage && !emergency && reorienting && (
            <ReorientForm
              facilityId={data.encounter.facility_id}
              encounterId={data.encounter.id}
              currentTypeId={data.encounter.visit_type_id}
              patientName={`N° ${data.encounter.daily_number}`}
              onDone={(text) => { setReorienting(false); setNotice(text) }}
              onCancel={() => setReorienting(false)}
            />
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
          <SelectField
            label={urgent ? 'Type de venue' : 'Type de venue *'}
            className="w-72"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            required={!urgent && types.length > 0}
            disabled={visitTypes.isPending}
            placeholder={visitTypes.isPending ? 'Chargement…' : '— choisir —'}
            options={[
              ...types.map((t) => ({ value: t.id, label: t.name })),
              ...(canExternalLab ? [{ value: EXTERNAL_LAB, label: 'Examens de laboratoire (ordonnance extérieure)' }] : []),
              ...(canExternalImaging ? [{ value: EXTERNAL_IMAGING, label: 'Examens de radiologie (ordonnance extérieure)' }] : []),
            ]}
          />
          {externalPath ? (
            <>
              <Link to={externalPath}
                className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 font-medium text-white hover:brightness-95">
                Saisir l’ordonnance extérieure
              </Link>
              <p className="w-full text-slate-700">Sans consultation : le patient paie ses examens à la caisse, puis va au service d’examens.</p>
            </>
          ) : (
          <>
          <TextField
            label="Motif de la venue (facultatif)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="ex. fièvre, douleurs"
          />
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="size-4 accent-red-700" />
            Urgent
          </label>
          <Button type="submit" variant="module" disabled={openMutation.isPending || (visitTypes.isPending && !urgent)}>
            {unavailable ? 'Envoyer quand même en file d’attente' : 'Envoyer en file d’attente'}
          </Button>
          {unavailable && (
            <div role="status" className="w-full rounded-sm border border-amber-300 bg-amber-50 p-2 text-amber-950">
              <p>{unavailable} Prévenez le patient avant qu’il ne paie.</p>
              <p>
                Vous pouvez choisir un autre type de venue{canBook && (
                  <>, <Link to={bookingPath({ patientId, type: chosen?.kind, backTo: here })} className="font-medium underline">donner un rendez-vous</Link></>
                )}, ou l’envoyer quand même : un autre médecin présent pourra le recevoir.
              </p>
            </div>
          )}
          </>
          )}
          {visitTypes.isError && <p role="alert" className="w-full text-red-800">{visitTypes.error.message}</p>}
          {openMutation.error && <p role="alert" className="w-full text-red-800">{openMutation.error.message}</p>}
        </form>
      ) : (
        <p className="mt-2 text-sm text-slate-600">Pas de venue en cours.</p>
      )}
    </section>
  )
}
