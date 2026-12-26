import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Icon } from '@/core/ui/Icon'
import { useDashboard } from '../hooks/useDashboard'
import type { Dashboard, DashboardFigure, DashboardTask } from '../types'
import { DashboardChart } from './DashboardChart'
import { clock, FIGURES, figureNote, formatNumber, formatValue, levelsText, shiftText, splitText, taskNote, TASKS } from './dashboardDisplay'

function TaskCard({ task }: { task: DashboardTask }) {
  const text = TASKS[task.key]
  if (!text) return null
  const note = taskNote(task)
  const detail = task.closed && task.value > 0 ? 'Ouvrez votre caisse pour les voir' : levelsText(task.levels) || splitText(task)
  const look = `flex h-full flex-col rounded-sm border border-l-4 p-3 ${
    note ? 'border-red-200 border-l-red-700' : task.value > 0 ? 'border-slate-200 border-l-(--mod)' : 'border-slate-200 border-l-slate-300'}`
  const content = (
    <>
      <span className={`text-2xl leading-none font-semibold ${task.value > 0 ? 'text-slate-900' : 'text-slate-500'}`}>{formatNumber(task.value)}</span>
      <span className="mt-1.5 text-sm leading-snug text-slate-700">{task.value === 1 ? text.one : text.label}</span>
      {note && (
        <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-800"><Icon name="alert" className="size-3.5 shrink-0" />{note}</span>
      )}
      {detail && <span className="mt-1 text-xs text-slate-600">{detail}</span>}
    </>
  )
  return (
    <li>
      {text.to
        ? <Link to={text.to(task.target)} className={`${look} transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800`}>{content}</Link>
        : <div className={look}>{content}</div>}
    </li>
  )
}

function FigureTile({ figure }: { figure: DashboardFigure }) {
  const text = FIGURES[figure.key]
  if (!text) return null
  const note = figureNote(figure)
  return (
    <div className="flex flex-col rounded-sm border border-slate-200 p-3 min-[30rem]:last:odd:col-span-2">
      <dt className="text-sm leading-snug text-slate-600">{text.label}</dt>
      <dd className={`mt-1 ${figure.value === null ? 'text-sm text-slate-600' : 'text-2xl leading-tight font-semibold text-slate-900'}`}>
        {figure.value === null ? (text.empty ?? 'Aucun cas') : text.unit === 'fcfa' ? (
          <span className="text-xl"><span className="whitespace-nowrap">{formatNumber(Math.round(figure.value))}</span> <span className="text-sm font-medium">FCFA</span></span>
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

/**
 * Indicateurs du profil de la personne connectée. Rien ne s'affiche si son profil n'en a pas encore.
 * `afterTasks` : bloc placé juste sous « À faire maintenant », montré même si les indicateurs manquent.
 */
export function DashboardPanel({ facilityId, afterTasks }: { facilityId: string; afterTasks?: ReactNode }) {
  // La liste des profils est gardée avec le choix : si celui choisi tombe en panne, on peut revenir à l'autre.
  const [choice, setChoice] = useState<{ role: string; roles: Dashboard['roles'] } | null>(null)
  const { data, isPending, isError, error, isPlaceholderData, refetch } = useDashboard(facilityId, choice?.role ?? null)

  if (!facilityId) return null
  if (isPending) return <div className="mt-4 space-y-5"><p className="text-slate-600">Chargement des indicateurs…</p>{afterTasks}</div>
  const roles = data?.roles ?? choice?.roles ?? []
  const tabs = roles.length > 1 && (
    <div role="group" aria-label="Mes profils" className="flex flex-wrap gap-2">
      {roles.map((r) => {
        const active = r.code === (choice?.role ?? data?.role)
        return (
          <button key={r.code} type="button" aria-pressed={active} onClick={() => setChoice({ role: r.code, roles })}
            className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${active ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
            {r.name}
          </button>
        )
      })}
    </div>
  )
  if (!data) {
    return (
      <div className="mt-4 space-y-4">
        {tabs}
        <p role="alert" className="text-sm text-red-800">
          {error?.message} <button type="button" onClick={() => void refetch()} className="underline">Réessayer</button>
        </p>
        {afterTasks}
      </div>
    )
  }
  return (
    <div className="mt-2 space-y-5">
      {data.own && <OwnLine own={data.own} at={data.computed_at} />}
      {/* Une panne de réseau garde les derniers chiffres, en le disant. */}
      {isError && <p role="alert" className="text-sm text-red-800">Chiffres de {clock(data.computed_at)}, pas à jour : {error.message}</p>}
      {tabs}
      {data.role && (
        <div aria-busy={isPlaceholderData} className={`space-y-5 ${isPlaceholderData ? 'opacity-60' : ''}`}>
          {data.tasks.length > 0 && (
            <section aria-labelledby="a-faire">
              <h3 id="a-faire" className="mb-2 font-semibold text-(--mod)">À faire maintenant</h3>
              <ul className={`grid grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] gap-3 ${data.tasks.length === 6 ? 'xl:grid-cols-6' : ''}`}>
                {data.tasks.map((t) => <TaskCard key={t.key} task={t} />)}
              </ul>
            </section>
          )}
          {afterTasks}
          <section aria-labelledby="chiffres">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
              <h3 id="chiffres" className="font-semibold text-(--mod)">Chiffres clés</h3>
              {!isError && <p className="text-xs text-slate-600">À jour à {clock(data.computed_at)}</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <dl className="grid auto-rows-fr grid-cols-1 gap-3 min-[30rem]:grid-cols-2">
                {data.figures.map((f) => <FigureTile key={f.key} figure={f} />)}
              </dl>
              {data.chart && <DashboardChart chart={data.chart} />}
            </div>
          </section>
        </div>
      )}
      {!data.role && afterTasks}
    </div>
  )
}
