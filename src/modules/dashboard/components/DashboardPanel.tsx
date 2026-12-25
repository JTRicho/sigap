import { useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '@/core/ui/Icon'
import { useDashboard } from '../hooks/useDashboard'
import type { Dashboard, DashboardFigure, DashboardTask } from '../types'
import { DashboardChart } from './DashboardChart'
import { FIGURES, figureNote, formatNumber, formatValue, levelsText, shiftText, taskNote, TASKS } from './dashboardDisplay'

function TaskCard({ task }: { task: DashboardTask }) {
  const text = TASKS[task.key]
  if (!text) return null
  const note = taskNote(task)
  const levels = levelsText(task.levels)
  return (
    <li>
      <Link to={text.to(task.target)}
        className={`flex h-full flex-col rounded-sm border border-l-4 p-3 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800 ${
          note ? 'border-red-200 border-l-red-700' : task.value > 0 ? 'border-slate-200 border-l-(--mod)' : 'border-slate-200 border-l-slate-300'}`}>
        <span className={`text-2xl leading-none font-semibold ${task.value > 0 ? 'text-slate-900' : 'text-slate-500'}`}>{formatNumber(task.value)}</span>
        <span className="mt-1.5 text-sm leading-snug text-slate-700">{text.label}</span>
        {note && (
          <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-800"><Icon name="alert" className="size-3.5 shrink-0" />{note}</span>
        )}
        {levels && <span className="mt-1 text-xs text-slate-600">{levels}</span>}
      </Link>
    </li>
  )
}

function FigureTile({ figure }: { figure: DashboardFigure }) {
  const text = FIGURES[figure.key]
  if (!text) return null
  const note = figureNote(figure)
  return (
    <div className="flex flex-col rounded-sm border border-slate-200 p-3 last:odd:col-span-2">
      <dt className="text-sm leading-snug text-slate-600">{text.label}</dt>
      <dd className={`mt-1 ${figure.value === null ? 'text-sm text-slate-600' : 'text-2xl leading-tight font-semibold text-slate-900'}`}>
        {figure.value === null ? (text.empty ?? 'Aucun cas') : text.unit === 'fcfa' ? (
          <span className="whitespace-nowrap">{formatNumber(Math.round(figure.value))} <span className="text-sm font-medium">FCFA</span></span>
        ) : formatValue(figure.value, text.unit)}
      </dd>
      {note && <dd className="mt-0.5 text-xs text-slate-600">{note}</dd>}
    </div>
  )
}

function OwnLine({ own, at }: { own: NonNullable<Dashboard['own']>; at: string }) {
  if (!own.shift && own.leave_days === null) return null
  return (
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
      {own.shift && <span><Link to="/personnel/planning" className="underline">{Date.parse(own.shift.starts_at) <= Date.parse(at) ? 'Mon service' : 'Mon prochain service'}</Link> : {shiftText(own.shift)}</span>}
      {own.leave_days !== null && (
        <span><Link to="/personnel/conges" className="underline">Congés restants</Link> : {formatNumber(own.leave_days)} jour{own.leave_days >= 2 ? 's' : ''}</span>
      )}
    </p>
  )
}

/** Indicateurs du profil de la personne connectée. Rien ne s'affiche si son profil n'en a pas encore. */
export function DashboardPanel({ facilityId }: { facilityId: string }) {
  const [role, setRole] = useState<string | null>(null)
  const { data, isPending, isError, error, isPlaceholderData, refetch } = useDashboard(facilityId, role)

  if (!facilityId) return null
  if (isPending) return <p className="mt-4 text-slate-600">Chargement des indicateurs…</p>
  if (!data) {
    return (
      <p role="alert" className="mt-4 text-sm text-red-800">
        {error?.message} <button type="button" onClick={() => void refetch()} className="underline">Réessayer</button>
      </p>
    )
  }
  return (
    <div className="mt-2 space-y-5">
      {data.own && <OwnLine own={data.own} at={data.computed_at} />}
      {/* Une panne de réseau garde les derniers chiffres, en le disant. */}
      {isError && <p role="alert" className="text-sm text-red-800">Ces chiffres ne sont plus à jour : {error.message}</p>}
      {data.roles.length > 1 && (
        <div role="group" aria-label="Mes profils" className="flex flex-wrap gap-2">
          {data.roles.map((r) => {
            const active = r.code === (role ?? data.role)
            return (
              <button key={r.code} type="button" aria-pressed={active} onClick={() => setRole(r.code)}
                className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${active ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {r.name}
              </button>
            )
          })}
        </div>
      )}
      {data.role && (
        <div aria-busy={isPlaceholderData} className={`space-y-5 ${isPlaceholderData ? 'opacity-60' : ''}`}>
          {data.tasks.length > 0 && (
            <section aria-labelledby="a-faire">
              <h3 id="a-faire" className="mb-2 font-semibold text-(--mod)">À faire maintenant</h3>
              <ul className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">
                {data.tasks.map((t) => <TaskCard key={t.key} task={t} />)}
              </ul>
            </section>
          )}
          <section aria-labelledby="chiffres">
            <h3 id="chiffres" className="mb-2 font-semibold text-(--mod)">Chiffres clés</h3>
            <div className="grid gap-3 lg:grid-cols-[2fr_3fr]">
              <dl className="grid auto-rows-fr grid-cols-2 gap-3">
                {data.figures.map((f) => <FigureTile key={f.key} figure={f} />)}
              </dl>
              {data.chart && <DashboardChart chart={data.chart} />}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
