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

/** Un séjour a une ligne de soins par jour : la date fait partie de l'identité d'un événement. */
export const eventKey = (e: TimelineEvent) => `${e.kind}-${e.ref_id}-${e.occurred_at}-${e.author_name ?? ''}`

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
