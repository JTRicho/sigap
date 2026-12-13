import { useNavigate, useParams } from 'react-router'
import { ModulePage } from '@/core/ui/ModulePage'
import { PatientForm } from '../components/PatientForm'
import { usePatient, useUpdatePatient } from '../hooks/usePatients'
import type { Gender, PatientFormValues } from '../types'
import type { Patient, PatientContact } from '../types'

function toFormValues(p: Patient, c: PatientContact | null): PatientFormValues {
  return {
    lastName: p.last_name,
    firstName: p.first_name,
    middleName: p.middle_name ?? '',
    gender: p.gender as Gender,
    birthDate: p.birth_date,
    birthDateIsEstimated: p.birth_date_is_estimated,
    birthPlace: p.birth_place ?? '',
    nationality: p.nationality ?? '',
    maritalStatus: p.marital_status ?? '',
    occupation: p.occupation ?? '',
    phone: p.phone ?? '',
    email: p.email ?? '',
    address: p.address ?? '',
    bloodGroup: p.blood_group ?? '',
    contactName: c?.name ?? '',
    contactRelationship: c?.relationship ?? '',
    contactPhone: c?.phone ?? '',
  }
}

export function PatientEditPage() {
  const { patientId = '' } = useParams()
  const navigate = useNavigate()
  const { data, isPending, isError, error, isFetching } = usePatient(patientId)
  const update = useUpdatePatient(patientId)

  return (
    <ModulePage color="patients" title="Modifier la fiche patient" icon="edit">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : isFetching ? (
        <p className="text-slate-600">Mise à jour de la fiche…</p>
      ) : (
        <PatientForm
          key={data.patient.updated_at}
          initialValues={toFormValues(data.patient, data.contact)}
          checkDuplicates={false}
          submitLabel="Enregistrer les modifications"
          cancelTo={`/patients/${patientId}`}
          submitting={update.isPending}
          serverError={update.error?.message ?? null}
          onSubmit={(values) =>
            update.mutate(
              { expectedUpdatedAt: data.patient.updated_at, values },
              { onSuccess: () => navigate(`/patients/${patientId}`, { replace: true }) },
            )
          }
        />
      )}
    </ModulePage>
  )
}
