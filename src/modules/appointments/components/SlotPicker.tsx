import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useNow } from '@/modules/queue/hooks/useQueues'
import { useSlots } from '../hooks/useAppointments'
import type { Slot } from '../types'
import { addDays, dayOf, formatShortDay, formatTime, isIsoDay, mondayOf } from './appointmentDisplay'

interface Props {
  practitionerId: string
  facilityId: string
  /** Un jour de la semaine affichée. */
  day: string
  onDayChange: (day: string) => void
  value: string
  onChange: (startsAt: string) => void
  disabled: boolean
}

/** Semaine d'un praticien : on clique sur une heure libre. Une heure prise reste possible, avec confirmation. */
export function SlotPicker({ practitionerId, facilityId, day, onDayChange, value, onChange, disabled }: Props) {
  const monday = mondayOf(day)
  const slots = useSlots(practitionerId, facilityId, monday, addDays(monday, 6))
  const thisWeek = mondayOf(todayIso())
  const now = useNow()
  const upcoming = (slots.data ?? []).filter((s) => Date.parse(s.starts_at) > now)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    .map((d) => ({ day: d, slots: upcoming.filter((s) => dayOf(s.starts_at) === d) }))
    .filter((d) => d.slots.length > 0)

  function slotButton(s: Slot) {
    const selected = value !== '' && Date.parse(value) === Date.parse(s.starts_at)
    const state = s.absent ? 'praticien absent' : s.taken ? 'déjà pris' : 'libre'
    return (
      <button key={s.starts_at} type="button" disabled={disabled || s.absent} aria-pressed={selected} title={state}
        aria-label={`${formatShortDay(dayOf(s.starts_at))} ${formatTime(s.starts_at)}, ${state}`}
        onClick={() => onChange(s.starts_at)}
        className={`min-h-8 rounded-sm border px-1 font-mono text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--mod) disabled:cursor-not-allowed ${
          selected ? 'border-(--mod) bg-(--mod) font-semibold text-white'
            : s.absent ? 'border-transparent bg-slate-100 text-slate-500 line-through'
              : s.taken ? 'border-slate-200 bg-slate-200 text-slate-600'
                : 'border-slate-300 bg-white text-slate-900 hover:border-(--mod)'}`}>
        {formatTime(s.starts_at)}
      </button>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" aria-label="Semaine précédente" disabled={disabled || monday <= thisWeek} onClick={() => onDayChange(addDays(monday, -7))}>‹</Button>
        <p aria-live="polite" className="text-sm font-semibold text-slate-800">Semaine du {formatShortDay(monday)} au {formatShortDay(addDays(monday, 6))}</p>
        <Button variant="outline" aria-label="Semaine suivante" disabled={disabled} onClick={() => onDayChange(addDays(monday, 7))}>›</Button>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Aller au
          <input type="date" min={todayIso()} max={addDays(todayIso(), 730)} disabled={disabled} className="min-h-9 rounded-sm border border-slate-300 px-2 py-1"
            // Entrée enverrait le formulaire avec l'heure déjà choisie dans une autre semaine.
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }}
            onChange={(e) => isIsoDay(e.target.value) && e.target.value >= todayIso() && e.target.value <= addDays(todayIso(), 730) && onDayChange(e.target.value)} />
        </label>
        <p className="ml-auto flex items-center gap-3 text-xs text-slate-700">
          <span><span className="mr-1 inline-block size-3 border border-slate-400 bg-white align-middle" />libre</span>
          <span><span className="mr-1 inline-block size-3 bg-slate-300 align-middle" />déjà pris</span>
          <span className="line-through">absent</span>
        </p>
      </div>
      {slots.isPending ? (
        <p className="mt-3 text-sm text-slate-600">Chargement des heures…</p>
      ) : slots.isError && !slots.data ? (
        <p role="alert" className="mt-3 text-sm text-red-800">{slots.error.message}</p>
      ) : days.length === 0 ? (
        <p className="mt-3 text-sm text-slate-700">Ce praticien ne reçoit plus cette semaine. Passez à la semaine suivante.</p>
      ) : (
        <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
          {days.map((d) => (
            <div key={d.day} className="min-w-28 flex-1">
              <h4 className="mb-1 text-center text-sm font-semibold text-(--mod)">{formatShortDay(d.day)}</h4>
              <div className="grid grid-cols-2 gap-1">{d.slots.map(slotButton)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
