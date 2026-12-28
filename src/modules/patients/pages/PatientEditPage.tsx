import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router'
import { Button } from '@/core/ui/Button'
import { PatientServiceError } from '../services/patientService'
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
    nationalId: p.national_id ?? '',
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
  const { data, isPending, isError, error, isFetching, isFetchedAfterMount } = usePatient(patientId)
  const update = useUpdatePatient(patientId)
  const queryClient = useQueryClient()
  // Quelqu'un d'autre a modifié la fiche entre-temps : on propose de la recharger.
  const conflict = update.error instanceof PatientServiceError && update.error.code === '40001'

  function reload() {
    update.reset()
    void queryClient.invalidateQueries({ queryKey: ['patients', 'detail', patientId] })
  }

  return (
    <ModulePage color="patients" title="Modifier la fiche patient" icon="edit">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : isFetching && !isFetchedAfterMount ? (
        // Attendre la version la plus récente avant d'afficher le formulaire (une seule fois :
        // une mise à jour en arrière-plan ne doit pas effacer ce qui est en cours de saisie).
        <p className="text-slate-600">Mise à jour de la fiche…</p>
      ) : (
        <>
        {conflict && (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-amber-900">
            <span>Cette fiche a été modifiée par quelqu'un d'autre pendant votre saisie.</span>
            <Button type="button" variant="dark" onClick={reload}>Recharger la fiche</Button>
          </div>
        )}
        <PatientForm
          key={data.patient.updated_at}
          initialValues={toFormValues(data.patient, data.contact)}
          checkDuplicates={false}
          submitLabel="Enregistrer les modifications"
          cancelTo={`/patients/${patientId}`}
          submitting={update.isPending}
          serverError={conflict ? null : (update.error?.message ?? null)}
          onSubmit={(values) =>
            update.mutate(
              { expectedUpdatedAt: data.patient.updated_at, values },
              { onSuccess: () => navigate(`/patients/${patientId}`, { replace: true }) },
            )
          }
        />
        </>
      )}
    </ModulePage>
  )
}
