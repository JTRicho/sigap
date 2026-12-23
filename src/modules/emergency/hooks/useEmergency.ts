import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { useDebounced } from '@/modules/patients/hooks/usePatients'
import * as service from '../services/emergencyService'
import type { ArrivalFields, TriageFindings, VisitVersion } from '../types'

export const emergencyKeys = {
  all: ['emergency'] as const,
  board: (facilityId: string) => ['emergency', 'board', facilityId] as const,
  levels: ['emergency', 'levels'] as const,
  signs: ['emergency', 'signs'] as const,
  suggestion: (visitId: string, findings: TriageFindings) => ['emergency', 'suggestion', visitId, findings] as const,
}

/** Tableau des urgences, relu toutes les 20 secondes (plusieurs personnes y travaillent). */
export function useBoard(facilityId: string, enabled = true) {
  return useQuery({
    queryKey: emergencyKeys.board(facilityId),
    queryFn: () => service.getBoard(facilityId),
    enabled: enabled && facilityId !== '',
    refetchInterval: 20_000,
  })
}

/** Passage en cours d'un patient ; row vide si la personne n'a pas accès aux urgences ou si le patient n'y est pas. */
export function usePatientVisit(patientId: string) {
  const { user } = useAuth()
  const canView = useCan('emergency.view')
  const board = useBoard(user?.facilityId ?? '', canView)
  return { board, row: board.data?.find((r) => r.patient_id === patientId) ?? null }
}

export function useLevels() {
  return useQuery({ queryKey: emergencyKeys.levels, queryFn: service.listLevels, staleTime: 600_000 })
}
/** Signes proposés au tri : l'administrateur peut en retirer un pendant une saisie. */
export function useSigns() {
  return useQuery({ queryKey: emergencyKeys.signs, queryFn: service.listSigns, staleTime: 60_000, refetchInterval: 60_000, refetchOnMount: 'always' })
}

export function useAllSigns() {
  return useQuery({ queryKey: ['emergency', 'signs', 'all'], queryFn: service.listAllSigns })
}

/** Réglage du tri : les niveaux et les signes se relisent partout. */
function useSetting<V>(mutationFn: (v: V) => Promise<void>) {
  const queryClient = useQueryClient()
  return useMutation({ networkMode: 'always', mutationFn: (v: V) => mutationFn(v), onSettled: () => queryClient.invalidateQueries({ queryKey: emergencyKeys.all }) })
}
export function useSetLevel() {
  return useSetting(service.setLevel)
}
export function useSetSign() {
  return useSetting(service.setSign)
}

/** Niveau proposé pendant la saisie ; « stale » tant qu'il ne correspond pas encore à ce qui est affiché. */
export function useSuggestion(visitId: string, findings: TriageFindings) {
  const text = JSON.stringify(findings)
  const debounced = useDebounced(text, 400)
  const query = useQuery({
    queryKey: emergencyKeys.suggestion(visitId, JSON.parse(debounced) as TriageFindings),
    queryFn: () => service.suggestTriage(visitId, JSON.parse(debounced) as TriageFindings),
    placeholderData: keepPreviousData,
    // Sans réseau, le dire tout de suite plutôt que d'attendre en silence.
    networkMode: 'always',
  })
  return { ...query, stale: text !== debounced || query.isPlaceholderData || query.isFetching }
}

/** Une prise en charge, un décès ou un soin se voit aussi ailleurs. */
const OTHERS = ['patients', 'queue', 'vitals', 'consultations', 'hospitalization', 'pharmacy']

/**
 * Toute écriture périme les écrans touchés (tableau, fiche patient, file d'attente), réussie ou non.
 * « always » : sans réseau, l'écriture échoue tout de suite, au lieu de partir plus tard avec une heure fausse.
 */
export function useWrite<V, R>(mutationFn: (v: V) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: (v: V) => mutationFn(v),
    onSettled: () => {
      // Les niveaux et les signes ne changent pas : les relire ici viderait un écran en cours de saisie si le réseau tombe.
      void queryClient.invalidateQueries({ predicate: ({ queryKey: [module, kind] }) =>
        (module === 'emergency' && !['levels', 'signs', 'doctors'].includes(String(kind))) || OTHERS.includes(String(module)) })
    },
  })
}

export function useRegisterArrival() {
  return useWrite((v: ArrivalFields & { patientId: string; facilityId: string; allergies: string; requestId: string }) => service.registerArrival(v))
}
export function useRegisterUnknown() {
  return useWrite((v: ArrivalFields & { facilityId: string; gender: string; age: number; ageMonths?: number; requestId: string }) => service.registerUnknown(v))
}
export function useSaveTriage() {
  return useWrite((v: { visit: VisitVersion; input: Parameters<typeof service.saveTriage>[1] }) => service.saveTriage(v.visit, v.input))
}
export function useIdentify() {
  return useWrite((v: { visit: VisitVersion; input: service.Identity }) => service.identifyPatient(v.visit, v.input))
}
export function useEndWaiting() {
  return useWrite((v: { action: service.WaitingAction; visit: VisitVersion; text: string }) => service.endWaiting(v.action, v.visit, v.text))
}
