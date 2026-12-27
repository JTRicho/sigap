import { useInfiniteQuery } from '@tanstack/react-query'
import { JOURNAL_PAGE, listJournal } from '../services/journalService'
import type { JournalFilters } from '../types'

export function useJournal(filters: JournalFilters) {
  return useInfiniteQuery({
    queryKey: ['admin', 'journal', filters],
    queryFn: ({ pageParam }) => listJournal(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length < JOURNAL_PAGE ? undefined : last[last.length - 1].occurred_at),
    enabled: filters.facilityId !== '' && filters.from !== '' && filters.to !== '',
  })
}
