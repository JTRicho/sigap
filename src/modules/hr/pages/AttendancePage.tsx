import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { addDays, formatShortDay, formatTime, mondayOf } from '@/modules/appointments/components/appointmentDisplay'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { FORM, HrPage, Reveal } from '../components/Parts'
import { checkAttendance, durationText, gapsText, hoursText, STATE_LABELS, STATE_TONES, toLocalInput, toTimestamp } from '../components/scheduleDisplay'
import { useSubmit } from '../components/useSubmit'
import { WeekPicker } from '../components/WeekPicker'
import { useCancelAttendance, useSaveAttendance, useTeam, useTeamAttendance } from '../hooks/useSchedule'
import type { AttendanceRow, TeamMember } from '../types'

/** Heures notées par le responsable : oubli, panne, ou agent sans compte. */
function AttendanceForm({ team, row, onDone }: { team: TeamMember[]; row: AttendanceRow | null; onDone: () => void }) {
  const [first] = useState(row)
  const [d, setD] = useState({
    employeeId: first?.employee_id ?? '', reason: '',
    clockedIn: first?.clocked_in_at ? toLocalInput(first.clocked_in_at) : first?.starts_at ? toLocalInput(first.starts_at) : '',
    clockedOut: first?.clocked_out_at ? toLocalInput(first.clocked_out_at) : first?.state === 'MISSING' && first.ends_at ? toLocalInput(first.ends_at) : '',
  })
  const save = useSaveAttendance()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Noter des heures" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkAttendance(d), async () => {
        await save.mutateAsync({
          employeeId: d.employeeId, id: first?.attendance_id ?? null, clockedIn: toTimestamp(d.clockedIn), clockedOut: d.clockedOut ? toTimestamp(d.clockedOut) : null, reason: d.reason, updatedAt: first?.updated_at ?? null,
        })
        onDone()
      })
    }}>
      {first ? <p className="text-sm">{first.employee_name}, le {formatDate(first.work_date)}{first.starts_at && first.ends_at && ` : prévu ${hoursText(first.starts_at, first.ends_at)}`}. {!first.attendance_id && 'Les heures prévues sont déjà remplies : changez-les si la personne est venue à une autre heure.'}</p>
        : <SelectField label="Personne" className="max-w-md" placeholder="Choisir" value={d.employeeId} options={team.map((t) => ({ value: t.employee_id, label: `${t.employee_name}${t.has_account ? '' : ' (sans compte SIGAP)'}` }))} onChange={(e) => setD({ ...d, employeeId: e.target.value })} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Arrivée" type="datetime-local" value={d.clockedIn} onChange={(e) => setD({ ...d, clockedIn: e.target.value })} />
        <TextField label="Départ (vide si la personne est encore là)" type="datetime-local" value={d.clockedOut} onChange={(e) => setD({ ...d, clockedOut: e.target.value })} />
      </div>
      <TextField label="Pourquoi" maxLength={300} placeholder="ex. oubli de pointer, pas de compte SIGAP" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function CancelForm({ row, onDone }: { row: AttendanceRow; onDone: () => void }) {
  const cancel = useCancelAttendance()
  return (
    <ReasonForm title="Annuler le pointage" label="Pourquoi" placeholder="ex. pointé par erreur" submitLabel="Annuler le pointage" missing="Indiquez pourquoi vous annulez ce pointage."
      warning={`${row.employee_name}, le ${formatDate(row.work_date)} : ce pointage ne comptera plus. Il reste dans le journal.`} onDone={onDone}
      action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: row.attendance_id as string, reason }), isPending: cancel.isPending, error: cancel.error }} />
  )
}

type View = 'GAPS' | 'ALL'
const VIEWS: { value: View; label: string }[] = [{ value: 'GAPS', label: 'À vérifier' }, { value: 'ALL', label: 'Tout' }]
const hasGap = (r: AttendanceRow) => ['EXPECTED', 'MISSING', 'FORGOTTEN'].includes(r.state) || gapsText(r) !== ''

function exportRows(rows: AttendanceRow[], monday: string) {
  saveCsv(`presences-${monday}`, [
    ['Personne', (r) => r.employee_name], ['Service', (r) => r.service_name], ['Jour', (r) => formatDate(r.work_date)], ['Horaire', (r) => r.shift_name],
    ['Début prévu', (r) => r.starts_at && formatTime(r.starts_at)], ['Fin prévue', (r) => r.ends_at && formatTime(r.ends_at)],
    ['Arrivée', (r) => r.clocked_in_at && formatTime(r.clocked_in_at)], ['Départ', (r) => r.clocked_out_at && formatTime(r.clocked_out_at)], ['Minutes de travail', (r) => r.worked_minutes],
    ['Minutes de retard', (r) => r.late_minutes], ['Minutes avant la fin', (r) => r.early_minutes], ['État', (r) => STATE_LABELS[r.state]], ['Correction', (r) => r.correction_reason],
  ], rows)
}

type Open = { kind: 'EDIT'; row: AttendanceRow | null } | { kind: 'CANCEL'; row: AttendanceRow }

/** Présences de l'équipe : prévu, pointé, écarts et corrections. */
export function AttendancePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [monday, setMonday] = useState(mondayOf(todayIso()))
  const [view, setView] = useState<View>('GAPS')
  const [open, setOpen] = useState<Open | null>(null)
  const query = useTeamAttendance(facilityId, { from: monday, to: addDays(monday, 6) })
  const team = useTeam(facilityId)
  return (
    <HrPage title="présences">
      <div className="space-y-4">
        <Hint><p>Un retard ou un départ avant l’heure compte à partir de dix minutes. Pour un oubli ou un agent sans compte SIGAP, notez les heures à sa place : il verra votre nom et votre motif. Personne ne note ses propres heures.</p></Hint>
        <WeekPicker monday={monday} onChange={(day) => { setMonday(day); setOpen(null) }} />
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitch label="Présences affichées" value={view} options={VIEWS} onChange={setView} />
          {(team.data?.length ?? 0) > 0 && <Button variant="outline" onClick={() => setOpen({ kind: 'EDIT', row: null })}>Noter des heures</Button>}
          {(query.data?.length ?? 0) > 0 && <Button variant="outline" onClick={() => exportRows(query.data ?? [], monday)}>Exporter pour Excel</Button>}
        </div>
        {open?.kind === 'EDIT' && <Reveal key={`${open.row?.shift_id}-${open.row?.attendance_id}`}><AttendanceForm team={team.data ?? []} row={open.row} onDone={() => setOpen(null)} /></Reveal>}
        {open?.kind === 'CANCEL' && <Reveal key={open.row.attendance_id}><CancelForm row={open.row} onDone={() => setOpen(null)} /></Reveal>}
        <Loaded query={query}>
          {(all) => {
            const rows = view === 'ALL' ? all : all.filter(hasGap)
            if (rows.length === 0) return <p className="text-slate-600">{view === 'ALL' ? 'Ni horaire prévu, ni pointage cette semaine.' : 'Rien à vérifier cette semaine.'}</p>
            return (
              <table aria-label="Présences" className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-slate-600">{['Jour', 'Personne', 'Prévu', 'Arrivée', 'Départ', 'Temps de travail', 'État'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}<th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.shift_id}-${r.attendance_id}`} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{formatShortDay(r.work_date)}</td>
                      <td className="py-1.5 pr-3 font-medium">{r.employee_name}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.starts_at && r.ends_at ? hoursText(r.starts_at, r.ends_at) : '—'}</td>
                      <td className="py-1.5 pr-3">{r.clocked_in_at ? formatTime(r.clocked_in_at) : '—'}</td><td className="py-1.5 pr-3">{r.clocked_out_at ? formatTime(r.clocked_out_at) : '—'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.worked_minutes === null ? '—' : durationText(r.worked_minutes)}</td>
                      <td className="py-1.5 pr-3"><Badge tone={STATE_TONES[r.state]}>{STATE_LABELS[r.state]}</Badge> {gapsText(r)}
                        {r.correction_reason && <span className="block text-xs text-slate-600">Noté par {r.corrected_by_name ?? 'un responsable'} : {r.correction_reason}</span>}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">
                        {r.can_correct && r.state !== 'UPCOMING' && <button type="button" className="text-(--mod) underline" aria-label={`Noter les heures de ${r.employee_name} le ${formatDate(r.work_date)}`} onClick={() => setOpen({ kind: 'EDIT', row: r })}>{r.attendance_id ? 'Corriger' : 'Noter'}</button>}
                        {r.can_correct && r.attendance_id && <button type="button" className="ml-3 text-(--mod) underline" aria-label={`Annuler le pointage de ${r.employee_name} le ${formatDate(r.work_date)}`} onClick={() => setOpen({ kind: 'CANCEL', row: r })}>Annuler</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
