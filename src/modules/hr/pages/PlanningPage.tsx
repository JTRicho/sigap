import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { addDays, formatShortDay, mondayOf } from '@/modules/appointments/components/appointmentDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { isAbsent } from '../components/leaveDisplay'
import { FORM, HrPage, Reveal } from '../components/Parts'
import { durationText, hoursText, legend, weekDays, weeklyMinutes } from '../components/scheduleDisplay'
import { useSubmit } from '../components/useSubmit'
import { WeekPicker } from '../components/WeekPicker'
import { useCopyWeek, usePlanShifts, useRemoveShift, useSchedule, useShiftTypes } from '../hooks/useSchedule'
import { useAbsences, useHolidays } from '../hooks/useLeave'
import type { Absence, Holiday, PlannedShift, ScheduleRow } from '../types'

/** Au-delà de 40 heures, ce sont des heures supplémentaires. */
const LEGAL_MINUTES = 40 * 60

function PlanForm({ rows, monday, start, onDone }: { rows: ScheduleRow[]; monday: string; start: { employeeId: string; day: string }; onDone: () => void }) {
  const types = useShiftTypes()
  const [employeeId, setEmployeeId] = useState(start.employeeId)
  const [typeId, setTypeId] = useState('')
  const [days, setDays] = useState<string[]>([start.day])
  // Un autre « + » pendant la saisie : même personne, le jour s'ajoute ; l'horaire choisi reste.
  const [seen, setSeen] = useState(start)
  if (start !== seen) {
    setSeen(start)
    setDays(start.employeeId === employeeId ? [...new Set([...days, start.day])] : [start.day])
    setEmployeeId(start.employeeId)
  }
  const plan = usePlanShifts()
  const { error, submit } = useSubmit()
  const message = error ?? plan.error?.message
  return (
    <form noValidate aria-label="Placer au planning" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!employeeId ? 'Choisissez la personne.' : !typeId ? 'Choisissez l’horaire.' : days.length === 0 ? 'Cochez au moins un jour.' : null, async () => {
        await plan.mutateAsync({ employeeId, shiftTypeId: typeId, dates: [...days].sort() })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Personne" placeholder="Choisir" value={employeeId} options={rows.filter((r) => r.can_plan).map((r) => ({ value: r.employee_id, label: `${r.employee_name} (${r.position_name})` }))} onChange={(e) => setEmployeeId(e.target.value)} />
        <SelectField label="Horaire" placeholder="Choisir" value={typeId} options={(types.data ?? []).filter((t) => t.is_active).map((t) => ({ value: t.id, label: `${t.name}, ${t.start_time.slice(0, 5)} à ${t.end_time.slice(0, 5)}` }))} onChange={(e) => setTypeId(e.target.value)} />
      </div>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="mb-1 font-semibold text-(--mod)">Jours de cette semaine</legend>
        {weekDays(monday).map((day) => (
          <label key={day} className="flex items-center gap-1.5">
            <input type="checkbox" checked={days.includes(day)} onChange={(e) => setDays(e.target.checked ? [...days, day] : days.filter((d) => d !== day))} /> {formatShortDay(day)}
          </label>
        ))}
      </fieldset>
      {types.isError && <ErrorText>{types.error.message}</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={plan.isPending}>{plan.isPending ? 'Envoi…' : 'Placer'}</Button>
        <Button variant="outline" disabled={plan.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function RemoveForm({ row, shift, onDone }: { row: ScheduleRow; shift: PlannedShift; onDone: () => void }) {
  const remove = useRemoveShift()
  const [started] = useState(() => Date.parse(shift.starts_at) <= Date.now())
  const text = `${row.employee_name}, ${shift.name.toLowerCase()} du ${formatDate(shift.date)} (${hoursText(shift.starts_at, shift.ends_at)})`
  if (started) {
    return (
      <ReasonForm title="Retirer du planning" label="Pourquoi" placeholder="ex. échange avec un collègue" submitLabel="Retirer" missing="Indiquez pourquoi vous retirez cet horaire." warning={`${text} : cet horaire a déjà commencé, il faut donc un motif.`}
        onDone={onDone} action={{ mutateAsync: (reason) => remove.mutateAsync({ id: shift.id, reason }), isPending: remove.isPending, error: remove.error }} />
    )
  }
  return (
    <div role="group" aria-label="Retirer du planning" className={FORM}>
      <p className="text-sm">Retirer {text} ?</p>
      {remove.isError && <ErrorText>{remove.error.message}</ErrorText>}
      <div className="flex gap-2">
        <Button variant="module" disabled={remove.isPending} onClick={() => remove.mutate({ id: shift.id, reason: '' }, { onSuccess: onDone })}>{remove.isPending ? 'Envoi…' : 'Retirer'}</Button>
        <Button variant="outline" disabled={remove.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </div>
  )
}

function Week({ rows, absences, holidays, monday, onPlan, onRemove }: { rows: ScheduleRow[]; absences: Absence[]; holidays: Holiday[]; monday: string; onPlan: (employeeId: string, day: string) => void; onRemove: (row: ScheduleRow, shift: PlannedShift) => void }) {
  const today = todayIso()
  const [now] = useState(() => Date.now())
  return (
    <div className="overflow-x-auto">
      <table aria-label="Planning" className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-600">
            <th className="py-2 pr-3 font-medium">Personne</th>
            {weekDays(monday).map((day) => <th key={day} aria-current={day === today ? 'date' : undefined} className={`px-1 py-2 text-center font-medium whitespace-nowrap ${day === today ? 'text-(--mod)' : ''}`}>{formatShortDay(day)}{holidays.filter((h) => h.holiday_date === day).map((h) => <span key={h.id} className="block text-xs font-normal whitespace-normal text-amber-900">{h.name}</span>)}</th>)}
            <th className="py-2 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const total = weeklyMinutes(r.shifts)
            return (
              <tr key={r.employee_id} className="border-b border-slate-100">
                <th scope="row" className="py-1.5 pr-3 font-medium">{r.employee_name}<span className="block text-xs font-normal text-slate-600">{[r.position_name, r.service_name].filter(Boolean).join(', ')}</span></th>
                {weekDays(monday).map((day) => {
                  const shifts = r.shifts.filter((s) => s.date === day)
                  const absent = isAbsent(absences, r.employee_id, day)
                  return (
                    <td key={day} className="px-1 py-1.5 text-center">
                      {shifts.map((s) => {
                        const title = `${s.name}, ${hoursText(s.starts_at, s.ends_at)}`
                        const style = 'inline-block min-w-8 rounded-sm bg-[color-mix(in_oklab,var(--mod)_14%,white)] px-1.5 py-0.5 font-semibold text-(--mod)'
                        // Personne ne retire son propre horaire une fois commencé : la base le refuse.
                        return r.can_plan && !(r.is_self && Date.parse(s.starts_at) <= now)
                          ? <button key={s.id} type="button" title={title} aria-label={`Retirer ${r.employee_name} le ${formatDate(day)} : ${title}`} className={`${style} hover:underline`} onClick={() => onRemove(r, s)}>{s.code}</button>
                          : <abbr key={s.id} title={title} className={`${style} no-underline`}>{s.code}</abbr>
                      })}
                      {absent && <span className="text-xs text-slate-600">Absent</span>}
                      {r.can_plan && !absent && !(r.is_self && day < today) && <button type="button" aria-label={`Placer ${r.employee_name} le ${formatDate(day)}`} className="ml-0.5 min-w-6 rounded-sm border border-dashed border-slate-300 px-1 text-slate-600 hover:border-(--mod) hover:text-(--mod)" onClick={() => onPlan(r.employee_id, day)}>+</button>}
                    </td>
                  )
                })}
                <td className={`py-1.5 text-right whitespace-nowrap ${total > LEGAL_MINUTES ? 'font-semibold text-amber-900' : ''}`}>{total > 0 ? durationText(total) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

type Open = { kind: 'PLAN'; employeeId: string; day: string } | { kind: 'REMOVE'; row: ScheduleRow; shift: PlannedShift }

/** Planning de la semaine : chacun lit le sien, un responsable celui de son équipe et le remplit, les RH et la direction celui de tous. */
export function PlanningPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [monday, setMonday] = useState(mondayOf(todayIso()))
  const [service, setService] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const query = useSchedule(facilityId, { from: monday, to: addDays(monday, 6) })
  const absences = useAbsences(facilityId, { from: monday, to: addDays(monday, 6) })
  const holidays = useHolidays({ from: monday, to: addDays(monday, 6) })
  const [confirmCopy, setConfirmCopy] = useState(false)
  const copy = useCopyWeek()
  function showWeek(day: string) {
    setMonday(day)
    setOpen(null)
    setConfirmCopy(false)
    copy.reset()
  }
  return (
    <HrPage title="planning">
      <div className="space-y-4">
        <WeekPicker monday={monday} onChange={showWeek} />
        <Loaded query={query}>
          {(all) => {
            const services = [...new Map(all.filter((r) => r.service_id).map((r) => [r.service_id as string, r.service_name ?? ''])).entries()].map(([value, label]) => ({ value, label }))
            const planned = all.filter((r) => r.can_plan).length
            const canPlan = planned > 0
            const rows = all.filter((r) => service === '' || (service === 'TEAM' ? r.can_plan : r.service_id === service))
            return (
              <>
                {canPlan && <Hint><p>Cliquez sur « + » pour placer quelqu’un, ou sur un horaire pour le retirer. Une case vide est un jour de repos. Un total en orange dépasse 40 heures : le reste compte en heures supplémentaires.</p></Hint>}
                <div className="flex flex-wrap items-end gap-3">
                  {all.length > 1 && <SelectField label="Afficher" className="w-64" placeholder="Tout le personnel" value={service} options={[...(canPlan ? [{ value: 'TEAM', label: 'Les personnes que je place' }] : []), ...services]} onChange={(e) => setService(e.target.value)} />}
                  {canPlan && !confirmCopy && monday >= mondayOf(todayIso()) && <Button variant="outline" onClick={() => { copy.reset(); setConfirmCopy(true) }}>Recopier la semaine d’avant</Button>}
                </div>
                {confirmCopy && (
                  <div role="group" aria-label="Recopier la semaine d’avant" className={FORM}>
                    <p className="text-sm">Recopier la semaine d’avant pour {planned === 1 ? 'la personne' : `les ${planned} personnes`} que vous placez, quel que soit le choix dans « Afficher » ? Les horaires déjà posés restent. Pour défaire, il faut retirer les horaires un par un.</p>
                    <div className="flex gap-2">
                      <Button variant="module" disabled={copy.isPending} onClick={() => copy.mutate({ facilityId, from: addDays(monday, -7), to: monday }, { onSettled: () => setConfirmCopy(false) })}>{copy.isPending ? 'Envoi…' : 'Recopier'}</Button>
                      <Button variant="outline" disabled={copy.isPending} onClick={() => setConfirmCopy(false)}>Revenir</Button>
                    </div>
                  </div>
                )}
                {copy.isError && <ErrorText>{copy.error.message}</ErrorText>}
                {copy.data && <p role="status" className="text-sm">{copy.data.copied} horaire{copy.data.copied > 1 ? 's' : ''} recopié{copy.data.copied > 1 ? 's' : ''}{copy.data.skipped > 0 && `, ${copy.data.skipped} laissé${copy.data.skipped > 1 ? 's' : ''} de côté (jour passé, place déjà prise, personne absente ou partie)`}.</p>}
                {open?.kind === 'PLAN' && <Reveal on={open}><PlanForm rows={all} monday={monday} start={open} onDone={() => setOpen(null)} /></Reveal>}
                {open?.kind === 'REMOVE' && <Reveal on={open}><RemoveForm key={open.shift.id} row={open.row} shift={open.shift} onDone={() => setOpen(null)} /></Reveal>}
                {(absences.error ?? holidays.error) && <ErrorText>{(absences.error ?? holidays.error)?.message}</ErrorText>}
                {rows.length === 0 ? <p className="text-slate-600">Aucun planning à afficher. Si c’est le vôtre qui manque, demandez aux ressources humaines de relier votre compte à votre dossier.</p>
                  : <Week rows={rows} absences={absences.data ?? []} holidays={(holidays.data ?? []).filter((h) => h.is_active)} monday={monday} onPlan={(employeeId, day) => setOpen({ kind: 'PLAN', employeeId, day })} onRemove={(row, shift) => setOpen({ kind: 'REMOVE', row, shift })} />}
                <p className="text-sm text-slate-700">{legend(rows.flatMap((r) => r.shifts)).join(' ; ')}</p>
              </>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
