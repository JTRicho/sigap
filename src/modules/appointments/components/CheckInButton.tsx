import { useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useCheckIn } from '../hooks/useAppointments'
import type { Appointment } from '../types'
import { dayOf, isUpcoming } from './appointmentDisplay'

/** Le bouton « Arrivé » a-t-il un sens ? Le jour même ; un patient noté absent peut encore arriver en retard. */
function canArrive(a: Appointment): boolean {
  return (isUpcoming(a) || a.status === 'NO_SHOW') && !a.replaced_by_id && a.patient_status !== 'DECEASED' && dayOf(a.starts_at) === todayIso()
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
  const name = `${a.last_name} ${a.first_name}`
  return (
    <div>
      <Button variant="module" disabled={checkIn.isPending} aria-label={`Noter l’arrivée de ${name}`}
        onClick={() => checkIn.mutate({ id: a.id, updatedAt: a.updated_at }, { onSuccess: () => onDone?.(`${name} : arrivée notée, envoyé dans la file d’attente.`) })}>
        {checkIn.isPending ? 'Enregistrement…' : 'Arrivé'}
      </Button>
      {checkIn.error && <p role="alert" className="mt-1 max-w-64 text-xs text-red-800">{checkIn.error.message}</p>}
    </div>
  )
}
