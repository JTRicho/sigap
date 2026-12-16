import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { PatientForm } from '../components/PatientForm'
import { useCreatePatient } from '../hooks/usePatients'
import { addCard } from '@/modules/insurance/services/insuranceService'
import type { PendingCard } from '@/modules/insurance/components/PatientInsuranceCard'
import { EMPTY_PATIENT_FORM } from '../types'

export function PatientCreatePage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const create = useCreatePatient()
  // Enregistrement de la carte en cours (après le dossier) : le bouton reste bloqué.
  const [savingCard, setSavingCard] = useState(false)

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
          submitting={create.isPending || savingCard}
          serverError={create.error?.message ?? null}
          withInsurance
          onSubmit={(values, card) =>
            create.mutate(
              { facilityId: user.facilityId!, values },
              {
                onSuccess: async (patient) => {
                  let pendingCard: PendingCard | null = null
                  if (card) {
                    // Le dossier existe déjà : si la carte est refusée, la fiche la reprend avec le message.
                    setSavingCard(true)
                    try {
                      await addCard(patient.id, card)
                    } catch (e) {
                      pendingCard = { draft: card, error: e instanceof Error ? e.message : 'erreur inconnue' }
                    }
                  }
                  navigate(`/patients/${patient.id}`, { replace: true, state: pendingCard ? { pendingCard } : null })
                },
              },
            )
          }
        />
      )}
    </ModulePage>
  )
}
