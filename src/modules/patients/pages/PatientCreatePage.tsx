import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { PatientForm } from '../components/PatientForm'
import { useCreatePatient } from '../hooks/usePatients'
import { EMPTY_PATIENT_FORM } from '../types'

export function PatientCreatePage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const create = useCreatePatient()

  return (
    <ModulePage color="patients" title="Nouveau patient" icon="user-plus">
      {!user?.facilityId ? (
        <p role="alert" className="text-red-800">
          Aucun établissement par défaut n'est associé à votre compte. Contactez l'administrateur.
        </p>
      ) : (
        <PatientForm
          initialValues={EMPTY_PATIENT_FORM}
          checkDuplicates
          submitLabel="Enregistrer le patient"
          cancelTo="/patients"
          submitting={create.isPending}
          serverError={create.error?.message ?? null}
          onSubmit={(values) =>
            create.mutate(
              { facilityId: user.facilityId!, values },
              { onSuccess: (patient) => navigate(`/patients/${patient.id}`, { replace: true }) },
            )
          }
        />
      )}
    </ModulePage>
  )
}
