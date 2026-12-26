import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { moduleColorVar } from '@/core/navigation/modules'
import { Button } from '@/core/ui/Button'
import { dismiss, isDismissed } from '@/core/workspace/dismissedNotices'
import { addDays, formatAppointmentAt, formatTime } from '@/modules/appointments/components/appointmentDisplay'
import { useOwnEmployee } from '../hooks/useHr'
import { useClockIn, useOwnAttendance } from '../hooks/useSchedule'
import type { AttendanceRow } from '../types'
import { hoursText } from './scheduleDisplay'
import { serviceReminder, type Reminder } from './serviceReminder'

const CLOCK = '/personnel/pointage'

const shiftText = (s: AttendanceRow) => <strong>{s.shift_name?.toLowerCase()}, {hoursText(s.starts_at as string, s.ends_at as string)}</strong>

function reminderText(r: Reminder): ReactNode {
  switch (r.kind) {
    case 'EXPECTED': return <>Vous êtes au planning : {shiftText(r.shift)}. Pensez à noter votre prise de service.</>
    case 'LATER': return <>Vous êtes au planning aujourd’hui : {shiftText(r.shift)}. Notez votre prise de service en arrivant.</>
    case 'MISSED': return <>Vous étiez au planning aujourd’hui ({shiftText(r.shift)}), sans prise de service notée. Prévenez votre responsable, qui notera vos heures. Si vous prenez votre service maintenant, notez-le.</>
    case 'STILL_OPEN': return <>Votre arrivée du <strong>{formatAppointmentAt(r.since)}</strong> est encore ouverte : notez votre départ, ou signalez un oubli.</>
    case 'NOT_PLANNED': return <>Vous n’êtes pas au planning aujourd’hui. Si l’administration vous a demandé de travailler, notez votre prise de service.</>
  }
}

function Banner({ children, actions, onClose }: { children: ReactNode; actions?: ReactNode; onClose: () => void }) {
  return (
    <div role="status" style={{ '--mod': moduleColorVar('hr') } as CSSProperties}
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-sm border-l-8 border-(--mod) bg-white px-4 py-2.5 text-sm text-slate-900 shadow-lg">
      <div className="min-w-60 flex-1">{children}</div>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </div>
    </div>
  )
}

function Notice({ userId }: { userId: string }) {
  const today = todayIso()
  const { pathname } = useLocation()
  // Fermé pour cette connexion ; le lendemain, un écran resté ouvert le montre à nouveau.
  const key = `prise-de-service:${today}`
  const [closed, setClosed] = useState<string | null>(() => (isDismissed(userId, key) ? key : null))
  const own = useOwnEmployee(userId)
  const rows = useOwnAttendance({ from: addDays(today, -1), to: today })
  const clockIn = useClockIn()
  const [notedAt, setNotedAt] = useState<string | null>(null)
  // La confirmation s'efface seule : elle ne demande rien.
  useEffect(() => {
    if (!notedAt) return
    const timer = setTimeout(() => setNotedAt(null), 10_000)
    return () => clearTimeout(timer)
  }, [notedAt])
  function close() {
    dismiss(userId, key)
    setClosed(key)
    setNotedAt(null)
  }
  if (notedAt) return <Banner onClose={() => setNotedAt(null)}>Prise de service notée à <strong>{formatTime(notedAt)}</strong>. Bon service.</Banner>
  // Rien à dire sans dossier du personnel, ni sur l'écran de pointage, qui montre déjà tout.
  if (closed === key || !own.data || !rows.data || pathname === CLOCK) return null
  const reminder = serviceReminder(rows.data, today, rows.dataUpdatedAt)
  if (!reminder) return null
  return (
    <Banner onClose={close} actions={reminder.kind === 'STILL_OPEN' || reminder.kind === 'LATER'
      ? <Link to={CLOCK} className="text-(--mod) underline">Ouvrir le pointage</Link>
      : (
        <Button variant="module" disabled={clockIn.isPending} onClick={() => clockIn.mutate(false, { onSuccess: () => setNotedAt(new Date().toISOString()) })}>
          {clockIn.isPending ? 'Envoi…' : 'Je prends mon service'}
        </Button>
      )}>
      <p>{reminderText(reminder)}</p>
      {clockIn.isError && <p role="alert" className="text-red-800">{clockIn.error.message}</p>}
    </Banner>
  )
}

/** À la connexion : rappelle de noter la prise de service, ou dit qu'on n'est pas au planning. Une panne ne montre rien. */
export function ServiceNotice() {
  const { user } = useAuth()
  const canClock = useCan('hr.self')
  return user && canClock ? <Notice userId={user.userId} /> : null
}
