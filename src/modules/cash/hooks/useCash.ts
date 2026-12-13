import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ServiceError } from '@/core/data/serviceError'
import * as service from '../services/cashService'

export const cashKeys = {
  all: ['cash'] as const,
  mySession: (userId: string) => ['cash', 'my-session', userId] as const,
  registers: (facilityId: string) => ['cash', 'registers', facilityId] as const,
  sessionPayments: (sessionId: string) => ['cash', 'session-payments', sessionId] as const,
  catalog: ['cash', 'catalog'] as const,
  methods: ['cash', 'methods'] as const,
  receipt: (invoiceId: string) => ['cash', 'receipt', invoiceId] as const,
}

export function useMyOpenSession(userId: string) {
  return useQuery({
    queryKey: cashKeys.mySession(userId),
    queryFn: () => service.getMyOpenSession(userId),
    enabled: userId !== '',
  })
}

export function useRegisters(facilityId: string, enabled = true) {
  return useQuery({
    queryKey: cashKeys.registers(facilityId),
    queryFn: () => service.listRegisters(facilityId),
    enabled: enabled && facilityId !== '',
  })
}

/** refetchInterval : pour suivre une session encore ouverte depuis un autre poste. */
export function useSessionPayments(sessionId: string, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: cashKeys.sessionPayments(sessionId),
    queryFn: () => service.listSessionPayments(sessionId),
    enabled: sessionId !== '',
    refetchInterval,
  })
}

export function useCatalog() {
  return useQuery({ queryKey: cashKeys.catalog, queryFn: service.listCatalog })
}

export function usePaymentMethods() {
  return useQuery({ queryKey: cashKeys.methods, queryFn: service.listPaymentMethods })
}

export function useReceipt(invoiceId: string) {
  return useQuery({
    queryKey: cashKeys.receipt(invoiceId),
    queryFn: () => service.getReceipt(invoiceId),
    enabled: invoiceId !== '',
  })
}

function useInvalidateCash() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: cashKeys.all })
}

export function useOpenSession() {
  const invalidate = useInvalidateCash()
  return useMutation({
    mutationFn: ({ registerId, openingFloat }: { registerId: string; openingFloat: number }) =>
      service.openSession(registerId, openingFloat),
    onSuccess: invalidate,
  })
}

export function useCloseSession() {
  const invalidate = useInvalidateCash()
  return useMutation({
    mutationFn: ({ sessionId, countedCash, notes }: { sessionId: string; countedCash: number; notes: string }) =>
      service.closeSession(sessionId, countedCash, notes),
    onSuccess: invalidate,
    // Session déjà clôturée ailleurs : on recharge pour montrer l'état réel.
    onError: invalidate,
  })
}

/** Après un encaissement : caisse, file d'attente (le patient a changé de file) et dossier patient. */
export function useInvoiceAndPay() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: service.createInvoiceAndPay,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: cashKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['queue'] }),
        queryClient.invalidateQueries({ queryKey: ['billing'] }),
      ]),
    onError: (error) => {
      // Un prix a changé entre-temps (40001) : on recharge le catalogue pour afficher le nouveau total.
      if (error instanceof ServiceError && error.code === '40001') {
        return queryClient.invalidateQueries({ queryKey: cashKeys.catalog })
      }
      // Session clôturée entre-temps (par le directeur financier…) : l'écran le montrera.
      if (error instanceof ServiceError && error.message.includes('session de caisse')) {
        return queryClient.invalidateQueries({ queryKey: ['cash', 'my-session'] })
      }
    },
  })
}

export function usePatientInvoices(patientId: string, enabled = true) {
  return useQuery({
    queryKey: ['billing', 'patient', patientId],
    queryFn: () => service.listPatientInvoices(patientId),
    enabled: enabled && patientId !== '',
  })
}

/** La venue est-elle payée ? (numéro de facture, ou null) */
export function useEncounterPaidInvoice(encounterId: string, enabled = true) {
  return useQuery({
    queryKey: ['billing', 'encounter', encounterId],
    queryFn: () => service.getEncounterPaidInvoice(encounterId),
    enabled: enabled && encounterId !== '',
    // Une facture annulée ou créée ailleurs se voit sans recharger la page.
    refetchInterval: 20_000,
  })
}
