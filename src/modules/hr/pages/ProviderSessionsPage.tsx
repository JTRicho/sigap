import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { monthText } from '../components/payrollDisplay'
import { useProviderSessions } from '../hooks/useStaffPay'

/** Relevé des vacations d'un prestataire, à imprimer et à signer. */
export function ProviderSessionsPage() {
  const { employeeId = '', month = '' } = useParams()
  const { user } = useAuth()
  const query = useProviderSessions(employeeId, month)
  return (
    <ModulePage color="hr" icon="id-card" title="Relevé de vacations" actions={query.data ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to="/personnel/prestataires" className="text-sm font-medium text-(--mod) underline">Retour aux prestataires</Link>}>
      <Loaded query={query}>
        {(s) => (
          <article className="sigap-print mx-auto max-w-3xl space-y-4 text-sm text-slate-900">
            <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-800 pb-2">
              <div><p className="text-base font-semibold">{user?.facilityName}</p><h2 className="font-semibold">Relevé de vacations, {monthText(s.month)}</h2></div>
              <p className="text-xs text-slate-600">Édité le {formatDate(todayIso())}</p>
            </header>
            <p><strong>{s.name}</strong>, {s.position}, matricule {s.number}{s.tax_id && `, IFU ${s.tax_id}`}</p>
            <table aria-label="Vacations du mois" className="w-full text-left">
              <thead><tr className="border-b border-slate-300 text-slate-600"><th className="py-1.5 pr-3 font-medium">Jour</th><th className="py-1.5 pr-3 font-medium">Arrivée</th><th className="py-1.5 pr-3 font-medium">Départ</th><th className="py-1.5 text-right font-medium">Tarif</th></tr></thead>
              <tbody>{s.sessions.map((x) => <tr key={x.clocked_in_at} className="border-b border-slate-100"><td className="py-1 pr-3">{formatDate(x.day)}</td><td className="py-1 pr-3">{formatDayTime(x.clocked_in_at)}</td><td className="py-1 pr-3">{formatDayTime(x.clocked_out_at)}</td><td className="py-1 text-right whitespace-nowrap">{formatFcfa(x.rate)}</td></tr>)}</tbody>
              <tfoot><tr className="border-t border-slate-400 font-semibold"><td colSpan={3} className="py-1.5 pr-3">{s.sessions.length} vacation{s.sessions.length > 1 ? 's' : ''}</td><td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(s.sessions.reduce((sum, x) => sum + x.rate, 0))}</td></tr></tfoot>
            </table>
            <p className="text-xs text-slate-600">Ce relevé n’est pas une facture. Une venue compte quand l’arrivée et le départ sont pointés.</p>
            <div className="flex justify-between pt-6"><p>Le prestataire</p><p>Pour la clinique</p></div>
          </article>
        )}
      </Loaded>
    </ModulePage>
  )
}
