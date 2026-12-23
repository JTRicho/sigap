import { useQuery, useQueryClient } from '@tanstack/react-query'
import { planRange, type PlanPeriod } from '../components/careDisplay'
import * as service from '../services/careService'
import type { Versioned } from '../services/hospitalizationService'
import { hospitalizationKeys, useWrite } from './useHospitalization'

/** Plan de soins d'un patient ou d'un service, relu chaque minute (les bornes suivent l'heure). */
export function useCarePlan(facilityId: string, period: PlanPeriod, scope: { admissionId?: string; serviceId?: string }) {
  return useQuery({
    queryKey: hospitalizationKeys.plan(facilityId, period, scope),
    queryFn: () => service.getCarePlan({ facilityId, ...planRange(period), ...scope }),
    enabled: facilityId !== '' && Boolean(scope.admissionId ?? scope.serviceId),
    refetchInterval: 60_000,
  })
}

export function useCareOrders(admissionId: string) {
  return useQuery({
    queryKey: hospitalizationKeys.orders(admissionId), queryFn: () => service.listOrders(admissionId), refetchInterval: 60_000,
  })
}

export function useUnlinked(admissionId: string, enabled = true) {
  return useQuery({
    queryKey: hospitalizationKeys.unlinked(admissionId), queryFn: () => service.listUnlinked(admissionId), enabled, refetchInterval: 60_000,
  })
}

export function usePrescribeCare() {
  return useWrite(service.prescribeCare)
}
export function useStopOrder() {
  return useWrite((v: { order: Versioned; reason: string; enteredInError: boolean }) => service.stopOrder(v.order, v.reason, v.enteredInError))
}
export function usePerformCare() {
  const queryClient = useQueryClient()
  return useWrite(async (input: service.PerformInput) => {
    await service.performCare(input)
    // Le produit utilisé est déduit de ce que la pharmacie a remis.
    if (input.products?.length) void queryClient.invalidateQueries({ queryKey: ['pharmacy'] })
  })
}
