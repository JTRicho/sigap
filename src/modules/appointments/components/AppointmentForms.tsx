import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useCancelAppointment, useUpdateAppointment } from '../hooks/useAppointments'
import type { Appointment, AppointmentType, CancelOrigin } from '../types'
import { actionError, isConflict, TYPE_LABELS } from './appointmentDisplay'

interface Props {
  appointment: Appointment
  onClose: () => void
}

const BOX = 'space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-4'

/** Corriger le type, le motif ou la remarque. */
export function EditForm({ appointment, onClose }: Props) {
  // Version lue à l'ouverture : un changement fait entre-temps par un collègue est refusé par la base. Après
  // ce refus seulement (pas après une coupure), on repart de la version relue : les champs non touchés
  // prennent la valeur du collègue, les autres gardent la saisie.
  const [opened, setOpened] = useState(appointment)
  const update = useUpdateAppointment()
  const conflict = isConflict(update.error)
  const a = conflict ? appointment : opened
  const [typed, setTyped] = useState<{ type?: AppointmentType; reason?: string; notes?: string }>({})
  const type = typed.type ?? a.appointment_type
  const reason = typed.reason ?? a.reason
  const notes = typed.notes ?? a.notes ?? ''
  const others = conflict ? [
    typed.type !== undefined && typed.type !== a.appointment_type && `type « ${TYPE_LABELS[a.appointment_type]} »`,
    typed.reason !== undefined && typed.reason !== a.reason && `motif « ${a.reason} »`,
    typed.notes !== undefined && typed.notes !== (a.notes ?? '') && `remarque « ${a.notes ?? 'vide'} »`,
  ].filter(Boolean) : []
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Modifier le rendez-vous" className={BOX} onSubmit={(e) => {
      e.preventDefault()
      if (reason.trim() === '') return setError('Indiquez le motif.')
      setError(null)
      setOpened(a)
      update.mutate({ id: a.id, updatedAt: a.updated_at, type, reason, notes }, { onSuccess: onClose })
    }}>
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <SelectField label="Type" value={type} disabled={update.isPending}
          options={Object.entries(TYPE_LABELS).filter(([key]) => key !== 'ANTENATAL' || a.gender === 'F').map(([value, label]) => ({ value, label }))}
          onChange={(e) => setTyped({ ...typed, type: (e.target.value || a.appointment_type) as AppointmentType })} />
        <TextField label="Motif" maxLength={200} value={reason} disabled={update.isPending} onChange={(e) => setTyped({ ...typed, reason: e.target.value })} />
      </div>
      <TextField label="Remarque (facultatif)" maxLength={500} value={notes} disabled={update.isPending} onChange={(e) => setTyped({ ...typed, notes: e.target.value })} />
      <p className="text-xs text-slate-600">Le motif et la remarque sont lus par l’accueil : pas de diagnostic.</p>
      {(error ?? update.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? (update.error && actionError(update.error))}</p>}
      {others.length > 0 && <p className="text-sm">Valeur actuelle, que votre saisie remplacera : {others.join(', ')}.</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={update.isPending}>{update.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={update.isPending} onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

/** Annuler : qui annule, et pourquoi. */
export function CancelForm({ appointment, onClose }: Props) {
  const [opened, setOpened] = useState(appointment)
  const cancel = useCancelAppointment()
  const a = isConflict(cancel.error) ? appointment : opened
  const [origin, setOrigin] = useState<CancelOrigin | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Annuler le rendez-vous" className={BOX} onSubmit={(e) => {
      e.preventDefault()
      if (origin === '') return setError('Indiquez qui annule : le patient ou la clinique.')
      if (reason.trim() === '') return setError('Indiquez le motif.')
      setError(null)
      setOpened(a)
      cancel.mutate({ id: a.id, updatedAt: a.updated_at, origin, reason }, { onSuccess: onClose })
    }}>
      <fieldset disabled={cancel.isPending} className="flex flex-wrap gap-5 text-sm">
        <legend className="mb-1 text-sm font-semibold text-(--mod)">Qui annule ?</legend>
        {([['PATIENT', 'Le patient'], ['CLINIC', 'La clinique']] as const).map(([value, label]) => (
          <label key={value} className="flex min-h-8 items-center gap-2">
            <input type="radio" name="cancel-origin" className="size-4 accent-(--mod)" checked={origin === value} onChange={() => setOrigin(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <TextField label="Motif de l’annulation" maxLength={200} value={reason} disabled={cancel.isPending} onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-slate-600">Un rendez-vous annulé ne se rétablit pas. Pour changer de date, utilisez « Déplacer ».</p>
      {(error ?? cancel.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? (cancel.error && actionError(cancel.error))}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={cancel.isPending}>{cancel.isPending ? 'Enregistrement…' : 'Confirmer l’annulation'}</Button>
        <Button variant="outline" disabled={cancel.isPending} onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}
