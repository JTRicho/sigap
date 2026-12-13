import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { passageParams } from '../components/maternityDisplay'
import { PregnancyForm } from '../components/PregnancyForm'
import { useOngoingPregnancy, useRegisterPregnancy } from '../hooks/useMaternity'

/** Ouverture d'un suivi de grossesse (?patient=…), depuis le dossier ou la file d'attente. */
export function PregnancyNewPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const { user } = useAuth()
  const navigate = useNavigate()
  const patientQuery = usePatient(patientId)
  const ongoing = useOngoingPregnancy(patientId)
  const register = useRegisterPregnancy()
  const patient = patientQuery.data?.patient
  const suffix = passageParams(params)

  if (ongoing.data) return <Navigate to={`/maternite/grossesses/${ongoing.data.id}${suffix}`} replace />

  return (
    <ModulePage color="maternity" title="Ouvrir un suivi de grossesse" icon="baby">
      {!patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier de la patiente (menu <Link to="/patients" className="underline">Patients</Link>).
        </p>
      ) : patientQuery.isPending || ongoing.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Cette patiente est introuvable.</p>
      ) : patient.gender !== 'F' ? (
        <p className="text-slate-700">Un suivi de grossesse ne concerne qu’une patiente.</p>
      ) : patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Cette patiente est enregistrée comme décédée.</p>
      ) : !user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-4">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
            </h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          {ongoing.isError && <p role="alert" className="text-sm text-red-800">{ongoing.error.message}</p>}
          <PregnancyForm
            submitLabel="Ouvrir le suivi"
            pending={register.isPending}
            serverError={register.error?.message ?? null}
            onCancel={() => navigate(`/patients/${patient.id}`)}
            onSubmit={(input) => register
              .mutateAsync({ patientId: patient.id, facilityId: user.facilityId as string, input })
              .then((p) => navigate(`/maternite/grossesses/${p.id}${suffix}`, { replace: true }))}
          />
        </div>
      )}
    </ModulePage>
  )
}
