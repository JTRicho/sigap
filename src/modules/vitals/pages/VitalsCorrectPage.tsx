import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ageInYears, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { VitalSignsForm } from '../components/VitalSignsForm'
import { toFormValues } from '../components/vitalValues'
import { useCorrectVitals, useMarkEnteredInError, useVitalSigns } from '../hooks/useVitals'

/** Corriger une saisie de constantes, ou l'annuler si elle concerne le mauvais patient. */
export function VitalsCorrectPage() {
  const { vitalId = '' } = useParams()
  const navigate = useNavigate()
  const { data: vitals, isPending, isError, error } = useVitalSigns(vitalId)
  const patientQuery = usePatient(vitals?.patient_id ?? '')
  const correct = useCorrectVitals(vitalId)
  const cancel = useMarkEnteredInError(vitalId)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const patient = patientQuery.data?.patient
  const backTo = vitals ? `/patients/${vitals.patient_id}` : '/constantes'
  const done = () => navigate(backTo, { replace: true })

  return (
    <ModulePage color="vitals" title="Corriger des constantes" icon="pulse">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !vitals || vitals.status !== 'ACTIVE' ? (
        <p className="text-slate-700">Cette saisie est introuvable ou a déjà été annulée.</p>
      ) : !patient ? (
        <p className="text-slate-600">{patientQuery.isError ? patientQuery.error.message : 'Chargement…'}</p>
      ) : (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · saisie du {formatDayTime(vitals.recorded_at)}
            </p>
          </div>
          <VitalSignsForm
            key={vitals.updated_at}
            initialValues={toFormValues(vitals)}
            isAdult={ageInYears(patient.birth_date) >= 15}
            submitLabel="Enregistrer la correction"
            cancelTo={backTo}
            submitting={correct.isPending || cancel.isPending}
            serverError={correct.error?.message ?? cancel.error?.message ?? null}
            onSubmit={(measures) => correct.mutate({ expectedUpdatedAt: vitals.updated_at, measures }, { onSuccess: done })}
            extraActions={
              confirmCancel ? (
                <>
                  <Button type="button" variant="dark" disabled={cancel.isPending || correct.isPending}
                          onClick={() => cancel.mutate(vitals.updated_at, { onSuccess: done })}>
                    Confirmer l’annulation de la saisie
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setConfirmCancel(false)}>Retour</Button>
                </>
              ) : (
                <Button type="button" variant="outline" onClick={() => setConfirmCancel(true)}>
                  Saisie faite sur le mauvais patient
                </Button>
              )
            }
          />
        </div>
      )}
    </ModulePage>
  )
}
