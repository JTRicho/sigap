import { patientsToBill, type BillableLists } from '../components/billables'
import { useCareSuppliesToBill } from './useCareSupplies'
import {
  useDeferredPayments, useDeliveriesToBill, useDocumentsToBill, useEmergenciesToBill, useImagingOrdersToBill, useLabOrdersToBill, useStaysToBill, useSurgeriesToBill,
  useVisitComplements, useVisitsToBill,
} from './useCash'

/** Toutes les listes « à facturer » de l'établissement. Une liste en erreur n'empêche pas de voir les autres. */
export function useBillables(facilityId: string) {
  const visits = useVisitsToBill(facilityId)
  const complements = useVisitComplements(facilityId)
  const emergencies = useEmergenciesToBill(facilityId)
  const labOrders = useLabOrdersToBill(facilityId)
  const imagingOrders = useImagingOrdersToBill(facilityId)
  const supplies = useCareSuppliesToBill(facilityId)
  const stays = useStaysToBill(facilityId)
  const surgeries = useSurgeriesToBill(facilityId)
  const deliveries = useDeliveriesToBill(facilityId)
  const documents = useDocumentsToBill(facilityId)
  const deferred = useDeferredPayments(facilityId)
  const queries = [visits, complements, emergencies, labOrders, imagingOrders, supplies, stays, surgeries, deliveries, documents, deferred]
  const lists: BillableLists = {
    visits: visits.data ?? [], complements: complements.data ?? [], emergencies: emergencies.data ?? [], labOrders: labOrders.data ?? [],
    imagingOrders: imagingOrders.data ?? [], supplies: supplies.data ?? [], stays: stays.data ?? [], surgeries: surgeries.data ?? [],
    deliveries: deliveries.data ?? [], documents: documents.data ?? [], deferred: deferred.data ?? [],
  }
  const patients = patientsToBill(lists)
  return {
    lists,
    patients,
    isPending: queries.some((q) => q.isPending),
    /** Listes que l'on n'a pas pu lire du tout (une actualisation ratée garde ce qui était affiché). */
    unread: (Object.entries({ VISIT: visits, STAY: stays, EMERGENCY: emergencies, SURGERY: surgeries, DELIVERY: deliveries, LAB: labOrders, IMAGING: imagingOrders, SUPPLIES: supplies, DOCUMENT: documents }))
      .flatMap(([kind, q]) => (q.error && q.data === undefined ? [{ kind, error: q.error }] : [])),
    errors: [...new Set(queries.flatMap((q) => (q.error ? [q.error.message] : [])))],
    refetch: () => Promise.all(queries.map((q) => q.refetch())),
  }
}
