import { useState, type ReactNode } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { useNow } from '@/modules/queue/hooks/useQueues'
import { actionError, appointmentWarning, dayOf, formatAppointmentAt, isUpcoming, minutesBetween, sexAge, TYPE_LABELS } from '../components/appointmentDisplay'
import { appointmentPath, reschedulePath, slipPath } from '../components/appointmentPaths'
import { CancelForm, EditForm } from '../components/AppointmentForms'
import { CheckInButton } from '../components/CheckInButton'
import { ReminderConsent } from '../components/ReminderConsent'
import { reminderText } from '../components/reminderText'
import { StatusBadge } from '../components/StatusBadge'
import { useAppointments, useConfirmAppointment, useMarkNoShow, useReminders } from '../hooks/useAppointments'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-(--mod)">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  )
}

/** Un rendez-vous : ce qui est prévu, et les gestes possibles. */
export function AppointmentPage() {
  const { appointmentId = '' } = useParams()
  // Remise à zéro complète en passant à l'ancien ou au nouveau rendez-vous.
  return <AppointmentDetail key={appointmentId} appointmentId={appointmentId} />
}

function AppointmentDetail({ appointmentId }: { appointmentId: string }) {
  const { user } = useAuth()
  const canManageAll = useCan('appointment.manage')
  const [params] = useSearchParams()
  const location = useLocation()
  const query = useAppointments(user?.facilityId ?? '', { appointmentId }, appointmentId !== '')
  const confirm = useConfirmAppointment()
  const noShow = useMarkNoShow()
  const now = useNow()
  const facilityId = user?.facilityId ?? ''
  const [panel, setPanel] = useState<'edit' | 'cancel' | 'noShow' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const a = query.data?.[0]
  const day = a ? dayOf(a.starts_at) : ''
  const reminders = useReminders(facilityId, day, day)
  const state = reminders.data?.find((r) => r.appointment_id === appointmentId)
  // L'accord et le numéro se lisent déjà à côté.
  const reminder = a && !['ASK', 'REFUSED', 'BAD_PHONE'].includes(state?.plan ?? '') ? reminderText(state, a.status) : null
  const backTo = safeReturn(params.get('retour'), a ? `/rendez-vous?jour=${dayOf(a.starts_at)}` : '/rendez-vous')
  const given = (location.state as { given?: boolean } | null)?.given === true && message === null && a !== undefined && isUpcoming(a)
  const busy = confirm.isPending || noShow.isPending
  const target = a ? { id: a.id, updatedAt: a.updated_at } : { id: '', updatedAt: '' }
  const past = a !== undefined && Date.parse(a.starts_at) <= now
  const warning = a && (a.can_manage || a.status === 'COMPLETED') ? appointmentWarning(a) : null

  function start(next: 'edit' | 'cancel' | 'noShow') {
    confirm.reset()
    noShow.reset()
    setMessage(null)
    setPanel(next)
  }

  return (
    <ModulePage color="appointment" title={a ? `Rendez-vous ${a.appointment_number}` : 'Rendez-vous'} icon="calendar">
      {query.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : query.isError && !a ? (
        <p role="alert" className="text-red-800">{query.error.message}</p>
      ) : !a ? (
        <p className="text-slate-700">Ce rendez-vous est introuvable. <Link to="/rendez-vous" className="text-(--mod) underline">Retour à l’agenda</Link></p>
      ) : (
        <div className="max-w-4xl space-y-5">
          <Link to={backTo} className="text-sm text-(--mod) underline">Retour</Link>
          {given && (
            <p role="status" className="rounded-sm border border-green-300 bg-green-50 p-3 text-green-950">
              Rendez-vous enregistré. À dire au patient : <strong>{formatAppointmentAt(a.starts_at)}</strong>, avec {a.practitioner_name}.
              {!a.phone && ' Demandez-lui son téléphone et notez-le dans sa fiche : sans numéro, impossible de le rappeler la veille.'}
            </p>
          )}
          {message && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{message}</p>}
          {query.isError && <p role="alert" className="text-sm text-red-800">Non actualisé : {query.error.message}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-light text-(--mod) first-letter:uppercase">{formatAppointmentAt(a.starts_at)}</h2>
            <StatusBadge status={a.status} />
          </div>
          {warning && <p className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm font-semibold text-amber-950">{warning}</p>}
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Patient">
              <Link to={`/patients/${a.patient_id}`} className="font-medium underline">{a.last_name} {a.first_name}</Link>
              <span className="block text-sm text-slate-600"><span className="font-mono">{a.patient_number}</span> · {sexAge(a)}</span>
            </Field>
            <Field label="Téléphone">{a.phone ?? 'Pas de téléphone'}</Field>
            <Field label="Praticien">{a.practitioner_name}<span className="block text-sm text-slate-600">{a.service_name}</span></Field>
            <Field label="Type et durée">{TYPE_LABELS[a.appointment_type]}, {minutesBetween(a.starts_at, a.ends_at)} min</Field>
            <Field label="Motif">{a.reason}</Field>
            {a.notes && <Field label="Remarque">{a.notes}</Field>}
            <Field label="Donné le">{formatFullDayTime(a.created_at)}{a.created_by_name ? `, par ${a.created_by_name}` : ''}</Field>
            {a.confirmed_at && <Field label="Confirmé le">{formatFullDayTime(a.confirmed_at)}</Field>}
            {a.arrived_at && !isUpcoming(a) && <Field label="Arrivé le">{formatFullDayTime(a.arrived_at)}</Field>}
            {a.seen_by_name && <Field label="Vu par">{a.seen_by_name}</Field>}
            {a.cancelled_at && <Field label="Annulé">{formatFullDayTime(a.cancelled_at)}, par {a.cancel_origin === 'PATIENT' ? 'le patient' : 'la clinique'} : {a.cancel_reason}</Field>}
            {a.rescheduled_from_id && a.previous_starts_at && (
              <Field label="Remplace"><Link to={appointmentPath(a.rescheduled_from_id)} className="underline">le rendez-vous du {formatAppointmentAt(a.previous_starts_at)}</Link></Field>
            )}
            {a.replaced_by_id && a.replaced_starts_at && (
              <Field label="Remplacé par"><Link to={appointmentPath(a.replaced_by_id)} className="underline">le rendez-vous du {formatAppointmentAt(a.replaced_starts_at)}</Link></Field>
            )}
          </dl>
          {a.patient_status !== 'DECEASED' && (
            <div className="space-y-1 empty:hidden">
              {isUpcoming(a) && !past && <ReminderConsent patientId={a.patient_id} />}
              {reminder && <p className="text-sm text-slate-700">{reminder}</p>}
              {reminders.isError && <p role="alert" className="text-sm text-red-800">État du rappel non actualisé : {reminders.error.message}</p>}
            </div>
          )}

          {panel === 'edit' ? (
            <EditForm appointment={a} onClose={() => setPanel(null)} />
          ) : panel === 'cancel' ? (
            <CancelForm appointment={a} onClose={() => setPanel(null)} />
          ) : panel === 'noShow' ? (
            <div className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-4 text-sm">
              <p>Noter que <strong>{a.last_name} {a.first_name}</strong> n’est pas venu ? {dayOf(a.starts_at) === todayIso() ? 'Il pourra encore être noté « Arrivé » aujourd’hui, ou recevoir une nouvelle date.' : 'Il pourra recevoir une nouvelle date.'}</p>
              {noShow.error && <p role="alert" className="text-red-800">{actionError(noShow.error)}</p>}
              <div className="flex gap-2">
                <Button variant="dark" disabled={busy} onClick={() => noShow.mutate(target, { onSuccess: () => setPanel(null) })}>Noter absent</Button>
                <Button variant="outline" disabled={busy} onClick={() => setPanel(null)}>Retour</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-start gap-2 border-t border-slate-200 pt-4">
              <CheckInButton appointment={a} onDone={setMessage} />
              {a.can_manage && a.status === 'SCHEDULED' && a.patient_status !== 'DECEASED' && (
                <Button variant="dark" disabled={busy} onClick={() => confirm.mutate({ ...target, confirmed: true })}>Le patient confirme</Button>
              )}
              {a.can_manage && a.status === 'CONFIRMED' && (
                <Button variant="outline" disabled={busy} onClick={() => confirm.mutate({ ...target, confirmed: false })}>Retirer la confirmation</Button>
              )}
              {a.can_manage && (isUpcoming(a) || a.status === 'NO_SHOW') && !a.replaced_by_id && a.patient_status !== 'DECEASED' && !busy && (
                <Link to={reschedulePath(a.id, `${location.pathname}${location.search}`)}
                  className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                  {a.status === 'NO_SHOW' ? 'Donner une nouvelle date' : 'Déplacer'}
                </Link>
              )}
              {isUpcoming(a) && !past && a.patient_status !== 'DECEASED' && !a.practitioner_absent && (
                <Link to={slipPath(a.id)} className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                  Imprimer le bulletin
                </Link>
              )}
              {canManageAll && isUpcoming(a) && past && (
                <Button variant="outline" disabled={busy} onClick={() => start('noShow')}>Le patient n’est pas venu</Button>
              )}
              {a.can_manage && isUpcoming(a) && <Button variant="outline" disabled={busy} onClick={() => start('edit')}>Modifier le motif</Button>}
              {a.can_manage && isUpcoming(a) && <Button variant="outline" disabled={busy} onClick={() => start('cancel')}>Annuler le rendez-vous</Button>}
            </div>
          )}
          {confirm.error && panel === null && <p role="alert" className="text-sm text-red-800">{actionError(confirm.error)}</p>}
        </div>
      )}
    </ModulePage>
  )
}
