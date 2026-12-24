import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { useNow } from '@/modules/queue/hooks/useQueues'
import {
  addDays, appointmentWarning, dayOf, formatLongDay, formatTime, isIsoDay, isUpcoming, mondayOf, sexAge, TYPE_LABELS,
} from '../components/appointmentDisplay'
import { appointmentPath, bookingPath } from '../components/appointmentPaths'
import { AppointmentNav } from '../components/AppointmentNav'
import { CheckInButton } from '../components/CheckInButton'
import { StatusBadge } from '../components/StatusBadge'
import { useAppointments, usePractitioners } from '../hooks/useAppointments'
import type { Appointment } from '../types'

const isClosed = (a: Appointment) => a.status === 'CANCELLED' || a.status === 'RESCHEDULED'

/** Agenda du jour ou de la semaine : tous les praticiens pour l'accueil, d'abord le sien pour un praticien. */
export function AgendaPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const manageAll = useCan('appointment.manage')
  const manageOwn = useCan('appointment.manage_own')
  const [params, setParams] = useSearchParams()
  const [message, setMessage] = useState<string | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  // Un poste laissé allumé passe tout seul au jour suivant.
  useNow()
  const dayParam = params.get('jour')
  const day = isIsoDay(dayParam) ? dayParam : todayIso()
  const week = params.get('vue') === 'semaine'
  const chosen = params.get('praticien') ?? (manageOwn && !manageAll ? (user?.userId ?? '') : 'tous')
  const practitionerId = chosen === 'tous' ? '' : chosen
  const from = week ? mondayOf(day) : day
  const to = week ? addDays(from, 6) : day
  const practitioners = usePractitioners(facilityId)
  const agenda = useAppointments(facilityId, { from, to, practitionerId: practitionerId || undefined })
  const rows = agenda.data ?? []
  const shown = showClosed ? rows : rows.filter((a) => !isClosed(a))
  const closedCount = rows.filter(isClosed).length
  const expected = rows.filter(isUpcoming).length
  const days = Array.from({ length: week ? 7 : 1 }, (_, i) => addDays(from, i))
  const here = `/rendez-vous${params.size > 0 ? `?${params.toString()}` : ''}`

  function change(values: Record<string, string>) {
    setMessage(null)
    setParams((old) => {
      const next = new URLSearchParams(old)
      for (const [key, value] of Object.entries(values)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      return next
    }, { replace: true })
  }

  const step = week ? 7 : 1
  const field = 'min-h-9 rounded-sm border border-slate-300 bg-white px-2 py-1 text-sm'
  return (
    <ModulePage color="appointment" title="Rendez-vous" icon="calendar">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-4">
          <AppointmentNav />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" aria-label={week ? 'Semaine précédente' : 'Jour précédent'} onClick={() => change({ jour: addDays(day, -step) })}>‹</Button>
            <Button variant="outline" onClick={() => change({ jour: '' })}>Aujourd’hui</Button>
            <Button variant="outline" aria-label={week ? 'Semaine suivante' : 'Jour suivant'} onClick={() => change({ jour: addDays(day, step) })}>›</Button>
            <input type="date" aria-label="Aller au jour" value={day} className={field} onChange={(e) => isIsoDay(e.target.value) && change({ jour: e.target.value })} />
            <div role="group" aria-label="Période affichée" className="flex">
              {[{ key: '', label: 'Jour' }, { key: 'semaine', label: 'Semaine' }].map((v) => (
                <button key={v.label} type="button" aria-pressed={week === (v.key !== '')} onClick={() => change({ vue: v.key })}
                  className={`min-h-9 border px-3 text-sm font-medium first:rounded-l-sm last:rounded-r-sm ${week === (v.key !== '') ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                  {v.label}
                </button>
              ))}
            </div>
            <select aria-label="Praticien" className={field} value={chosen} onChange={(e) => change({ praticien: e.target.value })}>
              <option value="tous">Tous les praticiens</option>
              {practitionerId && !practitioners.data?.some((p) => p.practitioner_id === practitionerId) && (
                <option value={practitionerId}>{practitionerId === user?.userId ? 'Mon agenda' : 'Praticien choisi'}</option>
              )}
              {(practitioners.data ?? []).map((p) => <option key={p.practitioner_id} value={p.practitioner_id}>{p.display_name}</option>)}
            </select>
            {(manageAll || manageOwn) && (
              <Link to={bookingPath({ practitionerId: practitionerId || undefined, day, backTo: here })}
                className="ml-auto inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95">
                Donner un rendez-vous
              </Link>
            )}
          </div>
          {message && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{message}</p>}
          {practitioners.isError && <p role="alert" className="text-sm text-red-800">Liste des praticiens non chargée : {practitioners.error.message}</p>}
          {agenda.isError && agenda.data && <p role="alert" className="text-sm text-red-800">Agenda non actualisé : {agenda.error.message}</p>}
          {agenda.isPending ? (
            <p className="text-slate-600">Chargement…</p>
          ) : agenda.isError && !agenda.data ? (
            <p role="alert" className="text-red-800">{agenda.error.message}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
                <p>{rows.length - closedCount} rendez-vous, dont {expected} encore {expected > 1 ? 'attendus' : 'attendu'}.</p>
                {closedCount > 0 && (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-(--mod)" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
                    Montrer les annulés et déplacés ({closedCount})
                  </label>
                )}
              </div>
              {days.map((d) => {
                const list = shown.filter((a) => dayOf(a.starts_at) === d)
                if (week && list.length === 0) return null
                return (
                  <section key={d} aria-labelledby={`day-${d}`}>
                    <h2 id={`day-${d}`} className="border-b border-slate-200 pb-1 font-semibold text-(--mod) first-letter:uppercase">{formatLongDay(d)}</h2>
                    {list.length === 0 ? (
                      <p className="py-3 text-slate-600">Aucun rendez-vous ce jour.</p>
                    ) : (
                      <table className="w-full text-left text-sm">
                        <thead className="sr-only">
                          <tr><th>Heure</th><th>Patient</th><th>Praticien</th><th>Motif</th><th>Statut</th><th>Arrivée</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {list.map((a) => {
                            // Une consigne ne se montre qu'à qui peut la suivre.
                            const warning = a.can_manage || a.status === 'COMPLETED' ? appointmentWarning(a) : null
                            return (
                              <tr key={a.id} className="align-top">
                                <td className="w-28 py-2 pr-3">
                                  <Link to={appointmentPath(a.id, here)} className="font-mono font-semibold text-(--mod) underline">{formatTime(a.starts_at)}</Link>
                                  <span className="block text-xs text-slate-600">à {formatTime(a.ends_at)}</span>
                                </td>
                                <td className="py-2 pr-3">
                                  <Link to={`/patients/${a.patient_id}`} className="font-medium text-slate-900 hover:underline">{a.last_name} {a.first_name}</Link>
                                  <span className="block text-xs text-slate-600">{sexAge(a)}{a.phone ? ` · ${a.phone}` : ' · pas de téléphone'}</span>
                                </td>
                                <td className="py-2 pr-3">{a.practitioner_name}<span className="block text-xs text-slate-600">{TYPE_LABELS[a.appointment_type]}</span></td>
                                <td className="max-w-64 py-2 pr-3 break-words">{a.reason}</td>
                                <td className="py-2 pr-3">
                                  <StatusBadge status={a.status} />
                                  {warning && <span className="mt-1 block max-w-56 text-xs font-semibold text-amber-900">{warning}</span>}
                                </td>
                                <td className="py-2 text-right"><CheckInButton appointment={a} onDone={setMessage} /></td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </section>
                )
              })}
              {week && shown.length === 0 && <p className="text-slate-600">Aucun rendez-vous cette semaine.</p>}
            </>
          )}
        </div>
      )}
    </ModulePage>
  )
}
