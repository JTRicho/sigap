import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { useAgendaServices, useSaveAgenda } from '../hooks/useAppointments'
import type { OpeningHours, Practitioner } from '../types'
import { isConflict } from './appointmentDisplay'
import { hoursError, WEEKDAYS } from './openingHours'

const DURATIONS = [10, 15, 20, 30, 40, 45, 60, 90, 120]
type Range = OpeningHours & { key: number }

/** Horaires de la semaine, service et durée habituelle d'un rendez-vous. */
export function AgendaForm({ practitioner: p, facilityId, onSaved }: { practitioner: Practitioner; facilityId: string; onSaved: (message: string) => void }) {
  const services = useAgendaServices(facilityId)
  const save = useSaveAgenda()
  const [serviceId, setServiceId] = useState(p.service_id ?? '')
  const [slot, setSlot] = useState(p.slot_minutes ?? 20)
  const [ranges, setRanges] = useState<Range[]>(() => p.hours.map((h, key) => ({ ...h, key })))
  const [error, setError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const conflict = isConflict(save.error)
  const hours = ranges.map(({ weekday, start, end }) => ({ weekday, start, end }))

  function edit(next: Range[]) {
    setError(null)
    setRanges(next)
  }
  const nextKey = () => Math.max(-1, ...ranges.map((r) => r.key)) + 1
  const change = (key: number, values: Partial<OpeningHours>) => edit(ranges.map((r) => (r.key === key ? { ...r, ...values } : r)))

  function copyMonday() {
    const monday = ranges.filter((r) => r.weekday === 1)
    let key = nextKey()
    edit([...ranges.filter((r) => r.weekday === 1 || r.weekday > 5), ...[2, 3, 4, 5].flatMap((weekday) => monday.map((r) => ({ ...r, weekday, key: key++ })))])
  }

  function submit() {
    if (!serviceId) return setError('Choisissez le service où le praticien reçoit.')
    const problem = hoursError(hours, slot)
    if (problem) return setError(problem)
    save.mutate({ practitionerId: p.practitioner_id, facilityId, serviceId, slotMinutes: slot, hours, updatedAt: p.updated_at, active: true },
      { onSuccess: () => onSaved('Horaires enregistrés. Les rendez-vous déjà donnés ne changent pas.') })
  }

  // On ferme avec les horaires enregistrés, pas avec une saisie en cours.
  function close() {
    save.mutate({ practitionerId: p.practitioner_id, facilityId, serviceId: p.service_id ?? '', slotMinutes: p.slot_minutes ?? 20, hours: p.hours, updatedAt: p.updated_at, active: false },
      { onSuccess: () => onSaved('Agenda fermé : aucun nouveau rendez-vous ne peut y être donné.') })
  }

  const time = 'min-h-9 rounded-sm border border-slate-300 bg-white px-2 py-1 font-mono text-sm'
  return (
    <form noValidate aria-label="Horaires de consultation" className="space-y-4 rounded-sm border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <h2 className="font-semibold text-(--mod)">Horaires de consultation</h2>
      {!p.receives ? (
        <p className="text-sm text-slate-800">Ce praticien ne reçoit plus dans l’établissement. Fermez son agenda, puis déplacez les rendez-vous restants.</p>
      ) : (
        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <SelectField label="Service où il reçoit" placeholder="— choisir —" value={serviceId} onChange={(e) => { setError(null); setServiceId(e.target.value) }}
              options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />
            <SelectField label="Durée d’un rendez-vous" value={String(slot)} onChange={(e) => { setError(null); setSlot(Number(e.target.value) || slot) }}
              options={[...new Set([...DURATIONS, slot])].sort((a, b) => a - b).map((d) => ({ value: String(d), label: `${d} min` }))} />
          </div>
          {services.isError && <p role="alert" className="text-sm text-red-800">Services non chargés : {services.error.message}</p>}
          <ul className="divide-y divide-slate-100">
            {WEEKDAYS.map((name, i) => {
              const list = ranges.filter((r) => r.weekday === i + 1)
              return (
                <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-1.5">
                  <span className="w-20 text-sm font-semibold text-slate-800">{name}</span>
                  {list.length === 0 && <span className="text-sm text-slate-600">ne reçoit pas</span>}
                  {list.map((r, n) => (
                    <span key={r.key} className="flex items-center gap-1 text-sm">
                      <input type="time" step={300} aria-label={`${name}, plage ${n + 1}, début`} className={time} value={r.start} onChange={(e) => change(r.key, { start: e.target.value })} />
                      à
                      <input type="time" step={300} aria-label={`${name}, plage ${n + 1}, fin`} className={time} value={r.end} onChange={(e) => change(r.key, { end: e.target.value })} />
                      <button type="button" aria-label={`Retirer la plage ${n + 1} du ${name.toLowerCase()}`} className="min-h-8 min-w-8 rounded-sm text-slate-600 hover:bg-slate-100"
                        onClick={() => edit(ranges.filter((x) => x.key !== r.key))}>✕</button>
                    </span>
                  ))}
                  <button type="button" aria-label={`Ajouter une plage le ${name.toLowerCase()}`} className="min-h-8 text-sm text-(--mod) underline"
                    onClick={() => edit([...ranges, { weekday: i + 1, start: list.length ? '15:00' : '08:00', end: list.length ? '18:00' : '12:00', key: nextKey() }])}>
                    + plage
                  </button>
                  {i === 0 && list.length > 0 && <button type="button" className="ml-auto min-h-8 text-sm text-(--mod) underline" onClick={copyMonday}>Mêmes heures du mardi au vendredi</button>}
                </li>
              )
            })}
          </ul>
        </fieldset>
      )}
      {(error ?? save.error) && (
        <p role="alert" className="text-sm text-red-800">
          {error ?? (conflict ? 'Ces horaires ont été modifiés entre-temps par quelqu’un d’autre.' : save.error?.message)}
          {conflict && <button type="button" className="ml-2 underline" onClick={() => onSaved('Voici les horaires actuels : refaites votre changement.')}>Voir les horaires actuels</button>}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {p.receives && !closing && (
          <Button type="submit" variant="module" disabled={save.isPending || conflict}>
            {save.isPending ? 'Enregistrement…' : p.agenda_id && !p.is_active ? 'Enregistrer et rouvrir l’agenda' : 'Enregistrer les horaires'}
          </Button>
        )}
        {p.agenda_id && p.is_active && (closing ? (
          <div className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>Fermer l’agenda de {p.display_name} ? Aucun nouveau rendez-vous ne pourra être donné. Ceux déjà donnés seront à déplacer.</p>
            <div className="flex gap-2">
              <Button variant="dark" disabled={save.isPending} onClick={close}>Fermer l’agenda</Button>
              <Button variant="outline" disabled={save.isPending} onClick={() => setClosing(false)}>Retour</Button>
            </div>
          </div>
        ) : <Button variant="outline" disabled={save.isPending} onClick={() => { save.reset(); setClosing(true) }}>Fermer l’agenda…</Button>)}
      </div>
    </form>
  )
}
