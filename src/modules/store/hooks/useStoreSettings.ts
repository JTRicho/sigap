import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/storeSettingsService'
import type { HistoryFilter } from '../types'

// Sous la clé « store » : une opération du magasin relit aussi les emplacements, et l'inverse.
const root = 'store'

export function useLocations(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'locations', facilityId], queryFn: () => service.listLocations(facilityId), enabled: enabled && facilityId !== '' })
}
export function useNextCode(facilityId: string, parentId: string | null, level: number, enabled: boolean) {
  return useQuery({
    queryKey: [root, 'next-code', facilityId, parentId, level], queryFn: () => service.nextLocationCode(facilityId, parentId, level),
    enabled: enabled && facilityId !== '', refetchOnMount: 'always',
  })
}
export function useCodeRules(facilityId: string) {
  return useQuery({ queryKey: [root, 'code-rules', facilityId], queryFn: () => service.listCodeRules(facilityId), enabled: facilityId !== '' })
}
export function useLocationCounts(facilityId: string) {
  return useQuery({ queryKey: [root, 'location-counts', facilityId], queryFn: () => service.listLocationCounts(facilityId), enabled: facilityId !== '' })
}
export function useLocationContents(facilityId: string, locationId: string | null) {
  return useQuery({ queryKey: [root, 'location-contents', facilityId, locationId], queryFn: () => service.getLocationContents(facilityId, locationId), enabled: facilityId !== '' })
}
export function useLocationPlan(facilityId: string, locationId: string) {
  return useQuery({ queryKey: [root, 'location-plan', facilityId, locationId], queryFn: () => service.listPlannedPlaces(facilityId, { locationId }), enabled: facilityId !== '' })
}
export function useItemPlan(facilityId: string, itemId: string) {
  return useQuery({ queryKey: [root, 'item-plan', facilityId, itemId], queryFn: () => service.listPlannedPlaces(facilityId, { itemId }), enabled: facilityId !== '' && itemId !== '' })
}
export function useItemPlaces(facilityId: string, itemIds: string[]) {
  return useQuery({
    queryKey: [root, 'item-places', facilityId, ...itemIds], queryFn: () => service.listItemPlaces(facilityId, itemIds),
    enabled: facilityId !== '' && itemIds.length > 0,
  })
}
export function useDestinations(facilityId: string) {
  return useQuery({ queryKey: [root, 'destinations', facilityId], queryFn: () => service.listDestinations(facilityId), enabled: facilityId !== '' })
}
export function usePeople() {
  return useQuery({ queryKey: [root, 'people'], queryFn: service.listPeople })
}
export function useUnits(enabled = true) {
  return useQuery({ queryKey: [root, 'units'], queryFn: service.listUnits, enabled })
}
export function useCategories() {
  return useQuery({ queryKey: [root, 'categories'], queryFn: service.listCategories })
}
export function useItemSheet(by: { itemId: string } | { productId: string }) {
  return useQuery({ queryKey: [root, 'item-sheet', by], queryFn: () => service.getItemSheet(by) })
}
export function useCategoryRules(facilityId: string) {
  return useQuery({ queryKey: [root, 'category-rules', facilityId], queryFn: () => service.listCategoryRules(facilityId), enabled: facilityId !== '' })
}
export function useLotStates(facilityId: string) {
  return useQuery({ queryKey: [root, 'lot-states', facilityId], queryFn: () => service.listLotStates(facilityId), enabled: facilityId !== '' })
}
export function useHeldBatches(facilityId: string) {
  return useQuery({ queryKey: [root, 'held-batches', facilityId], queryFn: () => service.listHeldBatches(facilityId), enabled: facilityId !== '' })
}
export function useReasons() {
  return useQuery({ queryKey: [root, 'reasons'], queryFn: service.listReasons })
}
export function useLotHolds(facilityId: string, search: string) {
  return useInfiniteQuery({
    queryKey: [root, 'lot-holds', facilityId, search],
    queryFn: ({ pageParam }) => service.listLotHolds(facilityId, search, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === service.HISTORY_PAGE ? all.length * service.HISTORY_PAGE : undefined),
    enabled: facilityId !== '',
  })
}
export function useAlerts(facilityId: string) {
  return useQuery({ queryKey: [root, 'alerts', facilityId], queryFn: () => service.listAlerts(facilityId), enabled: facilityId !== '' })
}
export function useHistory(filter: HistoryFilter) {
  return useInfiniteQuery({
    queryKey: [root, 'history', filter],
    queryFn: ({ pageParam }) => service.listHistory(filter, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.length === service.HISTORY_PAGE ? last[last.length - 1].id : undefined),
    enabled: filter.facilityId !== '',
  })
}

/** Rechargé après succès ET après refus : un refus vient souvent de données périmées à l'écran. */
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: [root] }),
    // Un seuil change les achats proposés.
    queryClient.invalidateQueries({ queryKey: ['purchasing'] }),
  ])
}
export function useSaveRule() {
  return useMutation({ mutationFn: service.saveRule, onSettled: useInvalidate() })
}
export function useSaveCategoryRule() {
  return useMutation({ mutationFn: service.saveCategoryRule, onSettled: useInvalidate() })
}
export function useSetLotTracking() {
  return useMutation({ mutationFn: service.setLotTracking, onSettled: useInvalidate() })
}
export function useHoldLot() {
  return useMutation({ mutationFn: service.holdLot, onSettled: useInvalidate() })
}
export function useReleaseLot() {
  return useMutation({ mutationFn: service.releaseLot, onSettled: useInvalidate() })
}
export function useSaveReason() {
  return useMutation({ mutationFn: service.saveReason, onSettled: useInvalidate() })
}
export function useSetReasonActive() {
  return useMutation({ mutationFn: service.setReasonActive, onSettled: useInvalidate() })
}
export function useSaveAlert() {
  return useMutation({ mutationFn: service.saveAlert, onSettled: useInvalidate() })
}
export function useSaveLocation() {
  return useMutation({ mutationFn: service.saveLocation, onSettled: useInvalidate() })
}
export function useSetLocationActive() {
  return useMutation({ mutationFn: service.setLocationActive, onSettled: useInvalidate() })
}
export function useSaveCodeRules() {
  return useMutation({ mutationFn: service.saveCodeRules, onSettled: useInvalidate() })
}
export function useSavePlan() {
  return useMutation({ mutationFn: service.savePlannedPlaces, onSettled: useInvalidate() })
}
export function useMoveLot() {
  return useMutation({ mutationFn: service.moveLot, onSettled: useInvalidate() })
}
export function usePutAway() {
  return useMutation({ mutationFn: service.putAwayStock, onSettled: useInvalidate() })
}
export function useSaveDestination() {
  return useMutation({ mutationFn: service.saveDestination, onSettled: useInvalidate() })
}
export function useSetDestinationActive() {
  return useMutation({ mutationFn: service.setDestinationActive, onSettled: useInvalidate() })
}
export function useSaveUnit() {
  return useMutation({ mutationFn: service.saveUnit, onSettled: useInvalidate() })
}
export function useSetUnitActive() {
  return useMutation({ mutationFn: service.setUnitActive, onSettled: useInvalidate() })
}
export function useSaveItemUnits() {
  return useMutation({ mutationFn: service.saveItemUnits, onSettled: useInvalidate() })
}
export function useSaveCategory() {
  return useMutation({ mutationFn: service.saveCategory, onSettled: useInvalidate() })
}
export function useSetCategoryActive() {
  return useMutation({ mutationFn: service.setCategoryActive, onSettled: useInvalidate() })
}
export function useSetItemCategory() {
  return useMutation({ mutationFn: service.setItemCategory, onSettled: useInvalidate() })
}
