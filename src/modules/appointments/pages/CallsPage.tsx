import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { useNow } from '@/modules/queue/hooks/useQueues'
import { AppointmentNav } from '../components/AppointmentNav'
import { actionError, addDays, dayOf, formatShortDay, formatTime, isIsoDay, isUpcoming } from '../components/appointmentDisplay'
import { appointmentPath, reschedulePath } from '../components/appointmentPaths'
import { useAppointments, useConfirmAppointment, useUpdateAppointment } from '../hooks/useAppointments'
import type { Appointment } from '../types'

const NO_ANSWER = 'pas de réponse'
const DAYS_AHEAD = 7

/** Appeler les patients attendus le lendemain (ou un autre jour proche) pour savoir s'ils viennent. */
export function CallsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [params, setParams] = useSearchParams()
  // La page passe seule au jour suivant après minuit.
  useNow()
  const tomorrow = addDays(todayIso(), 1)
  const query = useAppointments(facilityId, { from: tomorrow, to: addDays(tomorrow, DAYS_AHEAD - 1) })
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(tomorrow, i))
  const param = params.get('jour')
  const day = isIsoDay(param) && days.includes(param) ? param : tomorrow
  const all = (query.data ?? []).filter((a) => isUpcoming(a) && a.can_manage)
  const rows = all.filter((a) => dayOf(a.starts_at) === day)
  // Décédé ou praticien absent : pas de simple confirmation, il y a autre chose à faire.
  const special = rows.filter((a) => a.patient_status === 'DECEASED' || a.practitioner_absent)
  const normal = rows.filter((a) => !special.includes(a))
  const waiting = normal.filter((a) => a.status === 'SCHEDULED')
  const noAnswer = waiting.filter((a) => a.phone && a.notes?.includes(NO_ANSWER))
  const toCall = waiting.filter((a) => a.phone && !noAnswer.includes(a))
  const noPhone = waiting.filter((a) => !a.phone)
  const confirmed = normal.filter((a) => a.status === 'CONFIRMED')
  const here = `/rendez-vous/appels?jour=${day}`

  const group = (title: string, list: Appointment[]) => list.length > 0 && (
    <section aria-label={title}>
      <h2 className="border-b border-slate-200 pb-1 font-semibold text-(--mod)">{title} ({list.length})</h2>
      <ul className="divide-y divide-slate-100">{list.map((a) => <CallRow key={a.id} appointment={a} backTo={here} />)}</ul>
    </section>
  )

  return (
    <ModulePage color="appointment" title="Appels de la veille" icon="calendar">
      <div className="space-y-4">
        <AppointmentNav />
        <div role="group" aria-label="Rendez-vous du" className="flex flex-wrap gap-1">
          {days.map((d) => {
            const count = all.filter((a) => dayOf(a.starts_at) === d && a.status === 'SCHEDULED').length
            return (
              <button key={d} type="button" aria-pressed={d === day} onClick={() => setParams({ jour: d }, { replace: true })}
                className={`min-h-9 rounded-sm border px-3 text-sm ${d === day ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {d === tomorrow ? 'Demain ' : ''}{formatShortDay(d)}{count > 0 ? ` (${count})` : ''}
              </button>
            )
          })}
        </div>
        <p className="text-sm text-slate-700">Demandez à parler au patient lui-même. Si quelqu’un d’autre répond, ne dites ni le motif ni le service.</p>
        {query.isError && <p role="alert" className="text-sm text-red-800">{query.data ? 'Liste non actualisée : ' : ''}{query.error.message}</p>}
        {query.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : query.data && rows.length === 0 ? (
          <p className="text-slate-700">Aucun rendez-vous ce jour-là.</p>
        ) : (
          <>
            {group('À régler d’abord', special)}
            {group('À appeler', toCall)}
            {group('Sans réponse, à rappeler', noAnswer)}
            {group('Sans téléphone', noPhone)}
            {group('Confirmés', confirmed)}
          </>
        )}
      </div>
    </ModulePage>
  )
}

function CallRow({ appointment: a, backTo }: { appointment: Appointment; backTo: string }) {
  const confirm = useConfirmAppointment()
  const update = useUpdateAppointment()
  const [last, setLast] = useState<'confirm' | 'update' | null>(null)
  const busy = confirm.isPending || update.isPending
  const target = { id: a.id, updatedAt: a.updated_at }
  const deceased = a.patient_status === 'DECEASED'
  const error = last === 'confirm' ? confirm.error : last === 'update' ? update.error : null

  function noAnswer() {
    setLast('update')
    const now = new Date()
    const [, month, date] = todayIso(now).split('-')
    const call = `Appelé le ${date}/${month} à ${formatTime(now.toISOString())} : ${NO_ANSWER}.`
    update.mutate({ ...target, type: a.appointment_type, reason: a.reason, notes: a.notes ? `${a.notes} ${call}` : call })
  }

  const link = 'inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50'
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
      <Link to={appointmentPath(a.id, backTo)} className="w-12 font-mono font-semibold text-(--mod) underline">{formatTime(a.starts_at)}</Link>
      <div className="w-60">
        <Link to={`/patients/${a.patient_id}`} className="font-medium text-slate-900 hover:underline">{a.last_name} {a.first_name}</Link>
        <span className="block text-xs text-slate-600">{a.practitioner_name}</span>
      </div>
      <div className="min-w-40 flex-1">
        {deceased ? <strong className="text-amber-900">Patient décédé : n’appelez pas, annulez.</strong>
          : a.phone ? <a href={`tel:${a.phone.replace(/[^\d+]/g, '')}`} className="text-base font-semibold text-slate-900">{a.phone}</a>
            : <span className="text-slate-600">Pas de téléphone dans la fiche</span>}
        {!deceased && a.practitioner_absent && <strong className="block text-xs text-amber-900">Praticien absent ou agenda fermé : proposez une autre date.</strong>}
        {a.notes && <span className="block text-xs text-slate-600">{a.notes}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!deceased && !a.practitioner_absent && a.status === 'SCHEDULED' && (
          <Button variant="module" disabled={busy} aria-label={`${a.last_name} ${a.first_name} viendra`}
            onClick={() => { setLast('confirm'); confirm.mutate({ ...target, confirmed: true }) }}>Viendra</Button>
        )}
        {!deceased && a.phone && a.status === 'SCHEDULED' && <Button variant="outline" disabled={busy} aria-label={`${a.last_name} ${a.first_name} : pas de réponse`} onClick={noAnswer}>Pas de réponse</Button>}
        {!deceased && <Link to={reschedulePath(a.id, backTo)} className={link}>Déplacer</Link>}
        <Link to={appointmentPath(a.id, backTo)} className={link}>Annuler…</Link>
      </div>
      {error && <p role="alert" className="w-full text-xs text-red-800">{actionError(error)}</p>}
    </li>
  )
}
