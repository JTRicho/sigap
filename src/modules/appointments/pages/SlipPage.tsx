import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { useNow } from '@/modules/queue/hooks/useQueues'
import { dayOf, formatLongDay, formatTime, isUpcoming } from '../components/appointmentDisplay'
import { appointmentPath } from '../components/appointmentPaths'
import { useAppointments, useFacilityContact } from '../hooks/useAppointments'

/** Bulletin remis au patient. Ni motif ni service : d'autres peuvent le lire. */
export function SlipPage() {
  const { appointmentId = '' } = useParams()
  const { user } = useAuth()
  const { data, isPending, isError, error } = useAppointments(user?.facilityId ?? '', { appointmentId }, appointmentId !== '')
  const contact = useFacilityContact(user?.facilityId ?? '').data
  const now = useNow()
  const a = data?.[0]
  const printable = a !== undefined && isUpcoming(a) && Date.parse(a.starts_at) > now && a.patient_status !== 'DECEASED' && !a.practitioner_absent
  return (
    <ModulePage color="appointment" title="Bulletin de rendez-vous" icon="calendar"
      actions={printable ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={appointmentPath(appointmentId)} className="text-sm font-medium text-(--mod) underline">Retour au rendez-vous</Link>}>
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !a ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !a ? (
        <p className="text-slate-700">Ce rendez-vous est introuvable.</p>
      ) : !printable ? (
        <p className="text-slate-700">Ce rendez-vous n’est plus valable : aucun bulletin à imprimer.</p>
      ) : (
        <article className="sigap-print mx-auto max-w-md space-y-4 text-slate-900">
          <header className="border-b border-slate-300 pb-3 text-center">
            <p className="text-lg font-semibold">{DEMO_FACILITY_NAME}</p>
            {user?.facilityName && <p className="text-sm text-slate-600">{user.facilityName}</p>}
            {contact?.address && <p className="text-sm">{contact.address}</p>}
            {contact?.phone && <p className="text-sm">Tél. {contact.phone}</p>}
          </header>
          <p className="text-center text-sm">Rendez-vous de <strong>{a.last_name} {a.first_name}</strong></p>
          <div className="border-2 border-slate-800 p-4 text-center">
            <p className="text-xl font-semibold first-letter:uppercase">{formatLongDay(dayOf(a.starts_at))}</p>
            <p className="text-4xl font-bold">{formatTime(a.starts_at)}</p>
            <p className="mt-1">avec {a.practitioner_name}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Arrivez 15 minutes avant l’heure et présentez-vous à l’accueil.</li>
            <li>Apportez ce bulletin, votre carnet de santé et vos derniers résultats.</li>
            <li>Si vous ne pouvez pas venir, prévenez l’accueil{contact?.phone ? ` au ${contact.phone}` : ''} : une autre date vous sera donnée.</li>
          </ul>
          <p className="text-center text-xs text-slate-600">{a.appointment_number} · {a.patient_number}</p>
        </article>
      )}
    </ModulePage>
  )
}
