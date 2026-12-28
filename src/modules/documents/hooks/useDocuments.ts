import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/documentService'

const KEY = ['documents'] as const

/** Faits relus à chaque ouverture du formulaire : une venue ou un séjour a pu changer. */
export function useDocumentSources(patientId: string) {
  return useQuery({ queryKey: [...KEY, 'sources', patientId], queryFn: () => service.getDocumentSources(patientId), enabled: patientId !== '', staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false })
}

export function useDocument(id: string) {
  return useQuery({ queryKey: [...KEY, 'detail', id], queryFn: () => service.getDocument(id), enabled: id !== '' })
}

/** Payé ou non : la caisse encaisse pendant que la page est ouverte. */
export function useDocumentBilling(id: string) {
  return useQuery({ queryKey: [...KEY, 'billing', id], queryFn: () => service.getDocumentBilling(id), enabled: id !== '', refetchInterval: 60_000 })
}

export function usePatientDocuments(patientId: string, enabled: boolean) {
  return useQuery({ queryKey: [...KEY, 'patient', patientId], queryFn: () => service.listPatientDocuments(patientId), enabled })
}

export function useDocumentRegister(from: string, to: string, enabled: boolean) {
  return useQuery({ queryKey: [...KEY, 'register', from, to], queryFn: () => service.getRegister(from, to), enabled })
}

export function usePreviewDocument() {
  return useMutation({ mutationFn: service.previewDocument })
}

export function useIssueDocument() {
  const queryClient = useQueryClient()
  // Relu à la prochaine ouverture seulement : sur place, le document remplacé deviendrait « déjà annulé » et fermerait le formulaire.
  return useMutation({ mutationFn: service.issueDocument, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY, refetchType: 'none' }) })
}

export function useCancelDocument() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: service.cancelDocument, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}

export function useWithdrawDuplicate() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: service.withdrawDuplicate, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}

export function useRecordPrint() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: service.recordPrint, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}
