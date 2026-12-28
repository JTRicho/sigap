import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ServiceError } from '@/core/data/serviceError'
import * as service from '../services/cashService'
import type { BillSource, DraftLine, WaiverReason } from '../types'

export const cashKeys = {
  all: ['cash'] as const,
  mySession: (userId: string) => ['cash', 'my-session', userId] as const,
  registers: (facilityId: string) => ['cash', 'registers', facilityId] as const,
  sessionPayments: (sessionId: string) => ['cash', 'session-payments', sessionId] as const,
  catalog: ['cash', 'catalog'] as const,
  methods: ['cash', 'methods'] as const,
  receipt: (invoiceId: string) => ['cash', 'receipt', invoiceId] as const,
  surgeriesToBill: (facilityId: string) => ['cash', 'surgeries-to-bill', facilityId] as const,
  deliveriesToBill: (facilityId: string) => ['cash', 'deliveries-to-bill', facilityId] as const,
  imagingOrdersToBill: (facilityId: string) => ['cash', 'imaging-orders-to-bill', facilityId] as const,
  labOrdersToBill: (facilityId: string) => ['cash', 'lab-orders-to-bill', facilityId] as const,
  staysToBill: (facilityId: string) => ['cash', 'stays-to-bill', facilityId] as const,
  staysToCheck: (facilityId: string) => ['cash', 'stays-to-check', facilityId] as const,
  emergenciesToBill: (facilityId: string) => ['cash', 'emergencies-to-bill', facilityId] as const,
  emergenciesToCheck: (facilityId: string) => ['cash', 'emergencies-to-check', facilityId] as const,
  quote: (patientId: string, facilityId: string, lines: DraftLine[]) =>
    ['cash', 'quote', patientId, facilityId, lines.map((l) => `${l.serviceId}x${l.quantity}`).join(',')] as const,
}

/**
 * Devis de la facture en préparation (tarif assuré ou non, parts patient / assureur).
 * L'ancien devis reste affiché pendant le recalcul (isPlaceholderData).
 */
export function useInvoiceQuote(patientId: string, facilityId: string, lines: DraftLine[], complementEncounterId?: string) {
  return useQuery({
    queryKey: complementEncounterId
      // Hors de la clé « cash » : une fois le complément payé, il n'y a plus de devis à relire.
      ? (['visit-complement-quote', complementEncounterId, lines[0]?.serviceId] as const)
      : cashKeys.quote(patientId, facilityId, lines),
    queryFn: () => (complementEncounterId ? service.quoteVisitComplement(complementEncounterId) : service.quoteInvoice(patientId, facilityId, lines)),
    enabled: patientId !== '' && facilityId !== '' && lines.length > 0,
    placeholderData: keepPreviousData,
    // Toujours relu : la carte du patient ou un prix a pu changer depuis le dernier calcul.
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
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

/** Acte du type de venue et complément dû après une réorientation. */
export function useVisitBilling(encounterId: string) {
  return useQuery({
    queryKey: ['billing', 'encounter', encounterId, 'visit'],
    queryFn: () => service.getVisitBilling(encounterId),
    enabled: encounterId !== '',
    refetchInterval: 20_000,
  })
}

/** Compléments à encaisser après une réorientation. */
export function useVisitComplements(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'visit-complements', facilityId],
    queryFn: () => service.listVisitComplements(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Patients qui ont trop payé après une réorientation (directeur financier). */
export function useVisitOverpayments(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'visit-overpayments', facilityId],
    queryFn: () => service.listVisitOverpayments(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Consultations à facturer : envoyées avant de payer, ou faites sans facture. */
export function useVisitsToBill(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'visits-to-bill', facilityId],
    queryFn: () => service.listVisitsToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Prestations à encaisser plus tard, avec l'accord de la caisse. */
export function useDeferredPayments(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'deferred-payments', facilityId],
    queryFn: () => service.listDeferredPayments(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Encaisser plus tard, ou retirer cet accord : la caisse, la file et les services se mettent à jour. */
export function usePaymentDeferral() {
  const invalidate = useInvalidateBilling()
  return useMutation({
    mutationFn: (action: { ticketId: string } | { source: BillSource } | { deferralId: string }) =>
      'ticketId' in action ? service.deferVisitPayment(action.ticketId)
        : 'source' in action ? service.deferItemPayment(action.source)
          : service.cancelPaymentDeferral(action.deferralId),
    onSettled: invalidate,
  })
}

/** Demandes d'examens à encaisser (urgentes d'abord). */
export function useLabOrdersToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.labOrdersToBill(facilityId),
    queryFn: () => service.listLabOrdersToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Demandes de radiologie à encaisser (urgentes d'abord). */
export function useImagingOrdersToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.imagingOrdersToBill(facilityId),
    queryFn: () => service.listImagingOrdersToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Forfaits du bloc à facturer (rafraîchis toutes les minutes : le bloc programme pendant ce temps). */
export function useSurgeriesToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.surgeriesToBill(facilityId),
    queryFn: () => service.listSurgeriesToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Forfaits d'accouchement à facturer (rafraîchis toutes les minutes : la maternité enregistre les naissances). */
export function useDeliveriesToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.deliveriesToBill(facilityId),
    queryFn: () => service.listDeliveriesToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Séjours d'hospitalisation à encaisser (rafraîchis toutes les minutes : les soins se notent pendant ce temps). */
export function useStaysToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.staysToBill(facilityId),
    queryFn: () => service.listStaysToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Séjours dont la facture ne correspond plus à ce qui a été fait. */
export function useStaysToCheck(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.staysToCheck(facilityId),
    queryFn: () => service.listStaysToCheck(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 300_000,
  })
}

/** Passages aux urgences à encaisser (les soins se notent pendant ce temps). */
export function useEmergenciesToBill(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.emergenciesToBill(facilityId),
    queryFn: () => service.listEmergenciesToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Passages aux urgences dont un soin facturé a été signalé en erreur. */
export function useEmergenciesToCheck(facilityId: string) {
  return useQuery({
    queryKey: cashKeys.emergenciesToCheck(facilityId),
    queryFn: () => service.listEmergenciesToCheck(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 300_000,
  })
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
        queryClient.invalidateQueries({ queryKey: ['surgery'] }),
        queryClient.invalidateQueries({ queryKey: ['maternity'] }),
        queryClient.invalidateQueries({ queryKey: ['lab'] }),
        queryClient.invalidateQueries({ queryKey: ['imaging'] }),
        queryClient.invalidateQueries({ queryKey: ['hospitalization'] }),
        queryClient.invalidateQueries({ queryKey: ['emergency', 'billing'] }),
      ]),
    onError: (error) => {
      // Un prix, la carte ou ses taux ont changé entre-temps (40001) : on recharge le catalogue
      // et le devis pour afficher le nouveau total et la nouvelle part du patient.
      if (error instanceof ServiceError && (error.code === '40001' || error.code === '40P01')) {
        return Promise.all([
          queryClient.invalidateQueries({ queryKey: cashKeys.catalog }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
          queryClient.invalidateQueries({ queryKey: ['visit-complement-quote'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'visits-to-bill'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'care-supplies'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'stays-to-bill'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'emergencies-to-bill'] }),
        ])
      }
      // Réseau coupé : le paiement est peut-être passé. Les listes ne doivent plus proposer l'ancien montant.
      if (error instanceof ServiceError && error.code === null) {
        void queryClient.invalidateQueries({ queryKey: ['cash', 'stays-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'emergencies-to-bill'] })
      }
      // Forfait refusé (déjà facturé ailleurs, intervention annulée…) : les listes de la caisse se mettent à jour.
      if (error instanceof ServiceError && error.code === '22023') {
        void queryClient.invalidateQueries({ queryKey: ['cash', 'surgeries-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'deliveries-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'lab-orders-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'stays-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'emergencies-to-bill'] })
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

// -----------------------------------------------------------------------------
// Dispense de paiement
// -----------------------------------------------------------------------------

/** Facture « à payer » de la venue (id) : le caissier la reprend au lieu d'en créer une autre. */
export function useEncounterOpenInvoice(encounterId: string, enabled = true) {
  return useQuery({
    queryKey: ['billing', 'encounter-open', encounterId],
    queryFn: () => service.getEncounterOpenInvoice(encounterId),
    enabled: enabled && encounterId !== '',
    // Toujours relu : la facture a pu être réglée, dispensée ou annulée à l'instant, ailleurs.
    staleTime: 0,
    refetchInterval: 20_000,
  })
}

/** Facture à payer : suivie toutes les 15 s tant qu'une dispense attend la décision d'un responsable. */
export function useInvoiceDue(invoiceId: string) {
  return useQuery({
    queryKey: ['cash', 'invoice-due', invoiceId],
    queryFn: () => service.getInvoiceDue(invoiceId),
    enabled: invoiceId !== '',
    refetchInterval: (query) =>
      query.state.data?.waivers.some((w) => w.status === 'REQUESTED') ? 15_000 : false,
  })
}

/** Après une demande, un retrait ou un paiement : caisse, file, dossier patient, dispenses. */
function useInvalidateBilling() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: cashKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['queue'] }),
      queryClient.invalidateQueries({ queryKey: ['billing'] }),
      queryClient.invalidateQueries({ queryKey: ['waivers'] }),
      queryClient.invalidateQueries({ queryKey: ['surgery'] }),
      queryClient.invalidateQueries({ queryKey: ['maternity'] }),
      queryClient.invalidateQueries({ queryKey: ['lab'] }),
      queryClient.invalidateQueries({ queryKey: ['imaging'] }),
      queryClient.invalidateQueries({ queryKey: ['hospitalization'] }),
      queryClient.invalidateQueries({ queryKey: ['emergency', 'billing'] }),
    ])
}

/** Forfait : avance déjà versée, toujours relue à l'ouverture de l'écran. */
export function useForfaitAdvance(kind: 'surgery' | 'delivery' | undefined, id: string) {
  return useQuery({
    queryKey: ['cash', 'forfait-advance', kind, id],
    queryFn: () => service.getForfaitAdvance(kind ?? 'surgery', id),
    enabled: kind !== undefined && id !== '',
    staleTime: 0,
  })
}

export function useBillForfait() {
  const invalidate = useInvalidateBilling()
  return useMutation({ mutationFn: service.billForfait, onSuccess: invalidate, onError: invalidate })
}

export function useForfaitsToComplete(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'forfaits-to-complete', facilityId],
    queryFn: () => service.listForfaitsToComplete(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Accouchements en cours et avances pas encore utilisées. */
export function useDeliveryAdvances(facilityId: string) {
  return useQuery({
    queryKey: ['cash', 'delivery-advances', facilityId],
    queryFn: () => service.listDeliveryAdvances(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

export function useTakeDeliveryAdvance() {
  const invalidate = useInvalidateBilling()
  return useMutation({ mutationFn: service.takeDeliveryAdvance, onSuccess: invalidate, onError: invalidate })
}

/** Remboursements : à rendre (caisse), ou suivi complet (directeur financier). */
export function useRefunds(facilityId: string, pendingOnly = false) {
  return useQuery({
    queryKey: ['cash', 'refunds', facilityId, pendingOnly],
    queryFn: () => service.listRefunds(facilityId, pendingOnly),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

/** Un remboursement change la caisse, les factures, les finances et les sorties d'espèces. */
function useRefundAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const invalidate = useInvalidateBilling()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['finance'] }), queryClient.invalidateQueries({ queryKey: ['treasury'] })]),
  })
}

export function useOrderRefund() {
  return useRefundAction(({ target, reason }: { target: { invoiceId: string } | { advanceId: string }; reason: string }) => service.orderRefund(target, reason))
}

/** Reçu d'une avance de maternité. */
export function useAdvance(paymentId: string) {
  return useQuery({ queryKey: ['cash', 'advance', paymentId], queryFn: () => service.getAdvance(paymentId), enabled: paymentId !== '' })
}

/** Interventions annulées dont le forfait est payé. */
export function useRefundsToOrder(facilityId: string) {
  return useQuery({ queryKey: ['cash', 'refunds-to-order', facilityId], queryFn: () => service.listRefundsToOrder(facilityId), enabled: facilityId !== '', refetchInterval: 60_000 })
}

export function useMaternalDeath(patientId: string) {
  return useQuery({ queryKey: ['billing', 'maternal-death', patientId], queryFn: () => service.isMaternalDeath(patientId), enabled: patientId !== '' })
}

export function useCancelRefund() {
  return useRefundAction(({ refundId, reason }: { refundId: string; reason: string }) => service.cancelRefund(refundId, reason))
}

export function usePayRefund() {
  return useRefundAction(service.payRefund)
}

/** Reste dû par un patient sur ses factures (rappel après un décès). */
export function usePatientDue(patientId: string, enabled: boolean) {
  return useQuery({ queryKey: ['billing', 'patient-due', patientId], queryFn: () => service.getPatientDue(patientId), enabled: enabled && patientId !== '' })
}

export function useRequestWaiver() {
  const invalidate = useInvalidateBilling()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: service.requestWaiver,
    onSuccess: invalidate,
    onError: (error) => {
      if (error instanceof ServiceError && error.code === '22023') {
        void queryClient.invalidateQueries({ queryKey: ['cash', 'surgeries-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'deliveries-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'lab-orders-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'stays-to-bill'] })
        void queryClient.invalidateQueries({ queryKey: ['cash', 'emergencies-to-bill'] })
      }
      if (error instanceof ServiceError && (error.code === '40001' || error.code === '40P01')) {
        return Promise.all([
          queryClient.invalidateQueries({ queryKey: cashKeys.catalog }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
          queryClient.invalidateQueries({ queryKey: ['visit-complement-quote'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'visits-to-bill'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'care-supplies'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'stays-to-bill'] }),
          queryClient.invalidateQueries({ queryKey: ['cash', 'emergencies-to-bill'] }),
        ])
      }
    },
  })
}

export function useRequestWaiverForInvoice() {
  const invalidate = useInvalidateBilling()
  return useMutation({
    mutationFn: ({ invoiceId, reason, comment }: { invoiceId: string; reason: WaiverReason; comment: string }) =>
      service.requestWaiverForInvoice(invoiceId, reason, comment),
    onSuccess: invalidate,
    // Refus (déjà traitée ailleurs…) : on recharge pour montrer l'état réel.
    onError: invalidate,
  })
}

export function useWithdrawWaiver() {
  const invalidate = useInvalidateBilling()
  return useMutation({ mutationFn: (waiverId: string) => service.withdrawWaiver(waiverId), onSuccess: invalidate, onError: invalidate })
}

export function usePayInvoiceBalance() {
  const invalidate = useInvalidateBilling()
  return useMutation({ mutationFn: (input: service.PayBalanceInput) => service.payInvoiceBalance(input), onSuccess: invalidate, onError: invalidate })
}

/** N° de bon de prise en charge : recharge le reçu, la facture à payer et les montants dus par assureur. */
export function useSetPriorAuthorization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ invoiceId, number }: { invoiceId: string; number: string }) =>
      service.setPriorAuthorization(invoiceId, number),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: cashKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['billing'] }),
        queryClient.invalidateQueries({ queryKey: ['finance', 'receivables'] }),
      ]),
  })
}

/** Annule une facture d'hospitalisation ou des urgences sans paiement (billing.cancel) : elle ne figure dans aucune session de caisse. */
export function useCancelUnpaidInvoice() {
  const invalidate = useInvalidateBilling()
  return useMutation({
    mutationFn: (v: { invoiceId: string; reason: string }) => service.cancelUnpaidInvoice(v.invoiceId, v.reason),
    onSettled: invalidate,
  })
}
