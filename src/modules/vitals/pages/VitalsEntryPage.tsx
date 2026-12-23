import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Button } from '@/core/ui/Button'
import { useAuth } from '@/core/auth/useAuth'
import { ageInYears } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { isPresent } from '@/modules/emergency/components/recordDisplay'
import { useRecord } from '@/modules/emergency/hooks/useRecord'
import { VitalSignsForm } from '../components/VitalSignsForm'
import { useRecordVitals } from '../hooks/useVitals'

/** Refus venant de la fin du passage (et non des mesures) : on peut garder les mesures. */
function isTicketError(error: Error | null): boolean {
  const message = error?.message ?? ''
  return message.includes('prise en charge') || message.includes('servir les patients')
}

/**
 * Saisie des constantes d'un patient.
 * Depuis la file : ?patient=…&venue=…&ticket=…&suite=Caisse → enregistre et termine le passage.
 * Depuis la fiche : ?patient=… → enregistre seulement.
 * Depuis les urgences : ?patient=…&venue=…&urgence=… → enregistre et revient au dossier des urgences.
 */
export function VitalsEntryPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const venue = params.get('venue') ?? undefined
  const ticketId = params.get('ticket') ?? undefined
  const nextName = params.get('suite')
  const navigate = useNavigate()
  const { user } = useAuth()
  const { data, isPending, isError, error } = usePatient(patientId)
  const record = useRecordVitals()
  const [withoutTicket, setWithoutTicket] = useState(false)
  const patient = data?.patient
  const emergencyId = params.get('urgence')
  // Aux urgences, une nouvelle consultation change la venue pendant la mesure : on relit la venue en cours.
  const visit = useRecord(emergencyId ?? '')
  const gone = visit.data ? !isPresent(visit.data.visit) : false
  const checking = useRef(false)
  async function currentEncounter(): Promise<string | undefined> {
    if (!emergencyId) return venue
    const fresh = (await visit.refetch()).data?.visit
    if (!fresh || fresh.patient_id !== patientId) return venue
    // Parti entre-temps : les mesures sont gardées dans la fiche du patient.
    return isPresent(fresh) ? fresh.encounter_id : undefined
  }
  const backTo = ticketId ? '/file-attente' : emergencyId ? `/urgences/${encodeURIComponent(emergencyId)}` : `/patients/${patientId}`

  return (
    <ModulePage color="vitals" title="Prise des constantes" icon="pulse">
      {!patientId ? (
        <p className="text-slate-700">Aucun patient choisi. <Link to="/file-attente" className="underline">Aller à la file d’attente</Link></p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : !user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          {gone && <p role="status" className="text-sm font-semibold text-amber-900">Ce passage aux urgences est terminé : les mesures seront gardées dans la fiche du patient.</p>}
          <VitalSignsForm
            isAdult={ageInYears(patient.birth_date) >= 15}
            submitLabel={
              ticketId && !withoutTicket
                ? nextName ? `Enregistrer et envoyer à : ${nextName}` : 'Enregistrer et terminer la venue'
                : 'Enregistrer'
            }
            cancelTo={backTo}
            submitting={record.isPending}
            serverError={record.error?.message ?? null}
            onSubmit={(measures) => {
              if (checking.current) return
              checking.current = true
              void currentEncounter().then((encounterId) => record.mutate(
                {
                  patientId,
                  facilityId: user.facilityId as string,
                  encounterId,
                  completeTicketId: withoutTicket ? undefined : ticketId,
                  measures,
                },
                { onSuccess: () => navigate(backTo, { replace: true }) },
              )).finally(() => { checking.current = false })
            }}
            extraActions={
              // Le passage n'a pas pu être terminé (patient remis en attente par un collègue…) :
              // on peut quand même garder les mesures, sans toucher à la file.
              ticketId && !withoutTicket && isTicketError(record.error) ? (
                <Button type="button" variant="outline" onClick={() => { record.reset(); setWithoutTicket(true) }}>
                  Enregistrer sans terminer le passage
                </Button>
              ) : undefined
            }
          />
        </div>
      )}
    </ModulePage>
  )
}
