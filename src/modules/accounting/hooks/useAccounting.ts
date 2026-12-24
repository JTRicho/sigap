import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/accountingService'
import type { EntryView } from '../types'

const root = 'accounting'

export function useSettings() {
  return useQuery({ queryKey: [root, 'settings'], queryFn: service.getSettings })
}
export function usePeriods() {
  return useQuery({ queryKey: [root, 'periods'], queryFn: service.listPeriods })
}
export function useAccounts() {
  return useQuery({ queryKey: [root, 'accounts'], queryFn: service.listAccounts })
}
export function useJournals() {
  return useQuery({ queryKey: [root, 'journals'], queryFn: service.listJournals })
}
export function useUsages() {
  return useQuery({ queryKey: [root, 'usages'], queryFn: service.listUsages })
}
export function useThirdParties(enabled: boolean) {
  return useQuery({ queryKey: [root, 'third-parties'], queryFn: service.listThirdParties, enabled })
}
export function usePartySearch(type: string, search: string, enabled: boolean) {
  return useQuery({ queryKey: [root, 'party-search', type, search], queryFn: () => service.searchParties(type, search), enabled, placeholderData: keepPreviousData })
}
export function useToPost(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'to-post', facilityId], queryFn: () => service.listToPost(facilityId), enabled: enabled && facilityId !== '' })
}
export function useHasAutomaticEntries() {
  return useQuery({ queryKey: [root, 'has-automatic'], queryFn: service.hasAutomaticEntries })
}
export function useStartFixed() {
  return useQuery({ queryKey: [root, 'start-fixed'], queryFn: service.isStartFixed })
}
export function useOpeningDocuments(facilityId: string) {
  return useQuery({ queryKey: [root, 'opening-documents', facilityId], queryFn: () => service.listOpeningDocuments(facilityId), enabled: facilityId !== '' })
}
export function useEntries(input: { view: EntryView; journalId: string; periodId: string; search: string }) {
  return useQuery({ queryKey: [root, 'entries', input], queryFn: () => service.listEntries(input) })
}
export function useCountToValidate() {
  return useQuery({ queryKey: [root, 'count-to-validate'], queryFn: service.countToValidate })
}
export function useEntry(id: string) {
  return useQuery({ queryKey: [root, 'entry', id], queryFn: () => service.getEntry(id), enabled: id !== '' })
}
export function useTemplates() {
  return useQuery({ queryKey: [root, 'templates'], queryFn: service.listTemplates })
}
export function usePeriodChecks(periodId: string) {
  return useQuery({ queryKey: [root, 'period-checks', periodId], queryFn: () => service.checkPeriod(periodId), refetchOnMount: 'always' })
}
export function useBalance(input: { from: string; to: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'balance', input], queryFn: () => service.getBalance(input), enabled })
}
export function useLedger(input: { accountId: string; from: string; to: string; partyId: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'ledger', input], queryFn: () => service.getLedger(input), enabled })
}
export function usePartyBalances(input: { type: string; date: string }) {
  return useQuery({ queryKey: [root, 'party-balances', input], queryFn: () => service.getPartyBalances(input), enabled: input.date !== '' })
}
export function useBalanceSheet(date: string) {
  return useQuery({ queryKey: [root, 'balance-sheet', date], queryFn: () => service.getBalanceSheet(date), enabled: date !== '' })
}
export function useIncomeStatement(input: { from: string; to: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'income-statement', input], queryFn: () => service.getIncomeStatement(input), enabled })
}
export function useAging(input: { type: string; date: string }) {
  return useQuery({ queryKey: [root, 'aging', input], queryFn: () => service.getAging(input), enabled: input.date !== '' })
}
export function useJournalLines(input: { from: string; to: string; journalId: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'journal-lines', input], queryFn: () => service.getJournalLines(input), enabled })
}
export function useJournalTotals(input: { from: string; to: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'journal-totals', input], queryFn: () => service.getJournalTotals(input), enabled })
}
export function useYears() {
  return useQuery({ queryKey: [root, 'years'], queryFn: service.listYears })
}
export function useReopenings() {
  return useQuery({ queryKey: [root, 'reopenings'], queryFn: service.listReopenings })
}
export function useYearChecks(yearId: string) {
  return useQuery({ queryKey: [root, 'year-checks', yearId], queryFn: () => service.checkYear(yearId), refetchOnMount: 'always' })
}

/** Toute action comptable peut changer les listes, les soldes (aussi ceux de la trésorerie), les achats à inscrire au registre et les contrôles : on relit tout. */
function useAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => Promise.all([root, 'treasury', 'assets'].map((key) => client.invalidateQueries({ queryKey: [key] }))) })
}

export const useStartAccounting = () => useAction(service.startAccounting)
export const useOpenFiscalYear = () => useAction<void, void>(service.openFiscalYear)
export const useClosePeriod = () => useAction(service.closePeriod)
export const useReopenPeriod = () => useAction(service.reopenPeriod)
export const useLockQuarter = () => useAction(service.lockQuarter)
export const useCloseYear = () => useAction(service.closeYear)
export const useSetTaxRegime = () => useAction(service.setTaxRegime)
export const useSetEntryRules = () => useAction(service.setEntryRules)
export const useSaveAccount = () => useAction(service.saveAccount)
export const useSetUsage = () => useAction(service.setUsage)
export const useSaveThirdParty = () => useAction(service.saveThirdParty)
export const usePostPending = () => useAction(service.postPending)
export const usePostSupplierInvoice = () => useAction(service.postSupplierInvoice)
export const useDecideShortage = () => useAction(service.decideShortage)
export const useSettleOpening = () => useAction(service.settleOpening)
export const useUnsettleOpening = () => useAction(service.unsettleOpening)
export const useRecordEntry = () => useAction(service.recordEntry)
export const useDecideEntry = () => useAction(service.decideEntry)
export const useCancelEntry = () => useAction(service.cancelEntry)
export const useReverseEntry = () => useAction(service.reverseEntry)
export const useSaveTemplate = () => useAction(service.saveTemplate)
