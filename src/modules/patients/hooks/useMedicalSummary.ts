import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AllergyInput, HistoryInput, MedicalKind, MedicalTopic, TreatmentInput } from '../medicalTypes'
import * as service from '../services/medicalService'

export type MedicalChange =
  | { type: 'allergy'; values: AllergyInput }
  | { type: 'history'; values: HistoryInput }
  | { type: 'treatment'; values: TreatmentInput }
  | { type: 'none'; topic: MedicalTopic; none: boolean }
  | { type: 'close'; kind: MedicalKind; id: string; status: string; reason: string }

export function useMedicalSummary(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['patients', 'medical', patientId],
    queryFn: () => service.getMedicalSummary(patientId),
    enabled: enabled && patientId !== '',
  })
}

/** Toute écriture dans le résumé médical ; même en cas de refus, on relit (un collègue a pu écrire). */
export function useMedicalChange(patientId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (change: MedicalChange) => {
      switch (change.type) {
        case 'allergy': return service.addAllergy(patientId, change.values)
        case 'history': return service.addHistoryItem(patientId, change.values)
        case 'treatment': return service.addTreatment(patientId, change.values)
        case 'none': return service.setNoneKnown(patientId, change.topic, change.none)
        case 'close': return service.closeItem(change.kind, change.id, change.status, change.reason)
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['patients', 'medical', patientId] }),
  })
}
