import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useSetBedStatus } from '../hooks/useHospitalization'
import type { BedRow, BedStatus } from '../types'
import { bedTypeLabel, OCCUPANCY_LABELS, OCCUPANCY_TONES, rowName, rowSexAge, stayPath } from './hospitalizationDisplay'
import { DeceasedBadge } from './Parts'

const needsReason = (s: string) => s === 'MAINTENANCE' || s === 'OUT_OF_SERVICE'

/** Un lit réservé ne part ni en réparation ni hors service : il faut d'abord libérer la réservation. */
function targets(bed: BedRow): BedStatus[] {
  const all: BedStatus[] = bed.admission_id ? ['AVAILABLE', 'CLEANING'] : ['AVAILABLE', 'CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE']
  return all.filter((s) => s !== bed.bed_status)
}

function StatusForm({ bed, onClose }: { bed: BedRow; onClose: () => void }) {
  const change = useSetBedStatus()
  const [status, setStatus] = useState<BedStatus | ''>('')
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  function submit() {
    if (change.isPending) return
    if (!status) return setFormError('Choisissez le nouvel état.')
    if (needsReason(status) && reason.trim() === '') return setFormError('Indiquez le motif.')
    setFormError(null)
    change.mutate({ bed: { id: bed.bed_id, updatedAt: bed.bed_updated_at }, status, reason: needsReason(status) ? reason : '' },
      { onSuccess: onClose })
  }
  return (
    <form className="mt-2 space-y-2" aria-label={`État du lit ${bed.bed_code}`} onSubmit={(e) => { e.preventDefault(); submit() }}>
      <SelectField label="Nouvel état" placeholder="— choisir —" value={status}
        options={targets(bed).map((s) => ({ value: s, label: OCCUPANCY_LABELS[s] }))}
        onChange={(e) => setStatus(e.target.value as BedStatus | '')} />
      {needsReason(status) && <TextField label="Motif" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
      {(formError || change.error) && <p role="alert" className="text-xs text-red-800">{formError ?? change.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={change.isPending}>Enregistrer</Button>
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

/**
 * Case d'un lit : son état, son occupant, et ce que l'utilisateur peut y faire. Le tableau lui donne une
 * clé qui change avec l'état du lit : une saisie commencée sur un état dépassé se referme.
 */
export function BedCard({ bed }: { bed: BedRow }) {
  const canRead = useCan('hospitalization.view_record')
  const canClean = useCan('hospitalization.clean_beds')
  const canManage = useCan('hospitalization.manage_beds')
  const clean = useSetBedStatus()
  const [open, setOpen] = useState(false)
  const occupied = bed.occupancy === 'OCCUPIED'
  const name = bed.patient_id ? rowName(bed) : null
  const late = occupied && bed.admission_status === 'ADMITTED' && bed.expected_discharge_date !== null
    && bed.expected_discharge_date < todayIso()
  return (
    <li className={`rounded-sm border p-2.5 text-sm ${OCCUPANCY_TONES[bed.occupancy]}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono font-semibold text-slate-900">{bed.bed_code}</span>
        {bedTypeLabel(bed.bed_type) && <span className="text-xs text-slate-600">{bedTypeLabel(bed.bed_type)}</span>}
        <span className="ml-auto text-xs font-semibold text-slate-700">{OCCUPANCY_LABELS[bed.occupancy]}</span>
      </div>
      {name && (
        <div className="mt-1">
          {!occupied && bed.occupancy !== 'RESERVED' && <span className="text-slate-700">Réservé pour </span>}
          {canRead && bed.admission_id
            ? <Link to={stayPath(bed.admission_id)} className="font-medium text-slate-900 underline">{name}</Link>
            : <span className="font-medium text-slate-900">{name}</span>}
          <p className="text-xs text-slate-600">
            {rowSexAge(bed)} · <span className="font-mono">{bed.patient_number}</span>
            <span className="block">{bed.attending_doctor_name}</span>
          </p>
          {occupied && bed.occupied_since && <p className="text-xs text-slate-600">Dans ce lit depuis le {formatDayTime(bed.occupied_since)}</p>}
          <div className="mt-1 flex flex-wrap gap-1">
            {bed.patient_deceased && <DeceasedBadge />}
            {bed.admission_status === 'DISCHARGE_ORDERED' && (
              <span className="rounded-sm bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-900">Sortie décidée</span>
            )}
          </div>
          {occupied && bed.expected_discharge_date && (
            <p className={`text-xs ${late ? 'font-semibold text-amber-900' : 'text-slate-600'}`}>
              Sortie prévue le {formatDate(bed.expected_discharge_date)}{late && ' (dépassée)'}
            </p>
          )}
        </div>
      )}
      {bed.bed_status_reason && <p className="mt-1 text-xs text-slate-700">{bed.bed_status_reason}</p>}
      {bed.occupancy === 'CLEANING' && (canClean || canManage) && (
        <Button variant="outline" className="mt-2 w-full" disabled={clean.isPending} aria-label={`Lit ${bed.bed_code} nettoyé : remettre en service`}
          onClick={() => clean.mutate({ bed: { id: bed.bed_id, updatedAt: bed.bed_updated_at }, status: 'AVAILABLE', reason: '' })}>
          Nettoyé : remettre en service
        </Button>
      )}
      {clean.error && <p role="alert" className="mt-1 text-xs text-red-800">{clean.error.message}</p>}
      {!occupied && canManage && (open
        ? <StatusForm bed={bed} onClose={() => setOpen(false)} />
        : (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Changer l’état du lit ${bed.bed_code}`}
            className="mt-1 text-xs text-slate-700 underline">
            Changer l’état
          </button>
        ))}
    </li>
  )
}
