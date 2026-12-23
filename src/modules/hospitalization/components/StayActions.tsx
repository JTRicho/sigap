import { useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import {
  useBedBoard, useCancelAdmission, useTransferPatient, useUndoAdmission, useUpdateAdmission,
} from '../hooks/useHospitalization'
import type { AdmissionDetail, AdmissionType } from '../types'
import { AdmissionForm } from './AdmissionForm'
import { BedPicker } from './BedPicker'
import { canReceive, optionalTime } from './hospitalizationDisplay'
import { Notice, Section, StaleNotice, TextAreaField, WriteError } from './Parts'

export interface PanelProps {
  detail: AdmissionDetail
  onDone: (message: string) => void
  onClose: () => void
}

/** Changement de lit : l'ancien lit part au nettoyage, le prix de la nuit suit la nouvelle chambre. */
export function TransferPanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const board = useBedBoard(a.facility_id)
  const transfer = useTransferPatient()
  // Version lue à l'ouverture : si quelqu'un modifie le séjour entre-temps, la base refuse.
  const [version, setVersion] = useState(a.updated_at)
  const [bedId, setBedId] = useState('')
  const [reason, setReason] = useState('')
  const [at, setAt] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const rows = board.data ?? []
  const chosen = rows.find((b) => b.bed_id === bedId && canReceive(b, a.id))

  function submit() {
    if (transfer.isPending) return
    if (!chosen) return setFormError('Choisissez un lit libre.')
    if (reason.trim() === '') return setFormError('Indiquez le motif du changement.')
    setFormError(null)
    transfer.mutate({ admission: { id: a.id, updatedAt: version }, bedId: chosen.bed_id, reason, at: optionalTime(at) },
      { onSuccess: () => onDone(`Patient installé dans le lit ${chosen.bed_code}. L’ancien lit est à nettoyer.`) })
  }

  return (
    <Section title="Changer de lit" focusOnOpen>
      {board.isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : board.isError && !board.data ? (
        <Notice tone="error">{board.error.message}</Notice>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <StaleNotice query={board} />
          <BedPicker rows={rows} admissionId={a.id} serviceId={a.service_id} serviceHint="service actuel" value={bedId} onChange={setBedId} />
          <div className="grid gap-4 md:grid-cols-2">
            <TextField label="Motif du changement" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            <TextField label="Heure du changement (vide = maintenant)" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </div>
          <WriteError message={formError} error={transfer.error} onResume={() => { setVersion(a.updated_at); transfer.reset() }} />
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={transfer.isPending}>Changer de lit</Button>
            <Button variant="outline" onClick={onClose}>Fermer</Button>
          </div>
        </form>
      )}
    </Section>
  )
}

/** Annuler la demande (patient pas encore installé), ou l'installation faite par erreur. */
export function CancelPanel({ detail, mode, onDone, onClose }: PanelProps & { mode: 'request' | 'installation' }) {
  const a = detail.admission
  const cancel = useCancelAdmission()
  const undo = useUndoAdmission()
  const mutation = mode === 'request' ? cancel : undo
  const lastBeds = detail.beds.filter((b) => b.status !== 'CANCELLED').length
  const [version, setVersion] = useState(a.updated_at)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  function submit() {
    if (mutation.isPending) return
    if (reason.trim() === '') return setFormError('Indiquez le motif.')
    setFormError(null)
    mutation.mutate({ admission: { id: a.id, updatedAt: version }, reason }, {
      onSuccess: () => onDone(mode === 'request' ? 'Demande annulée.' : 'Installation annulée : la demande est de nouveau en attente d’un lit.'),
    })
  }
  return (
    <Section title={mode === 'request' ? 'Annuler la demande' : 'Annuler l’installation'} focusOnOpen>
      <p className="text-sm text-slate-700">
        {mode === 'request'
          ? 'La demande est fermée et le lit réservé redevient libre.'
          : 'Annule tout le séjour au lit et remet le patient en attente. Si seul le lit est faux, utilisez plutôt « Changer de lit ». Possible dans les 24 heures, tant qu’aucun soin n’est noté.'}
        {mode === 'installation' && lastBeds > 1 && ` Les ${lastBeds} lits enregistrés pour ce séjour seront annulés.`}
      </p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <TextAreaField label="Motif" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <WriteError message={formError} error={mutation.error} onResume={() => { setVersion(a.updated_at); mutation.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="dark" disabled={mutation.isPending}>
            {mode === 'request' ? 'Annuler la demande' : 'Annuler l’installation'}
          </Button>
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

export function EditPanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const update = useUpdateAdmission()
  const [version] = useState(a.updated_at)
  const error = update.error
  return (
    <Section title="Modifier" focusOnOpen>
      <AdmissionForm
        facilityId={a.facility_id}
        initial={{
          serviceId: a.service_id, type: a.admission_type as AdmissionType, doctorId: a.attending_doctor_id, reason: a.reason,
          expectedDischargeDate: a.expected_discharge_date ?? '', notes: a.notes ?? '',
        }}
        current={{
          service: { id: a.service_id, name: detail.serviceName },
          doctor: { id: a.attending_doctor_id, name: detail.doctorName ?? '—' },
        }}
        serviceLocked={a.status !== 'REQUESTED'}
        pending={update.isPending}
        error={error && (error instanceof ServiceError && error.code === '40001'
          ? `${error.message} Fermez puis rouvrez « Modifier » pour repartir de la dernière version.` : error.message)}
        submitLabel="Enregistrer"
        onSubmit={(input) => update.mutate({ admission: { id: a.id, updatedAt: version }, input },
          { onSuccess: () => onDone('Modifications enregistrées.') })}
      >
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </AdmissionForm>
    </Section>
  )
}
