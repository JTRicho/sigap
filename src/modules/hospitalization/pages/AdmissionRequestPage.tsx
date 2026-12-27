import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { AdmissionForm } from '../components/AdmissionForm'
import { stayPath } from '../components/hospitalizationDisplay'
import { useRequestAdmission } from '../hooks/useHospitalization'

/** Demande d'hospitalisation (?patient=…, et l'intervention ou l'accouchement d'où elle vient ; ?retour=… : écran où revenir). */
export function AdmissionRequestPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const surgeryId = params.get('intervention') ?? undefined
  const encounterId = params.get('venue') ?? undefined
  const deliveryId = surgeryId ? undefined : (params.get('accouchement') ?? undefined)
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data, isPending, isError, error } = usePatient(patientId)
  const request = useRequestAdmission()
  const patient = data?.patient
  const facilityId = user?.facilityId ?? ''
  const returnTo = safeReturn(params.get('retour'), '')
  const back = returnTo ? returnTo : surgeryId ? `/bloc/${surgeryId}` : deliveryId ? `/maternite/accouchements/${deliveryId}` : `/patients/${patientId}`

  return (
    <ModulePage color="hospitalization" title="Demander une hospitalisation" icon="bed">
      {!patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>), puis
          « Demander une hospitalisation ».
        </p>
      ) : !facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Ce patient est décédé : aucune hospitalisation ne peut être demandée.</p>
      ) : (
        <div className="max-w-3xl space-y-4">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
            </h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
              {surgeryId && ' · après une intervention'}{deliveryId && ' · après un accouchement'}
            </p>
          </div>
          <AdmissionForm facilityId={facilityId} pending={request.isPending} error={request.error?.message}
            submitLabel="Envoyer la demande"
            onSubmit={(fields) => request.mutate({ ...fields, patientId: patient.id, facilityId, encounterId, surgeryId, deliveryId },
              { onSuccess: (a) => void navigate(returnTo || stayPath(a.id), { replace: true }) })}>
            <Link to={back} className="ml-auto text-sm underline">Annuler</Link>
          </AdmissionForm>
        </div>
      )}
    </ModulePage>
  )
}
