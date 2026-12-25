import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { addDays, mondayOf } from '@/modules/appointments/components/appointmentDisplay'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { OVERTIME_LABELS, OVERTIME_TONES, WEEKLY_LIMIT, YEARLY_LIMIT } from '../components/leaveDisplay'
import { HrPage, Reveal } from '../components/Parts'
import { durationText } from '../components/scheduleDisplay'
import { WeekPicker } from '../components/WeekPicker'
import { useDecideOvertime, useOvertime } from '../hooks/useLeave'
import type { OvertimeRow } from '../types'

const cell = (minutes: number) => (minutes === 0 ? '—' : durationText(minutes))

/** Les cinq taux, tels qu'affichés : la base refuse si l'un d'eux a changé depuis. */
const rates = (r: OvertimeRow) => [r.minutes_12, r.minutes_35, r.minutes_50_day, r.minutes_50_night, r.minutes_100]

/** Heures supplémentaires de la semaine : calculées sur les pointages, acceptées par le responsable ou les RH. */
export function OvertimePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  // La semaine en cours n'est pas finie : on arrive sur la précédente.
  const [monday, setMonday] = useState(() => addDays(mondayOf(todayIso()), -7))
  const [refusing, setRefusing] = useState<OvertimeRow | null>(null)
  const query = useOvertime(facilityId, monday)
  const decide = useDecideOvertime()
  const refuse = useDecideOvertime()
  function close() {
    setRefusing(null)
    refuse.reset()
  }
  function showWeek(day: string) {
    setMonday(day)
    close()
    decide.reset()
  }
  return (
    <HrPage title="heures supplémentaires">
      <div className="space-y-4">
        <Hint><p>SIGAP compte les heures au-delà de 40 par semaine, d’après les pointages. Elles ne seront payées qu’une fois acceptées. Une heure fausse se corrige d’abord dans « Présences ».</p></Hint>
        <WeekPicker monday={monday} onChange={showWeek} />
        {refusing && (
          <Reveal on={refusing}>
            <ReasonForm key={refusing.employee_id} title="Refuser les heures" label="Pourquoi" placeholder="ex. heures pas demandées" submitLabel="Refuser" missing="Indiquez pourquoi vous refusez." warning={`${refusing.employee_name}, semaine du ${formatDate(monday)} : ${durationText(refusing.total)} ne seront pas payées. La personne lira votre motif.`}
              onDone={close} action={{ mutateAsync: (note) => refuse.mutateAsync({ employeeId: refusing.employee_id, monday, accept: false, note, minutes: rates(refusing), version: refusing.decided_version }), isPending: refuse.isPending, error: refuse.error }} />
          </Reveal>
        )}
        {decide.isError && <ErrorText>{decide.variables && `${query.data?.find((r) => r.employee_id === decide.variables.employeeId)?.employee_name ?? ''} : `}{decide.error.message}</ErrorText>}
        <Loaded query={query}>
          {(rows) => (rows.length === 0 ? <p className="text-slate-600">Aucune heure supplémentaire cette semaine.</p> : (
            <div className="overflow-x-auto">
              <table aria-label="Heures supplémentaires" className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-slate-600">{['Personne', 'Travail', '+12 %', '+35 %', '+50 % dimanche ou férié', '+50 % nuit', '+100 %', 'En tout', 'État'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}<th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.employee_id} className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-3 font-medium">{r.employee_name}{r.service_name && <span className="block text-xs font-normal text-slate-600">{r.service_name}</span>}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.worked)}</td><td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.minutes_12)}</td><td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.minutes_35)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.minutes_50_day)}</td><td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.minutes_50_night)}</td><td className="py-1.5 pr-3 whitespace-nowrap">{cell(r.minutes_100)}</td>
                      <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">{cell(r.total)}</td>
                      <td className="py-1.5 pr-3"><Badge tone={OVERTIME_TONES[r.state]}>{OVERTIME_LABELS[r.state]}</Badge>
                        {r.state === 'CHANGED' && r.decided_total !== null && <span className="block text-xs text-slate-600">Avant : {cell(r.decided_total)}</span>}
                        {r.decided_by_name && <span className="block text-xs text-slate-600">Par {r.decided_by_name}{r.decision_note && ` : ${r.decision_note}`}</span>}
                        {r.unfinished && <span className="block text-xs text-amber-900">Un départ n’est pas noté.</span>}
                        {r.worked > WEEKLY_LIMIT && <span className="block text-xs text-amber-900">Plus de 60 heures : au-delà du maximum légal.</span>}
                        {r.year_minutes + (r.state === 'APPROVED' ? 0 : r.total - (r.state === 'CHANGED' ? r.decided_total ?? 0 : 0)) > YEARLY_LIMIT && <span className="block text-xs text-amber-900">Plus de 240 heures cette année, celles-ci comprises : il faut l’accord de l’inspecteur du travail.</span>}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">
                        {r.can_decide && !r.unfinished && ['TO_DECIDE', 'CHANGED', 'REFUSED'].includes(r.state) && <Button variant="module" disabled={decide.isPending} aria-label={`Accepter les heures de ${r.employee_name}`} onClick={() => { close(); decide.mutate({ employeeId: r.employee_id, monday, accept: true, note: '', minutes: rates(r), version: r.decided_version }) }}>Accepter</Button>}
                        {r.can_decide && !r.unfinished && ['TO_DECIDE', 'CHANGED', 'APPROVED'].includes(r.state) && <Button variant="outline" className="ml-2" disabled={decide.isPending} aria-label={`Refuser les heures de ${r.employee_name}`} onClick={() => { decide.reset(); refuse.reset(); setRefusing({ ...r }) }}>Refuser</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Loaded>
      </div>
    </HrPage>
  )
}
