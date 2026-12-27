import { Link, useParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { PatientCareSheet } from '../components/PatientCareSheet'

/** Feuille de soins d'un seul patient, ouverte depuis la liste des soins à faire. */
export function PatientCareSheetPage() {
  const { patientId = '' } = useParams()
  const canCare = useCan('consultation.care')
  const { data, isPending, isError, error } = usePatient(patientId)
  const patient = data?.patient
  return (
    <ModulePage color="consultation" title="Feuille de soins" icon="clipboard-check"
      footer={<>
        {canCare && <Link to="/feuille-de-soins" className="text-sm font-medium text-(--mod) underline">Tous les soins à faire</Link>}
        <Link to={`/patients/${patientId}`} className="text-sm font-medium text-(--mod) underline">Dossier du patient</Link>
      </>}>
      {isPending ? <p className="text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="text-red-800">{error.message}</p>
          : !patient ? <p className="text-slate-700">Ce patient est introuvable.</p> : (
            <div className="space-y-4">
              <div>
                <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
                <p className="text-sm text-slate-700"><span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}</p>
                <PatientAllergiesLine patientId={patient.id} />
              </div>
              <PatientCareSheet patientId={patient.id} patientName={patientFullName(patient)} />
            </div>
          )}
    </ModulePage>
  )
}
