import { useState, type ReactNode } from 'react'
import { todayIso } from '@/core/format/dates'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useDoctors, useWardServices } from '../hooks/useHospitalization'
import type { AdmissionFields } from '../services/hospitalizationService'
import type { AdmissionType, Option } from '../types'
import { TYPE_LABELS } from './hospitalizationDisplay'
import { Notice, TextAreaField } from './Parts'

interface Props {
  facilityId: string
  initial?: AdmissionFields
  /** Service et médecin actuels : gardés dans la liste même s'ils n'y seraient plus proposés. */
  current?: { service: Option; doctor: Option }
  /** Patient déjà installé : le service suit le lit. */
  serviceLocked?: boolean
  pending: boolean
  error: ReactNode
  submitLabel: string
  onSubmit: (fields: AdmissionFields) => void
  children?: ReactNode
}

function withCurrent(options: Option[], current?: Option) {
  const list = current && !options.some((o) => o.id === current.id) ? [current, ...options] : options
  return list.map((o) => ({ value: o.id, label: o.name }))
}

/** Champs d'une demande d'hospitalisation, à la création comme à la modification. */
export function AdmissionForm({ facilityId, initial, current, serviceLocked, pending, error, submitLabel, onSubmit, children }: Props) {
  const { user } = useAuth()
  const services = useWardServices(facilityId)
  const doctors = useDoctors(facilityId)
  const [serviceId, setServiceId] = useState(initial?.serviceId ?? '')
  const [type, setType] = useState<AdmissionType | ''>(initial?.type ?? '')
  const [doctorId, setDoctorId] = useState<string | null>(initial?.doctorId ?? null)
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [date, setDate] = useState(initial?.expectedDischargeDate ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [formError, setFormError] = useState<string | null>(null)
  // Un médecin qui demande est proposé d'office comme responsable.
  const doctor = doctorId ?? (doctors.data?.some((d) => d.id === user?.userId) ? user!.userId : '')

  function submit() {
    if (pending) return
    if (!serviceId) return setFormError('Choisissez le service.')
    if (!type) return setFormError('Indiquez si l’hospitalisation est programmée ou urgente.')
    if (!doctor) return setFormError('Choisissez le médecin responsable.')
    if (reason.trim() === '') return setFormError('Indiquez le motif de l’hospitalisation.')
    if (date && date < todayIso() && date !== initial?.expectedDischargeDate) {
      return setFormError('La date prévue de sortie ne peut pas être passée.')
    }
    setFormError(null)
    onSubmit({ serviceId, type, doctorId: doctor, reason, expectedDischargeDate: date, notes })
  }

  const loadError = services.error ?? doctors.error
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={pending} className="grid gap-4 md:grid-cols-2">
        <SelectField label="Service" placeholder="— choisir —" value={serviceId} disabled={serviceLocked}
          options={withCurrent(services.data ?? [], current?.service)} onChange={(e) => setServiceId(e.target.value)} />
        <SelectField label="Type" placeholder="— choisir —" value={type}
          options={(Object.keys(TYPE_LABELS) as AdmissionType[]).map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
          onChange={(e) => setType(e.target.value as AdmissionType | '')} />
        <SelectField label="Médecin responsable" placeholder="— choisir —" value={doctor}
          options={withCurrent(doctors.data ?? [], current?.doctor)} onChange={(e) => setDoctorId(e.target.value)} />
        <TextField label="Sortie prévue le (facultatif)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextAreaField className="md:col-span-2" label="Motif de l’hospitalisation" maxLength={500} value={reason}
          onChange={(e) => setReason(e.target.value)} />
        <TextAreaField className="md:col-span-2" label="Remarques (facultatif)" rows={2} maxLength={1000} value={notes}
          onChange={(e) => setNotes(e.target.value)} />
      </fieldset>
      <p className="text-xs text-slate-600">
        L’aide-soignant ne voit ni le motif ni les remarques : dites-lui de vive voix toute consigne d’installation (isolement, par exemple).
      </p>
      {serviceLocked && <p className="text-xs text-slate-600">Le service suit le lit : pour en changer, changez le patient de lit.</p>}
      {loadError && <Notice tone="error">{loadError.message}</Notice>}
      {(formError || error) && <Notice tone="error">{formError ?? error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="module" disabled={pending}>{submitLabel}</Button>
        {children}
      </div>
    </form>
  )
}
