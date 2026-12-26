import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import type { SignOutStep } from '@/core/layout/AppShell'
import { moduleColorVar } from '@/core/navigation/modules'
import { Button } from '@/core/ui/Button'
import { addDays, formatAppointmentAt, formatTime } from '@/modules/appointments/components/appointmentDisplay'
import { useClockOut } from '../hooks/useSchedule'
import { listOwnAttendance } from '../services/scheduleService'
import type { AttendanceRow } from '../types'
import { currentPresence } from './scheduleDisplay'

/** Au-delà, on laisse partir : une panne ne garde personne connecté sur un poste partagé. */
const WAIT_MS = 3000

/** Présence en cours, relue au moment de quitter ; null si l'on n'est pas au travail ou si la base ne répond pas. */
async function readPresence(): Promise<AttendanceRow | null> {
  const today = todayIso()
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooLate = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS) })
  try {
    return await Promise.race([listOwnAttendance({ from: addDays(today, -2), to: today }).then(currentPresence), tooLate])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Avant de quitter : qui est au travail dit s'il a fini son service ou s'il revient. Les autres partent sans question. */
export const SignOutCheck: SignOutStep = ({ onLeave, onStay }) => {
  const canClock = useCan('hr.self')
  const [present, setPresent] = useState<AttendanceRow | null>(null)
  const clockOut = useClockOut()

  useEffect(() => {
    let active = true
    void (canClock ? readPresence() : Promise.resolve(null)).then((row) => {
      if (!active) return
      if (row) setPresent(row)
      else onLeave()
    })
    return () => { active = false }
    // Une seule lecture, à l'ouverture.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!present) return null
  const since = present.clocked_in_at as string
  const today = todayIso(new Date(since)) === todayIso()
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="sign-out-title" aria-describedby="sign-out-text"
        style={{ '--mod': moduleColorVar('hr') } as CSSProperties} className="w-full max-w-lg space-y-3 rounded-sm bg-white p-5 text-slate-900"
        onKeyDown={(e) => { if (e.key === 'Escape' && !clockOut.isPending) onStay() }}>
        <h2 id="sign-out-title" className="text-lg font-semibold text-(--mod)">Avez-vous terminé votre service ?</h2>
        <p id="sign-out-text">Vous êtes noté(e) au travail depuis <strong>{today ? formatTime(since) : formatAppointmentAt(since)}</strong>.
          {present.state === 'OVERDUE' && ' Si vous étiez déjà parti(e) sans le noter, ouvrez le pointage pour signaler l’oubli.'}</p>
        {clockOut.isError && <p role="alert" className="text-sm text-red-800">{clockOut.error.message}</p>}
        <div className="flex flex-col gap-2">
          <Button variant="module" autoFocus disabled={clockOut.isPending} onClick={() => clockOut.mutate(null, { onSuccess: onLeave })}>
            {clockOut.isPending ? 'Envoi…' : 'Oui, noter mon départ et quitter'}
          </Button>
          <Button variant="outline" disabled={clockOut.isPending} onClick={onLeave}>Non, je reviens : quitter seulement</Button>
          <Button variant="outline" disabled={clockOut.isPending} onClick={onStay}>Rester connecté(e)</Button>
        </div>
        <p className="text-sm text-slate-700">Un collègue prend la suite ? <Link to="/personnel/pointage" onClick={onStay} className="text-(--mod) underline">Ouvrir le pointage</Link> pour le noter.</p>
      </div>
    </div>
  )
}
