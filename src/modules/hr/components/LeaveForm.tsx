import { useState } from 'react'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { useLeavePreview, useLeaveTypes, useRequestLeave } from '../hooks/useLeave'
import type { TeamMember } from '../types'
import { daysText, durationInDays } from './leaveDisplay'
import { FORM } from './Parts'
import { useSubmit } from './useSubmit'

/** Demander un congé pour soi (`team` vide), ou noter l'absence d'un agent. */
export function LeaveForm({ team, onDone }: { team: TeamMember[] | null; onDone: (done?: string) => void }) {
  const types = useLeaveTypes()
  const [d, set] = useState({ employeeId: '', typeId: '', from: '', to: '', note: '' })
  const request = useRequestLeave()
  // Un ancien refus ne reste pas à côté de nouvelles dates.
  const setD = (next: typeof d) => { set(next); request.reset() }
  const { error, submit } = useSubmit()
  const own = team === null
  const ready = (own || d.employeeId !== '') && d.typeId !== '' && d.from !== '' && d.to !== '' && d.to >= d.from
  const input = { employeeId: own ? null : d.employeeId, typeId: d.typeId, from: d.from, to: d.to }
  const preview = useLeavePreview(input, ready)
  const type = types.data?.find((t) => t.id === d.typeId)
  const message = error ?? request.error?.message ?? (ready ? preview.error?.message : undefined)
  const choices = (types.data ?? []).filter((t) => t.is_active && !(own && (t.category === 'UNJUSTIFIED' || t.category === 'SUSPENSION')))
  return (
    <form noValidate aria-label={own ? 'Demander un congé' : 'Noter une absence'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const problem = !own && !d.employeeId ? 'Choisissez la personne.' : !d.typeId ? 'Choisissez le type d’absence.' : !d.from || !d.to ? 'Indiquez le premier et le dernier jour d’absence.'
        : d.to < d.from ? 'Le dernier jour vient après le premier.' : null
      void submit(problem, async () => {
        await request.mutateAsync({ ...input, note: d.note })
        onDone(own ? 'Demande envoyée.' : 'Absence notée.')
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {!own && <SelectField label="Personne" placeholder="Choisir" value={d.employeeId} options={team.map((t) => ({ value: t.employee_id, label: t.employee_name }))} onChange={(e) => setD({ ...d, employeeId: e.target.value })} />}
        <SelectField label="Type d’absence" placeholder="Choisir" value={d.typeId} options={choices.map((t) => ({ value: t.id, label: t.max_days ? `${t.name} (${daysText(t.max_days)} au plus)` : t.name }))} onChange={(e) => setD({ ...d, typeId: e.target.value })} />
        <TextField label="Premier jour d’absence" type="date" value={d.from} onChange={(e) => setD({ ...d, from: e.target.value, to: d.to && d.to >= e.target.value ? d.to : e.target.value })} />
        <TextField label="Dernier jour d’absence" type="date" min={d.from || undefined} value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} />
      </div>
      <TextField label="Remarque (jamais de motif médical)" maxLength={300} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />
      {ready && preview.data && type && (
        <p role="status" className="text-sm">
          Durée : <strong className="font-semibold">{durationInDays(preview.data.days, type.day_unit)}</strong>, retour le {formatDate(preview.data.back_on)}.
          {type.category === 'ANNUAL' && (preview.data.balance === null ? ' Le solde n’est pas encore relevé par les ressources humaines.'
            : preview.data.balance < preview.data.days ? ` Attention : il ne reste que ${daysText(preview.data.balance)} à prendre à cette date, congés déjà acceptés compris.` : ` Reste à prendre à cette date : ${daysText(preview.data.balance)}.`)}
          {type.needs_proof && ' Un justificatif sera à remettre aux ressources humaines.'}
        </p>
      )}
      {types.isError && <ErrorText>{types.error.message}</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={request.isPending}>{request.isPending ? 'Envoi…' : own ? 'Envoyer la demande' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={() => onDone()}>Revenir</Button>
      </div>
    </form>
  )
}
