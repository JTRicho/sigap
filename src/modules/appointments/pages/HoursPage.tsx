import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { AbsencesPanel } from '../components/AbsencesPanel'
import { AgendaForm } from '../components/AgendaForm'
import { AppointmentNav } from '../components/AppointmentNav'
import { addDays, formatAppointmentAt, formatLongDay } from '../components/appointmentDisplay'
import { appointmentPath, hoursPath } from '../components/appointmentPaths'
import { summarizeHours } from '../components/openingHours'
import { useAppointments, usePractitioners } from '../hooks/useAppointments'
import type { Practitioner } from '../types'

function agendaState(p: Practitioner): string | null {
  if (!p.agenda_id) return 'Horaires à régler'
  if (!p.is_active) return 'Agenda fermé'
  if (!p.receives) return 'Parti : agenda à fermer'
  return null
}

/** Praticiens dont on règle l'agenda : tous pour l'accueil, soi-même pour un praticien. */
export function HoursListPage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = usePractitioners(user?.facilityId ?? '')
  const rows = (data ?? []).filter((p) => p.can_manage)
  return (
    <ModulePage color="appointment" title="Horaires et absences" icon="calendar">
      <div className="space-y-4">
        <AppointmentNav />
        {isError && <p role="alert" className="text-sm text-red-800">{error.message}</p>}
        {isPending ? <p className="text-slate-600">Chargement…</p> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {rows.map((p) => (
              <li key={p.practitioner_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <div className="w-64">
                  <p className="font-medium text-slate-900">{p.display_name}</p>
                  <p className="text-xs text-slate-600">{p.service_name ?? '—'}{p.slot_minutes ? ` · ${p.slot_minutes} min` : ''}</p>
                </div>
                <div className="min-w-60 flex-1 text-slate-800">
                  {summarizeHours(p.hours).map((line) => <p key={line}>{line}</p>)}
                  {agendaState(p) && <p className="font-semibold text-amber-900">{agendaState(p)}</p>}
                </div>
                <Link to={hoursPath(p.practitioner_id)} aria-label={`Horaires et absences de ${p.display_name}`}
                  className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 font-medium text-slate-800 hover:bg-slate-50">Horaires et absences</Link>
              </li>
            ))}
            {data && rows.length === 0 && <li className="py-3 text-slate-700">Aucun praticien ne reçoit sur rendez-vous.</li>}
          </ul>
        )}
      </div>
    </ModulePage>
  )
}

/** Horaires, absences et rendez-vous à déplacer d'un praticien. */
export function HoursPage() {
  const { practitionerId = '' } = useParams()
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const query = usePractitioners(facilityId, true)
  const today = todayIso()
  const horizon = addDays(today, 60)
  const agenda = useAppointments(facilityId, { from: today, to: horizon, practitionerId }, practitionerId !== '')
  // Le formulaire part d'une lecture fraîche et la garde ; il est refait après un enregistrement.
  const [opened, setOpened] = useState<{ value: Practitioner; version: number } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const current = query.data?.find((p) => p.practitioner_id === practitionerId)
  if (current && query.isFetchedAfterMount && !query.isError && opened?.value.practitioner_id !== practitionerId) setOpened({ value: current, version: 0 })
  const p = opened?.value.practitioner_id === practitionerId ? opened.value : undefined
  const toMove = (agenda.data ?? []).filter((a) => a.practitioner_absent && a.status !== 'ARRIVED')

  async function refresh() {
    const result = await query.refetch()
    if (result.isError) return undefined
    return result.data?.find((x) => x.practitioner_id === practitionerId) ?? null
  }
  function reopen(text: string, saved: Practitioner) {
    setOpened((old) => ({ value: saved, version: (old?.version ?? 0) + 1 }))
    setMessage(text)
  }

  const moveList = toMove.length > 0 && (
    <div className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Rendez-vous à déplacer ({toMove.length}) : praticien absent ou agenda fermé.</p>
      <ul className="mt-1 max-h-48 overflow-auto">
        {toMove.map((a) => (
          <li key={a.id}><Link to={appointmentPath(a.id, hoursPath(practitionerId))} className="underline">{formatAppointmentAt(a.starts_at)}</Link> · {a.last_name} {a.first_name} · {a.phone ?? 'pas de téléphone'}</li>
        ))}
      </ul>
      <p className="mt-1 text-xs">Vérifié jusqu’au {formatLongDay(horizon)}. Au-delà, regardez l’agenda du praticien.</p>
    </div>
  )

  return (
    <ModulePage color="appointment" title={p ? `Agenda : ${p.display_name}` : 'Horaires et absences'} icon="calendar">
      <div className="space-y-4">
        <AppointmentNav />
        <Link to="/rendez-vous/horaires" className="text-sm text-(--mod) underline">Tous les praticiens</Link>
        {message && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{message}</p>}
        {!p && (query.isPending || query.isFetching) ? (
          <p className="text-slate-600">Chargement…</p>
        ) : query.isError && !p ? (
          <p role="alert" className="text-red-800">{query.error.message}</p>
) : !p || !p.can_manage ? (
          <>
            <p className="text-slate-700">Cet agenda est fermé, ou vous n’avez pas le droit de le régler.</p>
            {moveList}
          </>
        ) : (
          <>
            {agendaState(p) && <p className="text-sm font-semibold text-amber-900">{agendaState(p)}</p>}
            {moveList}
            {agenda.isError && <p role="alert" className="text-sm text-red-800">Rendez-vous à déplacer non chargés : {agenda.error.message}</p>}
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <AgendaForm key={`${practitionerId}-${opened?.version}`} practitioner={p} current={current ?? p} facilityId={facilityId}
                refresh={refresh} onEdit={() => setMessage(null)} onSaved={reopen} />
              {p.agenda_id && <AbsencesPanel key={practitionerId} practitionerId={practitionerId} facilityId={facilityId} />}
            </div>
          </>
        )}
      </div>
    </ModulePage>
  )
}
