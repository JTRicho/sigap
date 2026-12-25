import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { addDays, formatAppointmentAt, formatShortDay, formatTime, mondayOf } from '@/modules/appointments/components/appointmentDisplay'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { HrPage, Section } from '../components/Parts'
import { currentPresence, durationText, gapsText, hoursText, nextShift, STATE_LABELS, STATE_TONES } from '../components/scheduleDisplay'
import { useDirectory, useOwnEmployee } from '../hooks/useHr'
import { useClockIn, useClockOut, useOwnAttendance } from '../hooks/useSchedule'
import { useOwnOvertime } from '../hooks/useLeave'
import type { AttendanceRow } from '../types'

function ClockCard({ rows, employeeId, facilityId }: { rows: AttendanceRow[]; employeeId: string; facilityId: string }) {
  const directory = useDirectory(facilityId)
  const [handedTo, setHandedTo] = useState('')
  const clockIn = useClockIn()
  const clockOut = useClockOut()
  const present = currentPresence(rows)
  const next = nextShift(rows)
  // Arrivée d'un autre jour, ou service fini depuis longtemps : c'est peut-être un oubli.
  const since = present?.clocked_in_at ?? null
  const otherDay = since !== null && todayIso(new Date(since)) !== todayIso()
  const maybeForgotten = present?.state === 'OVERDUE' || otherDay
  const busy = clockIn.isPending || clockOut.isPending
  return (
    <div className="max-w-2xl space-y-3 rounded-sm border border-slate-300 p-4">
      {present ? (
        <>
          <p>Vous êtes au travail depuis <strong className="text-lg">{otherDay ? formatAppointmentAt(since as string) : formatTime(since as string)}</strong>{present.shift_name && `, ${present.shift_name.toLowerCase()} prévu ${hoursText(present.starts_at as string, present.ends_at as string)}`}.</p>
          <SelectField label="Je passe la suite à (si quelqu’un prend la relève)" className="max-w-md" placeholder="Aucune relève" value={handedTo} onChange={(e) => setHandedTo(e.target.value)}
            options={(directory.data ?? []).filter((d) => d.employee_id !== employeeId).map((d) => ({ value: d.employee_id, label: `${d.last_name} ${d.first_name} (${d.position_name})` }))} />
          {directory.isError && <ErrorText>{directory.error.message}</ErrorText>}
          {maybeForgotten && <p className="text-sm text-amber-900">Vous partez seulement maintenant ? Cliquez sur « Je pars ». Vous étiez déjà parti(e) sans pointer ? Cliquez sur « J’ai oublié mon départ, j’arrive » : votre responsable notera l’heure de l’oubli.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="module" disabled={busy} onClick={() => { clockIn.reset(); clockOut.mutate(handedTo || null, { onSuccess: () => setHandedTo('') }) }}>{clockOut.isPending ? 'Envoi…' : 'Je pars'}</Button>
            {maybeForgotten && <Button variant="outline" disabled={busy} onClick={() => { clockOut.reset(); clockIn.mutate(true) }}>J’ai oublié mon départ, j’arrive</Button>}
          </div>
        </>
      ) : (
        <>
          <p>{next ? <>{next.state === 'EXPECTED' ? 'Vous êtes attendu(e) depuis' : 'Prochain horaire :'} <strong>{formatAppointmentAt(next.starts_at as string)}</strong> ({next.shift_name?.toLowerCase()}).</> : 'Aucun horaire prévu dans les jours qui viennent.'}</p>
          <Button variant="module" disabled={busy} onClick={() => { clockOut.reset(); clockIn.mutate(false) }}>{clockIn.isPending ? 'Envoi…' : 'J’arrive'}</Button>
        </>
      )}
      {(clockIn.error ?? clockOut.error) && <ErrorText>{(clockIn.error ?? clockOut.error)?.message}</ErrorText>}
    </div>
  )
}

function OwnWeeks({ rows }: { rows: AttendanceRow[] }) {
  if (rows.length === 0) return <p className="text-slate-600">Ni horaire prévu, ni pointage.</p>
  return (
    <table aria-label="Mes horaires et pointages" className="w-full max-w-5xl text-left text-sm">
      <thead><tr className="border-b border-slate-200 text-slate-600">{['Jour', 'Prévu', 'Arrivée', 'Départ', 'Temps de travail', 'État'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.shift_id}-${r.attendance_id}`} className="border-b border-slate-100">
            <td className="py-1.5 pr-3 whitespace-nowrap">{formatShortDay(r.work_date)}</td>
            <td className="py-1.5 pr-3">{r.starts_at && r.ends_at ? `${r.shift_name}, ${hoursText(r.starts_at, r.ends_at)}` : '—'}</td>
            <td className="py-1.5 pr-3">{r.clocked_in_at ? formatTime(r.clocked_in_at) : '—'}</td><td className="py-1.5 pr-3">{r.clocked_out_at ? formatTime(r.clocked_out_at) : '—'}</td>
            <td className="py-1.5 pr-3">{r.worked_minutes === null ? '—' : durationText(r.worked_minutes)}</td>
            <td className="py-1.5"><Badge tone={STATE_TONES[r.state]}>{STATE_LABELS[r.state]}</Badge> {gapsText(r)}
              {r.handed_to_name && <span className="block text-xs text-slate-600">Suite prise par {r.handed_to_name}</span>}
              {r.correction_reason && <span className="block text-xs text-slate-600">Heures notées par {r.corrected_by_name ?? 'un responsable'} : {r.correction_reason}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Dernières semaines d'heures supplémentaires, avec la réponse du responsable. */
function OwnOvertime({ employeeId }: { employeeId: string }) {
  const query = useOwnOvertime(employeeId)
  return (
    <Loaded query={query}>
      {(rows) => (rows.length === 0 ? <p className="text-slate-600">Aucune pour l’instant. Votre responsable répond une fois la semaine finie.</p> : (
        <ul aria-label="Mes heures supplémentaires" className="max-w-4xl text-sm">
          {rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-baseline gap-2 border-b border-slate-100 py-1.5">
              <span>Semaine du {formatDate(w.week_start)}</span><strong className="font-semibold">{durationText(w.minutes_12 + w.minutes_35 + w.minutes_50_day + w.minutes_50_night + w.minutes_100)}</strong>
              <Badge tone={w.status === 'APPROVED' ? 'green' : 'red'}>{w.status === 'APPROVED' ? 'Acceptées' : 'Refusées'}</Badge>{w.decision_note && <span>{w.decision_note}</span>}
            </li>
          ))}
        </ul>
      ))}
    </Loaded>
  )
}

/** Arrivée et départ de la personne connectée, à l'heure du serveur. */
export function ClockPage() {
  const { user } = useAuth()
  const monday = mondayOf(todayIso())
  const own = useOwnEmployee(user?.userId ?? '')
  const query = useOwnAttendance({ from: addDays(monday, -14), to: addDays(monday, 13) })
  return (
    <HrPage title="pointage">
      <div className="space-y-6">
        <Hint><p>À la prise de service, cliquez sur « J’arrive ». À la fin, ou à la passation, cliquez sur « Je pars ». L’heure est celle de SIGAP. En cas d’oubli, prévenez votre responsable : lui ou les ressources humaines notent l’heure.</p></Hint>
        <Loaded query={own}>
          {(me) => (me ? (
            <Loaded query={query}>
              {(rows) => (
                <>
                  <ClockCard rows={rows} employeeId={me.id} facilityId={me.facility_id} />
                  <Section id="semaines" title={`Du ${formatDate(addDays(monday, -14))} au ${formatDate(addDays(monday, 13))}`}><OwnWeeks rows={rows} /></Section>
                  <Section id="heures-sup" title="Mes heures supplémentaires"><OwnOvertime employeeId={me.id} /></Section>
                </>
              )}
            </Loaded>
          ) : <p className="text-slate-600">Votre compte n’est pas encore relié à un dossier du personnel : demandez-le aux ressources humaines.</p>)}
        </Loaded>
      </div>
    </HrPage>
  )
}
