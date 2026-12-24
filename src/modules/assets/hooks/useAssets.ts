import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/assetService'

const root = 'assets'

/** Relu à chaque ouverture : une écriture validée entre-temps ajoute un achat. */
export function usePurchases(facilityId: string, includeIgnored = false, enabled = true) {
  return useQuery({
    queryKey: [root, 'purchases', facilityId, includeIgnored], queryFn: () => service.listPurchases({ facilityId, includeIgnored }),
    enabled: enabled && facilityId !== '', refetchOnMount: 'always',
  })
}
export function useCategories() {
  return useQuery({ queryKey: [root, 'categories'], queryFn: service.listCategories })
}
export function useServices(facilityId: string) {
  return useQuery({ queryKey: [root, 'services', facilityId], queryFn: () => service.listServices(facilityId), enabled: facilityId !== '' })
}
export function useSuppliers() {
  return useQuery({ queryKey: [root, 'suppliers'], queryFn: service.listSuppliers })
}
export function useRegister(facilityId: string) {
  return useQuery({ queryKey: [root, 'register', facilityId], queryFn: () => service.listRegister(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useRegisterRow(facilityId: string, assetId: string) {
  return useQuery({ queryKey: [root, 'row', facilityId, assetId], queryFn: () => service.getRegisterRow({ facilityId, assetId }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useAsset(id: string) {
  return useQuery({ queryKey: [root, 'asset', id], queryFn: () => service.getAsset(id), refetchOnMount: 'always' })
}
export function useAssetsToValidate(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'to-validate', facilityId], queryFn: () => service.listAssetsByStatus({ facilityId, status: 'TO_VALIDATE' }), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useRefusedAssets(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'refused', facilityId], queryFn: () => service.listAssetsByStatus({ facilityId, status: 'REFUSED' }), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useRevisions(facilityId: string) {
  return useQuery({ queryKey: [root, 'revisions', facilityId], queryFn: () => service.listRevisions(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function usePlansToValidate(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'plans-to-validate', facilityId], queryFn: () => service.listPlansToValidate(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function usePlans(assetId: string) {
  return useQuery({ queryKey: [root, 'plans', assetId], queryFn: () => service.listPlans(assetId), refetchOnMount: 'always' })
}
export function useSchedule(id: string, year?: number) {
  return useQuery({ queryKey: [root, 'schedule', id, year ?? null], queryFn: () => service.getSchedule({ id, year }), refetchOnMount: 'always' })
}
export function useMovements(assetId: string) {
  return useQuery({ queryKey: [root, 'movements', assetId], queryFn: () => service.listMovements(assetId) })
}
export function useAccountCheck(facilityId: string) {
  return useQuery({ queryKey: [root, 'account-check', facilityId], queryFn: () => service.checkAccounts(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useDisposals(facilityId: string) {
  return useQuery({ queryKey: [root, 'disposals', facilityId], queryFn: () => service.listDisposals({ facilityId }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useDisposalsToValidate(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'disposals-to-validate', facilityId], queryFn: () => service.listDisposals({ facilityId, status: 'TO_VALIDATE' }), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useAssetDisposals(assetId: string) {
  return useQuery({ queryKey: [root, 'asset-disposals', assetId], queryFn: () => service.listAssetDisposals(assetId), refetchOnMount: 'always' })
}
export function useDisposalPreview(assetId: string, date: string) {
  return useQuery({ queryKey: [root, 'disposal-preview', assetId, date], queryFn: () => service.previewDisposal({ assetId, date }), enabled: date !== '' })
}
export function useSaleReceivable(facilityId: string) {
  return useQuery({ queryKey: [root, 'sale-receivable', facilityId], queryFn: () => service.getSaleReceivable(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useCancelledPurchases(facilityId: string) {
  return useQuery({ queryKey: [root, 'cancelled-purchases', facilityId], queryFn: () => service.listCancelledPurchases(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useInventories(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'inventories', facilityId], queryFn: () => service.listInventories(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useLastCounts(facilityId: string) {
  return useQuery({ queryKey: [root, 'last-counts', facilityId], queryFn: () => service.getLastCounts(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useInventory(id: string) {
  return useQuery({ queryKey: [root, 'inventory', id], queryFn: () => service.getInventory(id), refetchOnMount: 'always' })
}
export function usePeriodReport(facilityId: string, from: string, to: string) {
  return useQuery({ queryKey: [root, 'period-report', facilityId, from, to], queryFn: () => service.getPeriodReport({ facilityId, from, to }), enabled: facilityId !== '', refetchOnMount: 'always' })
}

/** Un comptage ne change que l'inventaire : pas besoin de relire tout le registre à chaque bien vu. */
export function useCountAssets() {
  const client = useQueryClient()
  return useMutation({ mutationFn: service.countAssets, onSettled: (_data, _error, input) => client.invalidateQueries({ queryKey: [root, 'inventory', input.inventoryId] }) })
}

/** Une fiche ou une décision change aussi ce que montre la comptabilité (amortissements à passer, contrôles du mois). */
function useAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => Promise.all([root, 'accounting'].map((key) => client.invalidateQueries({ queryKey: [key] }))) })
}

export const useIgnorePurchase = () => useAction(service.ignorePurchase)
export const useSaveCategory = () => useAction(service.saveCategory)
export const useRegisterAssets = () => useAction(service.registerAssets)
export const useUpdateAsset = () => useAction(service.updateAsset)
export const useDecideAssets = () => useAction(service.decideAssets)
export const useCancelAsset = () => useAction(service.cancelAsset)
export const useRequestInService = () => useAction(service.requestInService)
export const useRequestRevision = () => useAction(service.requestRevision)
export const useDecidePlan = () => useAction(service.decidePlan)
export const useDecideRequests = () => useAction(service.decideRequests)
export const useRequestAllInService = () => useAction(service.requestAllInService)
export const useRequestDisposal = () => useAction(service.requestDisposal)
export const useDecideDisposal = () => useAction(service.decideDisposal)
export const useMoveAssets = () => useAction(service.moveAssets)
export const useStartInventory = () => useAction(service.startInventory)
export const useAddExtra = () => useAction(service.addExtra)
export const useRemoveExtra = () => useAction(service.removeExtra)
export const useSubmitInventory = () => useAction(service.submitInventory)
export const useDecideInventory = () => useAction(service.decideInventory)
