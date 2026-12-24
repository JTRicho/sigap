import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { AppointmentNav } from '../components/AppointmentNav'
import { formatLongDay, formatShortDay } from '../components/appointmentDisplay'
import { bookingPath, hoursPath } from '../components/appointmentPaths'
import { useFollowUps } from '../hooks/useAppointments'

/** Patients à revoir d'après leur dernière consultation, et qui n'ont pas encore de rendez-vous. */
export function FollowUpsPage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = useFollowUps(user?.facilityId ?? '')
  const today = todayIso()
  return (
    <ModulePage color="appointment" title="Contrôles à programmer" icon="calendar">
      <div className="space-y-4">
        <AppointmentNav />
        <p className="text-sm text-slate-700">Le praticien a demandé à revoir ces patients. Un patient quitte la liste quand il a un rendez-vous chez ce praticien, ou un contrôle vers cette date chez un collègue ; sinon 30 jours après la date prévue.</p>
        {isError && <p role="alert" className="text-sm text-red-800">{data ? 'Liste non actualisée : ' : ''}{error.message}</p>}
        {isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : data?.length === 0 ? (
          <p className="text-slate-700">Aucun contrôle à programmer.</p>
        ) : data && (
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-(--mod)"><th className="py-1 pr-3">À revoir le</th><th className="pr-3">Patient</th><th className="pr-3">Téléphone</th><th className="pr-3">Praticien</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((f) => (
                <tr key={`${f.patient_id}-${f.practitioner_id}`} className="align-top">
                  <td className="py-2 pr-3">
                    <span className="block first-letter:uppercase">{formatLongDay(f.due_date)}</span>
                    <span className="text-xs text-slate-600">demandé le {formatShortDay(f.requested_on)}</span>
                    {f.due_date < today && <strong className="block text-xs text-amber-900">Date dépassée : appelez le patient.</strong>}
                  </td>
                  <td className="py-2 pr-3">
                    <Link to={`/patients/${f.patient_id}`} className="font-medium text-slate-900 hover:underline">{f.last_name} {f.first_name}</Link>
                    <span className="block font-mono text-xs text-slate-600">{f.patient_number}</span>
                  </td>
                  <td className="py-2 pr-3">{f.phone ?? 'pas de téléphone'}</td>
                  <td className="py-2 pr-3">
                    {f.practitioner_name}
                    {!f.practitioner_bookable && (
                      <span className="block text-xs text-amber-900">
                        {f.practitioner_id === user?.userId ? <Link to={hoursPath(f.practitioner_id)} className="underline">Réglez d’abord vos horaires.</Link> : 'Ne reçoit pas sur rendez-vous : choisissez un collègue.'}
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    <Link aria-label={`Donner un rendez-vous à ${f.last_name} ${f.first_name}`}
                      to={bookingPath({ patientId: f.patient_id, practitionerId: f.practitioner_bookable ? f.practitioner_id : undefined, type: 'FOLLOW_UP', day: f.due_date > today ? f.due_date : undefined, backTo: '/rendez-vous/controles' })}
                      className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 font-medium text-white hover:brightness-95">Donner un rendez-vous</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
