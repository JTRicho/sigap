import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useCancelAppointment, useUpdateAppointment } from '../hooks/useAppointments'
import type { Appointment, AppointmentType, CancelOrigin } from '../types'
import { actionError, TYPE_LABELS } from './appointmentDisplay'

interface Props {
  appointment: Appointment
  onClose: () => void
}

const BOX = 'space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-4'

/** Corriger le type, le motif ou la remarque. */
export function EditForm({ appointment, onClose }: Props) {
  // Version lue à l'ouverture : un changement fait entre-temps n'est pas écrasé sans prévenir. Après ce
  // refus, on garde la saisie et on repart de la version relue.
  const [a, setA] = useState(appointment)
  const update = useUpdateAppointment()
  const [type, setType] = useState<AppointmentType>(a.appointment_type)
  const [reason, setReason] = useState(a.reason)
  const [notes, setNotes] = useState(a.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Modifier le rendez-vous" className={BOX} onSubmit={(e) => {
      e.preventDefault()
      if (reason.trim() === '') return setError('Indiquez le motif.')
      setError(null)
      const version = update.error ? appointment : a
      setA(version)
      update.mutate({ id: version.id, updatedAt: version.updated_at, type, reason, notes }, { onSuccess: onClose })
    }}>
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <SelectField label="Type" value={type} disabled={update.isPending}
          options={Object.entries(TYPE_LABELS).filter(([key]) => key !== 'ANTENATAL' || a.gender === 'F').map(([value, label]) => ({ value, label }))}
          onChange={(e) => setType((e.target.value || a.appointment_type) as AppointmentType)} />
        <TextField label="Motif" maxLength={200} value={reason} disabled={update.isPending} onChange={(e) => setReason(e.target.value)} />
      </div>
      <TextField label="Remarque (facultatif)" maxLength={500} value={notes} disabled={update.isPending} onChange={(e) => setNotes(e.target.value)} />
      <p className="text-xs text-slate-600">Le motif et la remarque sont lus par l’accueil : pas de diagnostic.</p>
      {(error ?? update.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? (update.error && actionError(update.error))}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={update.isPending}>{update.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={update.isPending} onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

/** Annuler : qui annule, et pourquoi. */
export function CancelForm({ appointment, onClose }: Props) {
  const [a, setA] = useState(appointment)
  const cancel = useCancelAppointment()
  const [origin, setOrigin] = useState<CancelOrigin | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Annuler le rendez-vous" className={BOX} onSubmit={(e) => {
      e.preventDefault()
      if (origin === '') return setError('Indiquez qui annule : le patient ou la clinique.')
      if (reason.trim() === '') return setError('Indiquez le motif.')
      setError(null)
      const version = cancel.error ? appointment : a
      setA(version)
      cancel.mutate({ id: version.id, updatedAt: version.updated_at, origin, reason }, { onSuccess: onClose })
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
