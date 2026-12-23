import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { BedPicker } from '../components/BedPicker'
import { canReceive, OCCUPANCY_LABELS, optionalTime, rowName, rowSexAge, stayPath } from '../components/hospitalizationDisplay'
import { DeceasedBadge, Notice, StaleNotice, UrgentBadge } from '../components/Parts'
import { useAdmitPatient, useBedBoard, useReserveBed, useWaiting } from '../hooks/useHospitalization'
import type { BedRow, WaitingRow } from '../types'

function InstallForm({ waiting: current, rows }: { waiting: WaitingRow; rows: BedRow[] }) {
  // Demande telle que lue à l'ouverture : la relecture automatique ne la remplace pas en silence.
  const [w, setW] = useState(current)
  const changed = current.updated_at !== w.updated_at
  const canRead = useCan('hospitalization.view_record')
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
  const name = rowName(w)
  const reservedBed = rows.find((b) => b.bed_id === w.reserved_bed_id)
  const admission = { id: w.admission_id, updatedAt: w.updated_at }
  const error = formError ?? admit.error?.message ?? reserve.error?.message
  const toBoard = (message: string) => void navigate('/hospitalisation', { state: { message } })

  function run(action: 'admit' | 'reserve' | 'release') {
    if (pending || changed) return
    admit.reset()
    reserve.reset()
    if (action === 'release') {
      setFormError(null)
      reserve.mutate({ admission, bedId: null }, { onSuccess: () => toBoard(`Réservation du lit ${w.reserved_bed_code} libérée.`) })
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
          <span className="font-mono">{w.patient_number}</span> · {rowSexAge(w)}
          {!w.patient_birth_estimated && ` (né(e) le ${formatDate(w.patient_birth_date)})`} · {w.admission_number} · {w.attending_doctor_name} {w.admission_type === 'URGENT' && <UrgentBadge />}
        </p>
      </div>
      {w.patient_deceased ? (
        <Notice tone="info"><DeceasedBadge /> Ce patient est enregistré comme décédé : la demande doit être annulée.{' '}
          {canRead
            ? <Link to={stayPath(w.admission_id)} className="underline">Ouvrir la demande</Link>
            : 'Prévenez l’infirmier.'}
        </Notice>
      ) : (
        <>
          <p className="text-sm text-slate-700">Vérifiez l’identité du patient (nom complet, date de naissance, numéro) avant de l’installer.</p>
          {reservedBed && !canReceive(reservedBed, w.admission_id) && (
            <Notice tone="info">
              Le lit réservé {w.reserved_bed_code} n’est pas prêt ({OCCUPANCY_LABELS[reservedBed.occupancy].toLowerCase()}) : remettez-le
              en service depuis le tableau des lits, ou choisissez-en un autre.
            </Notice>
          )}
          <BedPicker rows={rows} admissionId={w.admission_id} serviceId={w.service_id} serviceHint="service demandé" value={bed?.bed_id ?? ''} onChange={setPicked} />
          {bed && bed.service_id !== w.service_id && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Ce lit est en « {bed.service_name} », alors que le médecin a demandé « {w.service_name} ».
            </p>
          )}
          {canAdmit && (
            <TextField label="Heure d’installation (vide = maintenant)" type="datetime-local" className="max-w-xs" value={at}
              onChange={(e) => setAt(e.target.value)} />
          )}
          {!canManage && (
            <p className="text-xs text-slate-600">En cas d’erreur après l’installation, prévenez l’infirmier : il peut l’annuler dans les 24 heures.</p>
          )}
          {changed && !pending && (
            <Notice tone="error">
              <p>Cette demande a changé entre-temps (service, médecin ou lit réservé).</p>
              <Button className="mt-2" variant="outline" onClick={() => { setW(current); setPicked(null); setFormError(null); admit.reset(); reserve.reset() }}>
                Voir la dernière version
              </Button>
            </Notice>
          )}
          {error && !changed && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            {canAdmit && <Button type="submit" variant="module" disabled={pending || changed}>{bed ? `Installer ${name} dans ${bed.bed_code}` : 'Installer dans ce lit'}</Button>}
            {canManage && bed && bed.bed_id !== w.reserved_bed_id && (
              <Button variant="outline" disabled={pending || changed} onClick={() => run('reserve')}>Réserver ce lit pour plus tard</Button>
            )}
            {canManage && w.reserved_bed_id && (
              <Button variant="outline" disabled={pending || changed} onClick={() => run('release')}>Libérer le lit {w.reserved_bed_code}</Button>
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
  const canAdmit = useCan('hospitalization.admit')
  const canManage = useCan('hospitalization.manage_beds')
  const title = canAdmit ? (canManage ? 'Installer ou réserver un lit' : 'Installer un patient') : 'Réserver un lit'
  return (
    <ModulePage color="hospitalization" title={title} icon="bed">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : waiting.data && board.data ? (
        row ? (
          <div className="space-y-4">
            <StaleNotice query={waiting.isError ? waiting : board} />
            <InstallForm key={admissionId} waiting={row} rows={board.data} />
          </div>
        ) : (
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
