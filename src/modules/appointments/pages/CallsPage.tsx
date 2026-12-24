import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { useNow } from '@/modules/queue/hooks/useQueues'
import { AppointmentNav } from '../components/AppointmentNav'
import { actionError, addDays, dayOf, formatShortDay, formatTime, isIsoDay, isUpcoming } from '../components/appointmentDisplay'
import { appointmentPath, reschedulePath } from '../components/appointmentPaths'
import { reminderText } from '../components/reminderText'
import { StatusBadge } from '../components/StatusBadge'
import { useAppointments, useConfirmAppointment, useReminders, useUnansweredCall } from '../hooks/useAppointments'
import type { Appointment, ReminderState } from '../types'

const DAYS_AHEAD = 7

type Group = 'special' | 'toCall' | 'noAnswer' | 'noPhone' | 'confirmed'
const GROUPS: { key: Group; title: string }[] = [
  { key: 'special', title: 'À régler d’abord' },
  { key: 'toCall', title: 'À appeler' },
  { key: 'noAnswer', title: 'Sans réponse, à rappeler' },
  { key: 'noPhone', title: 'Sans téléphone' },
  { key: 'confirmed', title: 'Confirmés' },
]

/** Décédé ou praticien absent : pas de simple confirmation, il y a autre chose à faire. */
const isSpecial = (a: Appointment) => a.patient_status === 'DECEASED' || a.practitioner_absent

function groupOf(a: Appointment): Group {
  if (isSpecial(a)) return 'special'
  if (a.status === 'CONFIRMED') return 'confirmed'
  if (!a.phone) return 'noPhone'
  return a.unanswered_calls > 0 ? 'noAnswer' : 'toCall'
}

/** Appeler les patients attendus le lendemain (ou un autre jour proche) pour savoir s'ils viennent. */
export function CallsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [params, setParams] = useSearchParams()
  // La page passe seule au jour suivant après minuit.
  const now = useNow()
  const tomorrow = addDays(todayIso(), 1)
  const query = useAppointments(facilityId, { from: tomorrow, to: addDays(tomorrow, DAYS_AHEAD - 1) })
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(tomorrow, i))
  const param = params.get('jour')
  const day = isIsoDay(param) && days.includes(param) ? param : tomorrow
  const reminders = useReminders(facilityId, day, day)
  const all = (query.data ?? []).filter((a) => a.can_manage)
  // Une ligne garde sa place tant qu'on ne reclasse pas : sinon la suivante monterait sous la souris
  // (double clic = mauvais patient confirmé), et un refus disparaîtrait avec elle.
  const [places, setPlaces] = useState<{ day: string; version: number; groups: Record<string, Group> }>({ day, version: 0, groups: {} })
  const placed = places.day === day ? places.groups : {}
  const unplaced = all.filter((a) => dayOf(a.starts_at) === day && isUpcoming(a) && !placed[a.id])
  if (places.day !== day || unplaced.length > 0) {
    setPlaces({ ...places, day, groups: { ...placed, ...Object.fromEntries(unplaced.map((a) => [a.id, groupOf(a)])) } })
  }
  // Un rendez-vous pris entre-temps s'ajoute à la fin de son groupe, sans décaler les autres.
  const order = Object.keys(placed)
  const rows = all.filter((a) => placed[a.id]).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const moved = rows.some((a) => !isUpcoming(a) || groupOf(a) !== placed[a.id])
  const here = `/rendez-vous/appels?jour=${day}`

  return (
    <ModulePage color="appointment" title="Appels de la veille" icon="calendar">
      <div className="space-y-4">
        <AppointmentNav />
        <div role="group" aria-label="Rendez-vous du" className="flex flex-wrap gap-1">
          {days.map((d) => {
            const count = all.filter((a) => dayOf(a.starts_at) === d && isUpcoming(a) && (a.status === 'SCHEDULED' || isSpecial(a))).length
            return (
              <button key={d} type="button" aria-pressed={d === day} onClick={() => setParams({ jour: d }, { replace: true })}
                className={`min-h-9 rounded-sm border px-3 text-sm ${d === day ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {d === tomorrow ? 'Demain ' : ''}{formatShortDay(d)}{count > 0 ? ` (${count})` : ''}
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto text-sm text-slate-700">Demandez à parler au patient lui-même. Si quelqu’un d’autre répond, ne dites ni le motif ni le service.</p>
          {moved && <Button variant="outline" onClick={() => setPlaces({ day, version: places.version + 1, groups: {} })}>Reclasser la liste</Button>}
        </div>
        {query.isError && <p role="alert" className="text-sm text-red-800">{query.data ? 'Liste non actualisée : ' : ''}{query.error.message}</p>}
        {reminders.isError && <p role="alert" className="text-sm text-red-800">État des rappels automatiques non actualisé : {reminders.error.message}</p>}
        {query.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : query.data && rows.length === 0 ? (
          <p className="text-slate-700">Aucun rendez-vous ce jour-là.</p>
        ) : GROUPS.map(({ key, title }) => {
          const list = rows.filter((a) => placed[a.id] === key)
          return list.length > 0 && (
            <section key={`${day}-${places.version}-${key}`} aria-label={title}>
              <h2 className="border-b border-slate-200 pb-1 font-semibold text-(--mod)">{title} ({list.length})</h2>
              <ul className="divide-y divide-slate-100">{list.map((a) => (
                <CallRow key={a.id} appointment={a} backTo={here} now={now} state={reminders.data?.find((r) => r.appointment_id === a.id)} />
              ))}</ul>
            </section>
          )
        })}
      </div>
    </ModulePage>
  )
}

function CallRow({ appointment: a, backTo, now, state }: { appointment: Appointment; backTo: string; now: number; state: ReminderState | undefined }) {
  const confirm = useConfirmAppointment()
  const call = useUnansweredCall()
  const busy = confirm.isPending || call.isPending
  const target = { id: a.id, updatedAt: a.updated_at }
  const deceased = a.patient_status === 'DECEASED'
  const reminder = reminderText(state, a.status)
  const open = isUpcoming(a)
  const waiting = open && a.status === 'SCHEDULED' && !deceased
  const name = `${a.last_name} ${a.first_name}`
  // Un double clic ne compte pas deux appels ; on peut en noter un autre une minute plus tard.
  const justCalled = a.last_call_at !== null && now - Date.parse(a.last_call_at) < 60_000
  const error = confirm.error ?? call.error

  const link = 'inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50'
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
      <Link to={appointmentPath(a.id, backTo)} className="w-12 font-mono font-semibold text-(--mod) underline">{formatTime(a.starts_at)}</Link>
      <div className="w-56">
        <Link to={`/patients/${a.patient_id}`} className="font-medium text-slate-900 hover:underline">{name}</Link>
        <span className="block text-xs text-slate-600">{a.practitioner_name}</span>
      </div>
      <div className="min-w-40 flex-1">
        {deceased ? <strong className="text-amber-900">Patient décédé : n’appelez pas, annulez.</strong>
          : a.phone ? <a href={`tel:${a.phone.replace(/[^\d+]/g, '')}`} className="text-base font-semibold text-slate-900">{a.phone}</a>
            : <span className="text-slate-600">Pas de téléphone dans la fiche</span>}
        {open && !deceased && a.practitioner_absent && <strong className="block text-xs text-amber-900">Praticien absent ou agenda fermé : proposez une autre date.</strong>}
        {a.last_call_at && <span className="block text-xs text-slate-700">{a.unanswered_calls} {a.unanswered_calls > 1 ? 'appels' : 'appel'} sans réponse, dernier : {formatFullDayTime(a.last_call_at)}</span>}
        {!deceased && reminder && (
          <span className="block text-xs text-slate-700">
            {reminder}{state?.plan === 'ASK' && <> (<Link to={appointmentPath(a.id, backTo)} className="text-(--mod) underline">le noter</Link>)</>}
          </span>
        )}
        {a.notes && <span className="block text-xs text-slate-600">{a.notes}</span>}
      </div>
      {a.status !== 'SCHEDULED' && <StatusBadge status={a.status} />}
      {open && (
        <div className="flex flex-wrap gap-2">
          {waiting && !a.practitioner_absent && (
            <Button variant="module" disabled={busy} aria-label={`${name} viendra`} onClick={() => { call.reset(); confirm.mutate({ ...target, confirmed: true }) }}>Viendra</Button>
          )}
          {waiting && a.phone && (
            <Button variant="outline" disabled={busy || justCalled} aria-label={`${name} : pas de réponse`} onClick={() => { confirm.reset(); call.mutate(target) }}>
              {justCalled ? 'Appel noté' : 'Pas de réponse'}
            </Button>
          )}
          {!deceased && <Link to={reschedulePath(a.id, backTo)} className={link}>Déplacer</Link>}
          <Link to={appointmentPath(a.id, backTo)} className={link}>Annuler…</Link>
        </div>
      )}
      {error && <p role="alert" className="w-full text-xs text-red-800">{actionError(error)}</p>}
    </li>
  )
}
