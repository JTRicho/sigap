import { useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useCheckIn } from '../hooks/useAppointments'
import type { Appointment } from '../types'
import { actionError, dayOf, isUpcoming } from './appointmentDisplay'

/**
 * Le bouton « Arrivé » a-t-il un sens ? Le jour même (un absent peut encore arriver en retard), ou un jour
 * passé resté sans suite : la base n'accepte alors que si ce praticien a bien vu le patient ce jour-là.
 */
function canArrive(a: Appointment): boolean {
  if (a.patient_status === 'DECEASED') return false
  const day = dayOf(a.starts_at)
  return day === todayIso() ? isUpcoming(a) || a.status === 'NO_SHOW' : day < todayIso() && isUpcoming(a)
}

interface Props {
  appointment: Appointment
  onDone?: (message: string) => void
}

/** L'accueil note l'arrivée : le patient entre dans la file d'attente. */
export function CheckInButton({ appointment: a, onDone }: Props) {
  const manage = useCan('appointment.manage')
  const queue = useCan('queue.manage')
  const checkIn = useCheckIn()
  if (!manage || !queue || !canArrive(a)) return null
  const past = dayOf(a.starts_at) < todayIso()
  const name = `${a.last_name} ${a.first_name}`
  return (
    <div>
      <Button variant="module" disabled={checkIn.isPending} aria-label={`Noter l’arrivée de ${name}`}
        onClick={() => checkIn.mutate({ id: a.id, updatedAt: a.updated_at }, { onSuccess: () => onDone?.(past ? `${name} : venue notée.` : `${name} : arrivée notée.`) })}>
        {checkIn.isPending ? 'Enregistrement…' : past ? 'Il est venu' : 'Arrivé'}
      </Button>
      {checkIn.error && <p role="alert" className="mt-1 max-w-64 text-xs text-red-800">
        {past && checkIn.error.message.startsWith('Ce rendez-vous n\'est pas prévu aujourd')
          ? 'Aucune consultation signée de ce praticien ce jour-là : s’il n’est pas venu, notez-le absent, ou déplacez le rendez-vous.'
          : actionError(checkIn.error)}
      </p>}
    </div>
  )
}
