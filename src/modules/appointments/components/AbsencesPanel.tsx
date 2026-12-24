import { useState } from 'react'
import { Link } from 'react-router'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { isoToLocalInput, localInputToIso } from '@/modules/laboratory/components/labTime'
import { useAbsences, useAddAbsence, useCancelAbsence } from '../hooks/useAppointments'
import type { Absence } from '../types'
import { agendaPath } from './appointmentPaths'
import { addDays, formatAppointmentAt, formatLongDay, isIsoDay } from './appointmentDisplay'

/** « du lundi 4 au vendredi 8 janvier », ou avec les heures si l'absence ne couvre pas des jours entiers. */
function absenceLabel(a: Absence): string {
  const [from, to] = [isoToLocalInput(a.starts_at), isoToLocalInput(a.ends_at)]
  if (!from.endsWith('T00:00') || !to.endsWith('T00:00')) return `du ${formatAppointmentAt(a.starts_at)} au ${formatAppointmentAt(a.ends_at)}`
  const [first, last] = [from.slice(0, 10), addDays(to.slice(0, 10), -1)]
  return first === last ? `le ${formatLongDay(first)}, toute la journée` : `du ${formatLongDay(first)} au ${formatLongDay(last)} inclus`
}

/** Absences en cours ou à venir d'un praticien. */
export function AbsencesPanel({ practitionerId, facilityId }: { practitionerId: string; facilityId: string }) {
  const absences = useAbsences(practitionerId, facilityId)
  const add = useAddAbsence()
  const cancel = useCancelAbsence()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [partial, setPartial] = useState(false)
  const [startTime, setStartTime] = useState('08:00')
  const [endTime, setEndTime] = useState('12:00')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  // Une absence déjà commencée se note après coup.
  const oldest = addDays(todayIso(), -60)
  const max = addDays(todayIso(), 1090)

  function submit() {
    const last = to || from
    if (!isIsoDay(from) || !isIsoDay(last)) return setError('Indiquez le premier jour de l’absence.')
    if (last < from) return setError('Le dernier jour doit suivre le premier.')
    if (partial && (!startTime || !endTime)) return setError('Indiquez l’heure de début et de fin.')
    if (partial && last === from && endTime <= startTime) return setError('L’heure de fin doit suivre l’heure de début.')
    if (from < oldest) return setError('Le premier jour est trop ancien : vérifiez la date.')
    if (last < todayIso()) return setError('Cette absence est déjà finie : vérifiez les dates.')
    if (last > max) return setError('Le dernier jour est trop loin : vérifiez l’année.')
    setError(null)
    add.mutate({
      practitionerId, facilityId, reason,
      startsAt: localInputToIso(`${from}T${partial ? startTime : '00:00'}`),
      endsAt: localInputToIso(partial ? `${last}T${endTime}` : `${addDays(last, 1)}T00:00`),
    }, { onSuccess: () => { setFrom(''); setTo(''); setPartial(false); setReason('') } })
  }

  return (
    <section aria-labelledby="absences-title" className="space-y-3 rounded-sm border border-slate-200 p-4">
      <h2 id="absences-title" className="font-semibold text-(--mod)">Absences</h2>
      {absences.isError && <p role="alert" className="text-sm text-red-800">{absences.error.message}</p>}
      {absences.isPending ? <p className="text-sm text-slate-600">Chargement…</p> : absences.data?.length === 0 ? (
        <p className="text-sm text-slate-600">Aucune absence notée.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {(absences.data ?? []).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><span className="block first-letter:uppercase">{absenceLabel(a)}</span>{a.reason && <span className="block text-xs text-slate-600">{a.reason}</span>}
                <Link to={agendaPath(practitionerId, a.starts_at)} className="text-xs text-(--mod) underline">Voir l’agenda de cette semaine-là</Link>
              </span>
              {removing === a.id ? (
                <>
                  <Button variant="dark" disabled={cancel.isPending} onClick={() => cancel.mutate(a.id, { onSuccess: () => setRemoving(null) })}>Confirmer le retrait</Button>
                  <Button variant="outline" disabled={cancel.isPending} onClick={() => setRemoving(null)}>Retour</Button>
                </>
              ) : <Button variant="outline" onClick={() => { cancel.reset(); setRemoving(a.id) }}>Retirer</Button>}
            </li>
          ))}
        </ul>
      )}
      {cancel.error && <p role="alert" className="text-sm text-red-800">{cancel.error.message}</p>}
      <form noValidate aria-label="Noter une absence" className="space-y-3 border-t border-slate-200 pt-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={add.isPending} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Absent du" type="date" min={oldest} max={max} value={from} onChange={(e) => { setError(null); setFrom(e.target.value) }} />
            <TextField label="au (inclus)" type="date" min={from || todayIso()} max={max} value={to} onChange={(e) => { setError(null); setTo(e.target.value) }} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-(--mod)" checked={partial} onChange={(e) => { setError(null); setPartial(e.target.checked) }} />
            Préciser les heures
          </label>
          {partial && (
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Le premier jour, à partir de" type="time" value={startTime} onChange={(e) => { setError(null); setStartTime(e.target.value) }} />
              <TextField label="Le dernier jour, jusqu’à" type="time" value={endTime} onChange={(e) => { setError(null); setEndTime(e.target.value) }} />
            </div>
          )}
          <TextField label="Motif (facultatif)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          <p className="text-xs text-slate-600">Le motif n’est lu que par l’accueil et par le praticien. Pour prolonger une absence, notez-en une nouvelle, plus longue.</p>
        </fieldset>
        {(error ?? add.error) && <p role="alert" className="text-sm text-red-800">{error ?? add.error?.message}</p>}
        <Button type="submit" variant="module" disabled={add.isPending}>{add.isPending ? 'Enregistrement…' : 'Noter l’absence'}</Button>
      </form>
    </section>
  )
}
