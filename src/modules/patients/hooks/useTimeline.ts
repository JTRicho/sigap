import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import * as service from '../services/timelineService'
import type { TimelineEvent, TimelineKind } from '../timelineTypes'

export function useTimeline(patientId: string, kinds: TimelineKind[] | null, limit: number, enabled = true) {
  return useQuery({
    queryKey: ['patients', 'timeline', patientId, kinds, limit],
    queryFn: () => service.getTimeline(patientId, kinds, limit),
    enabled,
  })
}

/** `ref_id` est le document à ouvrir, pas l'événement : deux notes de la même minute ne diffèrent que par leur texte. */
export const eventKey = (e: TimelineEvent) => JSON.stringify([e.kind, e.ref_id, e.occurred_at, e.author_name, e.details])

/** Chronologie par pages, en remontant le temps ; chaque page repart de la dernière heure lue. */
export function useTimelinePages(patientId: string, kinds: TimelineKind[] | null, size: number) {
  return useInfiniteQuery({
    queryKey: ['patients', 'timeline', patientId, kinds, 'pages', size],
    queryFn: ({ pageParam }) => service.getTimeline(patientId, kinds, size, pageParam),
    initialPageParam: undefined as string | undefined,
    // Une page pleine dont toutes les lignes ont la même heure n'avancerait plus : on s'arrête.
    getNextPageParam: (last, _pages, before) => (last.length < size || last.at(-1)?.occurred_at === before ? undefined : last.at(-1)?.occurred_at),
    // L'heure de la borne est comprise : on ne garde qu'une fois un événement déjà lu.
    select: (data) => [...new Map(data.pages.flat().map((e) => [eventKey(e), e])).values()],
  })
}
