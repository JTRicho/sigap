import type { DashboardChart as Chart } from '../types'
import { axisTop, CHARTS, formatNumber, formatValue, pointName, tickName, type ChartText } from './dashboardDisplay'

/** Couleurs des séries, dans un ordre fixe (contraste et daltonisme vérifiés, voir docs/design.md). */
const SERIES = ['bg-[#1f6fb8]', 'bg-[#d9731a]', 'bg-[#7a3fa0]']

const AXIS_NAMES = { day: 'Jour', week: 'Semaine', month: 'Mois', hour: 'Heure', name: '' }

const total = (values: number[]) => values.reduce((s, v) => s + v, 0)

/** « 25/12/2026 : 8 faits, 1 non faits » */
function describe(point: Chart['points'][number], text: ChartText): string {
  const values = point.values.map((v, i) => (text.series.length > 1 ? `${text.series[i]} : ${formatValue(v, text.unit)}` : formatValue(v, text.unit)))
  return `${pointName(point, text)} — ${values.join(', ')}`
}

function Columns({ chart, text }: { chart: Chart; text: ChartText }) {
  const top = axisTop(Math.max(...chart.points.map((p) => (text.grouped ? Math.max(...p.values) : total(p.values)))))
  // Une étiquette sur deux quand les colonnes sont serrées, sur cinq pour un mois ; toujours la dernière.
  const step = chart.points.length > 20 ? 5 : chart.points.length > 8 ? 2 : 1
  return (
    <div className="flex gap-2">
      <div aria-hidden="true" className="flex h-40 flex-col justify-between text-right text-xs leading-none text-slate-600 tabular-nums">
        {[top, top / 2, 0].map((v) => <span key={v}>{formatNumber(v)}</span>)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative h-40">
          <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
            {[0, 1, 2].map((i) => <span key={i} className="h-px bg-slate-200" />)}
          </div>
          <ul className="absolute inset-0 flex">
            {chart.points.map((p, index) => (
              <li key={String(p.label)} tabIndex={0} aria-label={describe(p, text)}
                className={`group relative flex h-full flex-1 gap-0.5 outline-none ${text.grouped ? 'items-end justify-center px-[10%]' : 'flex-col-reverse items-center'}`}>
                {p.values.map((v, i) => v > 0 && (
                  <span key={text.series[i]} style={{ height: `${(v / top) * 100}%` }}
                    className={`max-w-6 shrink ${SERIES[i]} ${text.grouped ? 'w-1/2' : 'w-3/5'} ${text.grouped || p.values.slice(i + 1).every((x) => x === 0) ? 'rounded-t-sm' : ''} group-hover:brightness-90 group-focus-visible:outline-2 group-focus-visible:outline-slate-900`} />
                ))}
                <span aria-hidden="true"
                  className={`pointer-events-none absolute top-0 z-10 hidden rounded-sm bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white group-hover:block group-focus-visible:block ${
                    index < 2 ? 'left-0' : index > chart.points.length - 3 ? 'right-0' : ''}`}>
                  {describe(p, text)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div aria-hidden="true" className="mt-1.5 flex text-xs text-slate-600">
          {chart.points.map((p, i) => (
            <span key={String(p.label)} className="flex w-0 flex-1 justify-center whitespace-nowrap">
              {(chart.points.length - 1 - i) % step === 0 && (
                // Très étroit : deux fois moins d'étiquettes.
                <span className={step > 1 && (chart.points.length - 1 - i) % (step * 2) !== 0 ? 'max-sm:hidden' : ''}>{tickName(p, text)}</span>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function Bars({ chart, text }: { chart: Chart; text: ChartText }) {
  const max = Math.max(...chart.points.map((p) => p.values[0]), 1)
  return (
    <ul className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2.5 text-sm sm:grid-cols-[minmax(0,auto)_minmax(4rem,1fr)_auto]">
      {chart.points.map((p) => (
        <li key={String(p.label)} className="col-span-full grid grid-cols-subgrid items-center">
          <span className="text-slate-700 max-sm:col-span-full">{pointName(p, text)}</span>
          <span aria-hidden="true" style={{ width: `${(p.values[0] / max) * 100}%` }} className={`h-4 rounded-r-sm ${SERIES[0]}`} />
          <span className="font-medium whitespace-nowrap text-slate-900 tabular-nums">{formatValue(p.values[0], text.unit)}</span>
        </li>
      ))}
    </ul>
  )
}

export function DashboardChart({ chart }: { chart: Chart }) {
  const text = CHARTS[chart.key]
  if (!text) return null
  const isEmpty = chart.points.every((p) => total(p.values) === 0)
  return (
    <section aria-labelledby="graphique" className="min-w-0 rounded-sm border border-slate-200 p-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 id="graphique" className="font-semibold text-slate-900">{text.title}</h3>
        {!isEmpty && text.series.length > 1 && (
          <ul className="ml-auto flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
            {text.series.map((s, i) => (
              <li key={s} className="flex items-center gap-1.5"><span aria-hidden="true" className={`size-2.5 rounded-[2px] ${SERIES[i]}`} />{s}</li>
            ))}
          </ul>
        )}
      </div>
      {isEmpty ? (
        <p className="py-10 text-center text-sm text-slate-600">{text.empty}</p>
      ) : (
        <>
          {text.form === 'columns' ? <Columns chart={chart} text={text} /> : <Bars chart={chart} text={text} />}
          {text.form === 'columns' && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-slate-700">Voir les nombres</summary>
              <table className="mt-2 w-full text-left">
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">{AXIS_NAMES[text.axis]}</th>
                    {text.series.map((s) => <th key={s} scope="col" className="py-1 pr-3 text-right font-medium">{s}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chart.points.map((p) => (
                    <tr key={String(p.label)}>
                      <th scope="row" className="py-1 pr-3 font-normal">{pointName(p, text)}</th>
                      {p.values.map((v, i) => <td key={text.series[i]} className="py-1 pr-3 text-right tabular-nums">{formatValue(v, text.unit)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}
    </section>
  )
}
