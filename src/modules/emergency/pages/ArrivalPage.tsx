import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatAge } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { Notice } from '@/modules/hospitalization/components/Parts'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { useDebounced, usePatient, usePatientList } from '@/modules/patients/hooks/usePatients'
import { ArrivalForm } from '../components/ArrivalForm'
import { arrivalPath, triagePath } from '../components/emergencyDisplay'
import { usePatientVisit, useRegisterArrival, useRegisterUnknown } from '../hooks/useEmergency'
import type { VisitResult } from '../types'

/** Après l'enregistrement : le tri tout de suite pour qui peut le faire, sinon le tableau. */
function useAfterArrival() {
  const canTriage = useCan('emergency.triage')
  const navigate = useNavigate()
  return (visit: VisitResult) => void (canTriage
    ? navigate(triagePath(visit.id), { replace: true })
    : navigate('/urgences', { replace: true, state: { message: `Arrivée enregistrée (${visit.visit_number}). Prévenez l’infirmier pour le tri.` } }))
}

function PatientSearch() {
  const [query, setQuery] = useState('')
  const debounced = useDebounced(query)
  const canCreate = useCan('patient.create')
  const { data = [], isError, error, isPlaceholderData, isFetching } = usePatientList(debounced)
  const searching = debounced.trim().length >= 2
  // Résultats d'une recherche précédente : pas cliquables, pour ne jamais choisir le mauvais patient.
  const stale = query !== debounced || isPlaceholderData
  return (
    <div className="max-w-3xl space-y-4">
      <TextField label="Chercher le patient (nom, numéro ou téléphone)" type="search" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
      {isError && <Notice tone="error">{error.message}</Notice>}
      {searching && !isError && (
        data.length === 0 && !isFetching && !stale
          ? <p className="text-sm text-slate-700">Aucun patient ne correspond.</p>
          : (
            <ul aria-busy={stale} className={`divide-y divide-slate-100 text-sm ${stale ? 'pointer-events-none opacity-40' : ''}`}>
              {data.map((p) => (
                <li key={p.id}>
                  <Link to={arrivalPath(p.id)} className="flex flex-wrap items-baseline gap-3 px-2 py-2 hover:bg-slate-50">
                    <span className="font-semibold text-slate-900 underline">{patientFullName(p)}</span>
                    <span className="text-slate-600">{formatAge(p.birth_date, p.birth_date_is_estimated)}</span>
                    <span className="font-mono text-xs text-slate-600">{p.patient_number}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
      )}
      <p className="text-sm text-slate-700">
        {canCreate && <>Jamais venu ? <Link to="/patients/nouveau" className="underline">Créer son dossier</Link>, puis « Enregistrer aux urgences ». </>}
        Personne ne le connaît, ou il n’y a pas le temps ? <Link to="/urgences/inconnu" className="underline">Patient inconnu</Link>.
      </p>
    </div>
  )
}

function KnownArrival({ patientId, facilityId }: { patientId: string; facilityId: string }) {
  const { data, isPending, error } = usePatient(patientId)
  const { row } = usePatientVisit(patientId)
  const register = useRegisterArrival()
  const after = useAfterArrival()
  const patient = data?.patient
  if (isPending) return <p className="text-slate-600">Chargement…</p>
  // Relecture en échec après une coupure : la saisie en cours reste à l'écran.
  if (!data && error) return <Notice tone="error">{error.message}</Notice>
  if (!patient) return <p className="text-slate-700">Ce patient est introuvable.</p>
  if (patient.status === 'DECEASED') return <p className="text-slate-700">Ce patient est enregistré comme décédé.</p>
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
        <p className="text-sm text-slate-700">
          <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)} ·{' '}
          <Link to={arrivalPath()} className="underline">Ce n’est pas lui</Link>
        </p>
      </div>
      {row && !register.isSuccess
        ? <Notice tone="info">Ce patient est déjà aux urgences. <Link to="/urgences" className="underline">Voir le tableau</Link></Notice>
        : <ArrivalForm unknown={false} pending={register.isPending || register.isSuccess} mutation={register}
            onSubmit={(v) => register.mutate({ ...v, patientId, facilityId }, { onSuccess: after })} />}
    </div>
  )
}

/** Enregistrement d'une arrivée (?patient=…, sinon recherche). */
export function ArrivalPage() {
  const [params] = useSearchParams()
  const { user } = useAuth()
  const patientId = params.get('patient') ?? ''
  const facilityId = user?.facilityId ?? ''
  return (
    <ModulePage color="emergency" title="Arrivée aux urgences" icon="alert">
      {!facilityId ? <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
        : patientId ? <KnownArrival key={patientId} patientId={patientId} facilityId={facilityId} /> : <PatientSearch />}
    </ModulePage>
  )
}

/** Patient sans identité : un dossier provisoire est créé, à compléter dès que possible. */
export function UnknownArrivalPage() {
  const { user } = useAuth()
  const register = useRegisterUnknown()
  const after = useAfterArrival()
  const facilityId = user?.facilityId ?? ''
  return (
    <ModulePage color="emergency" title="Patient inconnu aux urgences" icon="alert">
      {!facilityId ? <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p> : (
        <div className="space-y-4">
          <p className="max-w-3xl text-sm text-slate-700">
            Un dossier provisoire au nom d’« INCONNU » est créé. Son vrai nom se complète ensuite depuis le tableau des urgences.
          </p>
          <ArrivalForm unknown pending={register.isPending || register.isSuccess} mutation={register}
            onSubmit={(v) => register.mutate({ ...v, facilityId }, { onSuccess: after })} />
        </div>
      )}
    </ModulePage>
  )
}
