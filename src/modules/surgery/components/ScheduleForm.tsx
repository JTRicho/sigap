import { useRef, useState } from 'react'
import type { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useRooms, useScheduleSurgery, useStaff } from '../hooks/useSurgery'
import type { ExtraMember, SurgeryDetail } from '../types'
import { Notice } from './Parts'
import { isoToLocalInput, localInputToIso, TEAM_ROLE_LABELS } from './surgeryDisplay'

const EXTRA_ROLES = (['ASSISTANT', 'NURSE', 'OTHER'] as const).map((r) => ({ value: r, label: TEAM_ROLE_LABELS[r] }))

interface Row {
  key: string
  role: ExtraMember['role']
  /** Compte choisi, ou « » pour écrire un nom. */
  userId: string
  name: string
}

let counter = 0
function newRow(over: Partial<Row> = {}): Row {
  counter += 1
  return { key: `membre-${counter}`, role: 'ASSISTANT', userId: '', name: '', ...over }
}

function memberIssue(r: Row): string | null {
  return !r.userId && r.name.trim() === '' ? 'choisissez un compte ou écrivez un nom.' : null
}

/** Programmation (ou reprogrammation) : salle, horaire, durée, chirurgien, anesthésiste, équipe. */
export function ScheduleForm({ detail, onReload }: { detail: SurgeryDetail; onReload: () => void }) {
  const s = detail.surgery
  const rooms = useRooms(s.facility_id)
  const staff = useStaff(s.facility_id, true)
  const schedule = useScheduleSurgery(s.id)
  const inFlight = useRef(false)
  // Jeton de version lu à l'ouverture du formulaire (renvoyé tel quel), mis à jour après chaque programmation.
  const [version, setVersion] = useState(s.updated_at)
  const [roomId, setRoomId] = useState(s.operating_room_id ?? '')
  const [start, setStart] = useState(s.planned_start_at ? isoToLocalInput(s.planned_start_at) : '')
  const [duration, setDuration] = useState(String(s.planned_duration_minutes ?? detail.procedure?.default_duration_minutes ?? 60))
  const [surgeonId, setSurgeonId] = useState(s.surgeon_id ?? '')
  const [anesthetistId, setAnesthetistId] = useState(s.anesthetist_id ?? '')
  const [rows, setRows] = useState<Row[]>(() =>
    detail.team.filter((m) => m.team_role !== 'SURGEON' && m.team_role !== 'ANESTHETIST').map((m) => newRow({
      role: m.team_role as Row['role'], userId: m.user_id ?? '', name: m.user_id ? '' : (m.external_name ?? ''),
    })))
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const error = schedule.error as ServiceError | null
  const people = staff.data ?? []

  function submit() {
    if (inFlight.current) return
    const minutes = Number(duration)
    if (!roomId) return setFormError('Choisissez la salle.')
    if (!start) return setFormError('Indiquez la date et l’heure de début.')
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 720) return setFormError('Durée prévue : entre 15 et 720 minutes.')
    if (!surgeonId) return setFormError('Choisissez le chirurgien.')
    if (!anesthetistId) return setFormError('Choisissez l’anesthésiste.')
    if (rows.some((r) => memberIssue(r) !== null)) return setFormError('Équipe : choisissez un compte ou écrivez un nom pour chaque ligne.')
    setFormError(null)
    setDone(false)
    inFlight.current = true
    schedule
      .mutateAsync({
        expectedUpdatedAt: version,
        roomId,
        plannedStartAt: localInputToIso(start),
        durationMinutes: minutes,
        surgeonId,
        anesthetistId,
        team: rows.map((r) => (r.userId ? { role: r.role, user_id: r.userId } : { role: r.role, name: r.name.trim() })),
      })
      .then((saved) => { setVersion(saved.updated_at); setDone(true) }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={schedule.isPending} className="grid gap-4 md:grid-cols-2">
        <SelectField label="Salle" placeholder="— choisir —" value={roomId} onChange={(e) => { setRoomId(e.target.value); setDone(false) }}
          options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        <TextField label="Début (date et heure)" type="datetime-local" value={start}
          onChange={(e) => { setStart(e.target.value); setDone(false) }} />
        <TextField label="Durée prévue (minutes)" type="number" min={15} max={720} step={5} value={duration}
          onChange={(e) => { setDuration(e.target.value); setDone(false) }} />
        <div />
        <SelectField label="Chirurgien" placeholder="— choisir —" value={surgeonId}
          onChange={(e) => { setSurgeonId(e.target.value); setDone(false) }}
          options={people.filter((p) => p.is_surgeon).map((p) => ({ value: p.user_id, label: p.display_name }))} />
        <SelectField label="Anesthésiste" placeholder="— choisir —" value={anesthetistId}
          onChange={(e) => { setAnesthetistId(e.target.value); setDone(false) }}
          options={people.filter((p) => p.is_anesthetist).map((p) => ({ value: p.user_id, label: p.display_name }))} />
      </fieldset>
      {staff.isError && <p role="alert" className="text-sm text-red-800">{staff.error.message}</p>}

      <fieldset disabled={schedule.isPending} className="space-y-2">
        <legend className="text-sm font-semibold text-(--mod)">Autres membres de l’équipe (facultatif)</legend>
        <p className="text-xs text-slate-600">Une personne sans compte (aide, infirmier de bloc) s’inscrit par son nom.</p>
        <EntryList
          entries={rows}
          onChange={(next) => { setRows(next); setDone(false) }}
          create={newRow}
          confirmOnEnter
          max={10}
          noun="membre"
          confirmLabel="Ajouter à l’équipe"
          problemOf={memberIssue}
          summaryOf={(r) => ({
            title: r.userId ? (people.find((p) => p.user_id === r.userId)?.display_name
              ?? detail.team.find((m) => m.user_id === r.userId)?.name ?? 'Compte choisi') : (r.name.trim() || 'Personne à choisir'),
            details: `${TEAM_ROLE_LABELS[r.role]}${r.userId ? '' : ', sans compte'}`,
            missing: memberIssue(r) ?? undefined,
          })}
          renderForm={(r, rank, change) => (
            <div role="group" aria-label={`Membre ${rank}`} className="grid items-end gap-2 md:grid-cols-[12rem_1fr_1fr]">
              <SelectField label="Rôle" value={r.role} placeholder={null} options={EXTRA_ROLES}
                onChange={(e) => change({ ...r, role: e.target.value as Row['role'] })} />
              <SelectField label="Compte" placeholder="— personne sans compte —" value={r.userId}
                onChange={(e) => change({ ...r, userId: e.target.value, name: '' })}
                options={people.filter((p) => p.user_id !== surgeonId && p.user_id !== anesthetistId)
                  .map((p) => ({ value: p.user_id, label: p.display_name }))} />
              <TextField label="Ou nom" maxLength={100} value={r.name} disabled={r.userId !== ''} onChange={(e) => change({ ...r, name: e.target.value })} />
            </div>
          )}
        />
      </fieldset>

      {(formError || error) && (
        <Notice tone="error">
          <p>{formError ?? error?.message}</p>
          {error?.code === '40001' && (
            <Button className="mt-2" variant="outline" onClick={onReload}>Recharger l’intervention</Button>
          )}
        </Notice>
      )}
      {done && <Notice tone="info">Intervention programmée.</Notice>}
      <Button type="submit" variant="module" disabled={schedule.isPending}>
        {s.status === 'SCHEDULED' ? 'Enregistrer la nouvelle programmation' : 'Programmer l’intervention'}
      </Button>
    </form>
  )
}
