import { useState, type CSSProperties, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { formatDayTime } from '@/core/format/dates'
import { moduleColorVar, type ModuleColor } from '@/core/navigation/modules'
import { Icon, type IconName } from '@/core/ui/Icon'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'

export interface ExamRow {
  id: string
  order_number: string
  priority: string
  requested_at: string
  patient: { id: string; last_name: string; first_name: string; patient_number: string } | null
}

type Results<R> = UseQueryResult<{ rows: R[]; truncated: boolean }>

interface ListProps<R extends ExamRow> {
  query: Results<R>
  empty: string
  /** Au-delà de la limite de lecture. */
  more: string
  openId: string | null
  onOpen: (id: string | null) => void
  alarming: (row: R) => boolean
  summary: (row: R) => ReactNode
  detail: (orderId: string) => ReactNode
}

function Rows<R extends ExamRow>({ query, empty, more, openId, onOpen, alarming, summary, detail }: ListProps<R>) {
  if (query.isPending) return <p className="text-sm text-slate-600">Chargement…</p>
  if (!query.data) return <p role="alert" className="text-sm text-red-800">{query.error?.message}</p>
  const { rows, truncated } = query.data
  return (
    <>
      {query.isError && <p role="alert" className="text-sm text-red-800">Liste non actualisée : {query.error.message}</p>}
      {rows.length === 0 ? <p className="text-sm text-slate-700">{empty}</p> : (
        <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
          {rows.map((r) => {
            const open = r.id === openId
            return (
              <li key={r.id} className={alarming(r) ? 'bg-red-50' : ''}>
                <button type="button" aria-expanded={open} onClick={() => onOpen(open ? null : r.id)}
                  className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-[color-mix(in_oklab,var(--mod)_6%,white)] focus-visible:outline-2 focus-visible:outline-(--mod)">
                  <span aria-hidden="true" className="mt-0.5 w-3 shrink-0 text-(--mod)">{open ? '▾' : '▸'}</span>
                  <span className="w-52 shrink-0">
                    <span className="block font-semibold">{r.patient ? `${r.patient.last_name} ${r.patient.first_name}` : 'Patient illisible'}</span>
                    <span className="block text-xs text-slate-600">{r.patient?.patient_number}</span>
                  </span>
                  <span className="min-w-0 flex-1">{summary(r)}</span>
                  <span className="shrink-0 text-right text-xs text-slate-600"><PriorityBadge priority={r.priority as 'ROUTINE' | 'URGENT'} /> demandé le {formatDayTime(r.requested_at)}</span>
                </button>
                {open && <div className="border-t border-slate-200 bg-white px-4 py-3">{detail(r.id)}</div>}
              </li>
            )
          })}
        </ul>
      )}
      {truncated && <p className="text-sm font-semibold text-amber-900">{more}</p>}
    </>
  )
}

interface SectionProps<R extends ExamRow> extends Omit<ListProps<R>, 'query' | 'empty' | 'more' | 'openId' | 'onOpen'> {
  id: string
  title: string
  color: ModuleColor
  icon: IconName
  toRead: Results<R>
  seen: Results<R>
  showSeen: boolean
  onShowSeen: (show: boolean) => void
}

/** Une partie de l'écran : ce qui reste à lire, puis, à la demande, ce qui a déjà été lu. */
export function ExamSection<R extends ExamRow>({ id, title, color, icon, toRead, seen, showSeen, onShowSeen, ...list }: SectionProps<R>) {
  const [openId, setOpenId] = useState<string | null>(null)
  // Une demande marquée « vue » quitte la première liste : elle reste ouverte tant qu'on ne la referme pas.
  const shared = { ...list, openId, onOpen: setOpenId }
  const count = toRead.data?.rows.length ?? 0
  const left = openId !== null && toRead.data !== undefined && !toRead.data.rows.some((r) => r.id === openId) && !(showSeen && seen.data?.rows.some((r) => r.id === openId))
  return (
    <section aria-labelledby={id} style={{ '--mod': moduleColorVar(color) } as CSSProperties} className="space-y-2">
      <h2 id={id} className="flex items-center gap-2 text-lg font-semibold text-(--mod)">
        <Icon name={icon} className="size-5" />{title}
        {count > 0 && <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{count} à lire</span>}
      </h2>
      <Rows {...shared} query={toRead} empty="Rien à lire pour l’instant." more="Seules les 200 plus récentes sont affichées : marquez comme vus les résultats lus pour voir les autres." />
      {left && openId && <div className="rounded-sm border border-slate-200 px-4 py-3">{list.detail(openId)}<button type="button" className="mt-2 text-sm text-(--mod) underline" onClick={() => setOpenId(null)}>Refermer</button></div>}
      <button type="button" aria-expanded={showSeen} onClick={() => onShowSeen(!showSeen)} className="text-sm text-(--mod) underline">
        {showSeen ? 'Masquer les résultats déjà lus' : 'Voir les résultats déjà lus'}
      </button>
      {showSeen && <Rows {...shared} query={seen} empty="Aucun résultat déjà lu." more="Seuls les 50 derniers lus sont affichés. Les autres sont dans le dossier de chaque patient." />}
    </section>
  )
}
