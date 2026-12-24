import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { monthLabel } from '@/modules/accounting/components/accountingDisplay'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { useSchedule } from '../hooks/useAssets'
import type { Asset, ScheduleRow } from '../types'

/** Mois d'une année, dans les mêmes colonnes que les années. */
function Months({ asset: { id, status }, year, booked }: { asset: Asset; year: number; booked: number }) {
  const months = useSchedule(id, year)
  if (!months.data) return <tr><td colSpan={6} className="bg-slate-50 px-4 py-2"><Loaded query={months}>{() => null}</Loaded></td></tr>
  return months.data.map((m) => (
    <tr key={m.start_date} className="border-b border-slate-100 bg-slate-50 text-slate-700">
      <td className="py-1 pr-3 pl-4">{monthLabel(m.start_date)}</td>
      <td className="py-1 pr-3 text-right">{formatNumber(m.opening_net)}</td>
      <td className="py-1 pr-3 text-right">{formatNumber(m.depreciation)}</td>
      <td className="py-1 pr-3 text-right">{formatNumber(m.accumulated)}</td>
      <td className="py-1 pr-3 text-right">{formatNumber(m.closing_net)}</td>
      <td className="py-1 text-right">{m.booked !== 0 ? formatNumber(m.booked) : m.depreciation === 0 || status === 'CANCELLED' ? '' : m.end_date < todayIso() && m.accumulated <= booked ? 'rattrapé ensuite' : 'à venir'}</td>
    </tr>
  ))
}

function Years({ asset: a, booked, rows }: { asset: Asset; booked: number; rows: ScheduleRow[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="max-w-4xl space-y-2">
      {(a.status === 'TO_VALIDATE' || a.status === 'REFUSED') && <p className="text-sm text-slate-700">Tableau prévu : il commencera à s’appliquer une fois la fiche validée.</p>}
      {a.opening_accumulated > 0 && <p className="text-sm">Déjà amorti au {formatDate(a.opening_date)}, avant le calcul de SIGAP : {formatNumber(a.opening_accumulated)} FCFA.</p>}
      <table aria-label="Tableau d’amortissement" className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-600">
            <th className="py-1.5 pr-3 font-medium">Année</th>
            <th className="w-32 py-1.5 pr-3 text-right font-medium">Valeur au début</th>
            <th className="w-32 py-1.5 pr-3 text-right font-medium">Amortissement</th>
            <th className="w-32 py-1.5 pr-3 text-right font-medium">Cumul</th>
            <th className="w-32 py-1.5 pr-3 text-right font-medium">Valeur à la fin</th>
            <th className="w-40 py-1.5 text-right font-medium">Déjà comptabilisé</th>
          </tr>
        </thead>
        {rows.map((r) => {
          const year = Number(r.start_date.slice(0, 4))
          return (
            <tbody key={r.start_date}>
              <tr className="border-b border-slate-100">
                <td className="py-1 pr-3"><button type="button" aria-expanded={open === year} title="Voir les mois" className="text-(--mod) underline" onClick={() => setOpen(open === year ? null : year)}>{year}</button></td>
                <td className="py-1 pr-3 text-right">{formatNumber(r.opening_net)}</td>
                <td className="py-1 pr-3 text-right font-medium">{formatNumber(r.depreciation)}</td>
                <td className="py-1 pr-3 text-right">{formatNumber(r.accumulated)}</td>
                <td className="py-1 pr-3 text-right">{formatNumber(r.closing_net)}</td>
                <td className="py-1 text-right">{r.booked === 0 ? '' : formatNumber(r.booked)}</td>
              </tr>
              {open === year && <Months asset={a} year={year} booked={booked} />}
            </tbody>
          )
        })}
      </table>
      {(a.status === 'ACTIVE' || a.status === 'DISPOSED') && <p className="text-xs text-slate-600">L’amortissement d’un mois clôturé avant la validation de la fiche s’ajoute au premier mois encore ouvert.</p>}
      <Button variant="outline" onClick={() => saveCsv(`amortissement-${a.asset_number}`, [
        ['Année', (r) => r.start_date.slice(0, 4)], ['Valeur au début', (r) => r.opening_net], ['Amortissement', (r) => r.depreciation], ['Cumul', (r) => r.accumulated],
        ['Valeur à la fin', (r) => r.closing_net], ['Déjà comptabilisé', (r) => r.booked],
      ], rows)}>Télécharger pour Excel (CSV)</Button>
    </div>
  )
}

/**
 * Tableau d'amortissement : par année, et par mois en ouvrant une année.
 * `booked` : cumul déjà passé. Un mois clôturé sans dotation, mais couvert par ce cumul, a été rattrapé plus tard.
 */
export function Schedule({ asset, booked }: { asset: Asset; booked: number }) {
  const rows = useSchedule(asset.id)
  if (asset.method === 'NONE') return <p className="text-sm">Ce bien ne s’amortit pas : il garde sa valeur d’achat.</p>
  if (asset.in_service_date === null) return <p className="text-sm">Ce bien n’est pas encore en service : son amortissement commencera ce jour-là.</p>
  return <Loaded query={rows}>{(data) => data.length === 0 ? <p className="text-sm">Aucun amortissement pour cette fiche.</p> : <Years asset={asset} booked={booked} rows={data} />}</Loaded>
}
