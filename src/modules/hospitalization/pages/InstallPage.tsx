import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatAge } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { BedPicker } from '../components/BedPicker'
import { canReceive, optionalTime } from '../components/hospitalizationDisplay'
import { DeceasedBadge, Notice, UrgentBadge } from '../components/Parts'
import { useAdmitPatient, useBedBoard, useReserveBed, useWaiting } from '../hooks/useHospitalization'
import type { BedRow, WaitingRow } from '../types'

function InstallForm({ waiting: w, rows }: { waiting: WaitingRow; rows: BedRow[] }) {
  const canAdmit = useCan('hospitalization.admit')
  const canManage = useCan('hospitalization.manage_beds')
  const navigate = useNavigate()
  const admit = useAdmitPatient()
  const reserve = useReserveBed()
  // Tant que rien n'est choisi, le lit réservé est proposé.
  const [picked, setPicked] = useState<string | null>(null)
  const [at, setAt] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const bed = rows.find((b) => b.bed_id === (picked ?? w.reserved_bed_id) && canReceive(b, w.admission_id))
  const pending = admit.isPending || reserve.isPending
  const name = `${w.patient_last_name} ${w.patient_first_name}`
  const admission = { id: w.admission_id, updatedAt: w.updated_at }
  const error = formError ?? admit.error?.message ?? reserve.error?.message
  const toBoard = (message: string) => void navigate('/hospitalisation', { state: { message } })

  function run(action: 'admit' | 'reserve' | 'release') {
    if (pending) return
    admit.reset()
    reserve.reset()
    if (action === 'release') {
      setFormError(null)
      reserve.mutate({ admission, bedId: null }, { onSuccess: () => setPicked(null) })
      return
    }
    if (!bed) return setFormError('Choisissez un lit libre.')
    setFormError(null)
    if (action === 'reserve') {
      reserve.mutate({ admission, bedId: bed.bed_id }, { onSuccess: () => toBoard(`Lit ${bed.bed_code} réservé pour ${name}.`) })
    } else {
      admit.mutate({ admission, bedId: bed.bed_id, at: optionalTime(at) },
        { onSuccess: () => toBoard(`${name} est installé(e) dans le lit ${bed.bed_code}.`) })
    }
  }

  return (
    <form className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); run(canAdmit ? 'admit' : 'reserve') }}>
      <div>
        <h2 className="text-2xl font-light text-(--mod)">{name}</h2>
        <p className="text-sm text-slate-700">
          <span className="font-mono">{w.patient_number}</span> · {w.patient_gender === 'F' ? 'Femme' : 'Homme'}, {formatAge(w.patient_birth_date)}
          {' '}· {w.admission_number} · {w.attending_doctor_name} {w.admission_type === 'URGENT' && <UrgentBadge />}
        </p>
      </div>
      {w.patient_deceased ? (
        <Notice tone="info"><DeceasedBadge /> Ce patient est enregistré comme décédé : la demande doit être annulée.</Notice>
      ) : (
        <>
          <p className="text-sm text-slate-700">Vérifiez l’identité du patient avant de l’installer.</p>
          <BedPicker rows={rows} admissionId={w.admission_id} serviceId={w.service_id} value={bed?.bed_id ?? ''} onChange={setPicked} />
          {canAdmit && (
            <TextField label="Heure d’installation (vide = maintenant)" type="datetime-local" className="max-w-xs" value={at}
              onChange={(e) => setAt(e.target.value)} />
          )}
          {!canManage && (
            <p className="text-xs text-slate-600">En cas d’erreur après l’installation, prévenez l’infirmier : il peut l’annuler dans les 24 heures.</p>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            {canAdmit && <Button type="submit" variant="module" disabled={pending}>Installer dans ce lit</Button>}
            {canManage && bed?.bed_id !== w.reserved_bed_id && (
              <Button variant="outline" disabled={pending} onClick={() => run('reserve')}>Réserver ce lit pour plus tard</Button>
            )}
            {canManage && w.reserved_bed_id && (
              <Button variant="outline" disabled={pending} onClick={() => run('release')}>Libérer le lit {w.reserved_bed_code}</Button>
            )}
            <Link to="/hospitalisation" className="ml-auto text-sm underline">Retour au tableau des lits</Link>
          </div>
        </>
      )}
    </form>
  )
}

/**
 * Installer un patient en attente (ou lui réserver un lit). N'utilise que la liste d'attente et le
 * tableau des lits : l'aide-soignant y a accès sans lire le dossier.
 */
export function InstallPage() {
  const { admissionId = '' } = useParams()
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const waiting = useWaiting(facilityId)
  const board = useBedBoard(facilityId)
  const row = waiting.data?.find((w) => w.admission_id === admissionId)
  const error = waiting.error ?? board.error
  return (
    <ModulePage color="hospitalization" title="Installer un patient" icon="bed">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : waiting.data && board.data ? (
        row ? <InstallForm key={admissionId} waiting={row} rows={board.data} /> : (
          <p className="text-slate-700">
            Cette demande n’est plus en attente : le patient est déjà installé, ou la demande est annulée.{' '}
            <Link to="/hospitalisation" className="underline">Retour au tableau des lits</Link>
          </p>
        )
      ) : error ? (
        <Notice tone="error">{error.message}</Notice>
      ) : (
        <p className="text-slate-600">Chargement…</p>
      )}
    </ModulePage>
  )
}
