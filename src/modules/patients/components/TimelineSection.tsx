import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { eventKey, useTimelinePages } from '../hooks/useTimeline'
import type { TimelineEvent } from '../timelineTypes'
import { TIMELINE_GROUPS, byDay, describeEvent, missingGroups } from './timelineDisplay'

const PAGE = 100

function EventLine({ event, here }: { event: TimelineEvent; here: string }) {
  const text = describeEvent(event, here)
  return (
    <li className="relative pl-5">
      <span aria-hidden="true" className={`absolute top-1.5 -left-[5px] size-2.5 rounded-full ${text.alert ? 'bg-red-700' : 'bg-(--mod)'}`} />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-xs text-slate-600">{formatFullDayTime(event.occurred_at).slice(-5)}</span>
        {text.to
          ? <Link to={text.to} className="font-semibold text-(--mod) underline">{text.title}</Link>
          : <span className="font-semibold text-slate-900">{text.title}</span>}
        {text.badge && <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{text.badge}</span>}
        <span className="text-xs text-slate-600">{[event.ref_number, event.author_name].filter(Boolean).join(' · ')}</span>
      </div>
      {text.alert && <p className="font-semibold whitespace-pre-line text-red-800">{text.alert}</p>}
      {text.lines.map((line, i) => <p key={i} className="whitespace-pre-line text-slate-800">{line}</p>)}
    </li>
  )
}

/** Chronologie : tous les événements médicaux du patient, du plus récent au plus ancien. */
export function TimelineSection({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const location = useLocation()
  const here = `${location.pathname}${location.search}`
  const [groupKey, setGroupKey] = useState<string | null>(null)
  const readable = TIMELINE_GROUPS.filter((g) => g.anyOf.some((code) => user?.permissions.includes(code)))
  const hidden = missingGroups((code) => user?.permissions.includes(code) ?? false)
  const group = readable.find((g) => g.key === groupKey) ?? null
  const { data: events, isPending, isError, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useTimelinePages(patientId, group?.kinds ?? null, PAGE)

  return (
    <section aria-labelledby="timeline-title" className="space-y-4">
      <h3 id="timeline-title" className="text-base font-semibold text-slate-800">Chronologie médicale</h3>
      <div role="group" aria-label="Montrer seulement" className="flex flex-wrap gap-1.5">
        {[{ key: null, label: 'Tout' }, ...readable].map((g) => (
          <button key={g.key ?? 'tout'} type="button" aria-pressed={g.key === (group?.key ?? null)} onClick={() => setGroupKey(g.key)}
            className={`min-h-8 rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-(--mod) ${
              g.key === (group?.key ?? null) ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
            {g.label}
          </button>
        ))}
      </div>
      {hidden.length > 0 && (
        <p className="text-xs text-slate-600">Votre profil ne permet pas de lire ici : {hidden.map((label) => label.toLowerCase()).join(', ')}.</p>
      )}
      {isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : isError && !events ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : events.length === 0 ? (
        <p className="text-sm text-slate-600">{group ? `Rien dans « ${group.label} ».` : 'Aucun événement médical enregistré.'}</p>
      ) : (
        <div className="space-y-4 text-sm">
          {byDay(events).map((d) => (
            <div key={d.day}>
              <h4 className="mb-2 font-semibold text-slate-700">{d.day}</h4>
              <ol className="ml-1.5 space-y-3 border-l-2 border-slate-200">
                {d.events.map((e) => <EventLine key={eventKey(e)} event={e} here={here} />)}
              </ol>
            </div>
          ))}
          {isError && <p role="alert" className="text-red-800">{error.message}</p>}
          {hasNextPage && (
            <Button variant="outline" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
              {isFetchingNextPage ? 'Chargement…' : 'Voir plus ancien'}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
