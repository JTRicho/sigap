import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { useAppointments } from '../hooks/useAppointments'
import type { Appointment } from '../types'
import { appointmentWarning, dayOf, formatAppointmentAt, isUpcoming, TYPE_LABELS } from './appointmentDisplay'
import { appointmentPath, bookingPath } from './appointmentPaths'
import { CheckInButton } from './CheckInButton'
import { ReminderConsent } from './ReminderConsent'
import { StatusBadge } from './StatusBadge'

const PAST_SHOWN = 3

/** Encadré « Rendez-vous » de la fiche patient : ceux à venir, puis les derniers passés. */
export function PatientAppointmentsCard({ patientId, deceased }: { patientId: string; deceased: boolean }) {
  const { user } = useAuth()
  const canView = useCan('appointment.view')
  const manageAll = useCan('appointment.manage')
  const manageOwn = useCan('appointment.manage_own')
  const [all, setAll] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { data, isPending, isError, error } = useAppointments(user?.facilityId ?? '', { patientId }, canView)
  if (!canView || !user?.facilityId) return null
  const here = `/patients/${patientId}`
  const rows = data ?? []
  // « Absent » aujourd'hui reste en haut : il peut encore arriver en retard.
  const upcoming = rows.filter((a) => isUpcoming(a) || (a.status === 'NO_SHOW' && dayOf(a.starts_at) === todayIso()) || a.status === 'ARRIVED' || a.status === 'IN_PROGRESS')
  const others = rows.filter((a) => !upcoming.includes(a)).reverse()

  function item(a: Appointment) {
    const warning = appointmentWarning(a)
    return (
      <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        <Link to={appointmentPath(a.id, here)} className="font-medium text-(--mod) underline first-letter:uppercase">{formatAppointmentAt(a.starts_at)}</Link>
        <span className="text-slate-700">{a.practitioner_name} · {TYPE_LABELS[a.appointment_type]} : {a.reason}</span>
        {warning && (a.can_manage || a.status === 'COMPLETED') && <span className="text-xs font-semibold text-amber-900">{warning}</span>}
        <span className="ml-auto flex items-center gap-2"><StatusBadge status={a.status} /><CheckInButton appointment={a} onDone={setMessage} /></span>
      </li>
    )
  }

  return (
    <section aria-labelledby="appointments-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="appointments-title" className="mr-auto text-base font-semibold text-slate-800">Rendez-vous</h3>
        {(manageAll || manageOwn) && !deceased && (
          <Link to={bookingPath({ patientId, backTo: here })} className="text-sm text-(--mod) underline">Donner un rendez-vous</Link>
        )}
      </div>
      {message && <p role="status" className="mt-2 text-sm text-sky-900">{message}</p>}
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucun rendez-vous.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {upcoming.map(item)}
          {(all ? others : others.slice(0, PAST_SHOWN)).map(item)}
          {!all && others.length > PAST_SHOWN && (
            <li className="py-1.5">
              <button type="button" className="text-(--mod) underline" onClick={() => setAll(true)}>Voir les {others.length - PAST_SHOWN} plus anciens</button>
            </li>
          )}
        </ul>
      )}
      {!deceased && <div className="mt-3 border-t border-slate-100 pt-3"><ReminderConsent key={patientId} patientId={patientId} /></div>}
    </section>
  )
}
