import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { PharmacyNav } from '../components/PharmacyNav'
import { formatMoney } from '../components/pharmacyDisplay'
import { PeriodPicker } from '../components/reportParts'
import { periodFromParams } from '../components/reportUtils'
import { useReport } from '../hooks/usePharmacy'
import { getDashboard } from '../services/pharmacyService'
import type { DashboardServiceIssue } from '../types'

function Tile({ label, value, hint, alert = false, to }: { label: string; value: ReactNode; hint?: string; alert?: boolean; to?: string }) {
  const body = (
    <>
      <div className="text-xs text-slate-600">{label}</div>
      <div className={`text-xl font-semibold ${alert ? 'text-red-800' : 'text-slate-900'}`}>{value}</div>
      {hint && <div className="text-xs text-slate-600">{hint}</div>}
    </>
  )
  const cls = `block rounded-sm border p-3 ${alert ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`
  return to ? <Link to={to} className={`${cls} hover:border-(--mod)`}>{body}</Link> : <div className={cls}>{body}</div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="font-semibold text-(--mod)">{title}</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  )
}

/** Tableau de bord de la pharmacie : la situation d'aujourd'hui, et l'activité d'une période. */
export function PharmacyDashboardPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [params, setParams] = useSearchParams()
  // Période dans l'adresse : les liens vers les états la gardent.
  const period = periodFromParams(params)
  const setPeriod = (p: { from: string; to: string }) => setParams({ du: p.from, au: p.to }, { replace: true })
  const span = `du=${period.from}&au=${period.to}`
  // Un lien seulement vers une page que la personne peut ouvrir.
  const canView = useCan('pharmacy.view')
  const canRequest = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const canInventory = useCan('pharmacy.inventory')
  const canApproveInventory = useCan('pharmacy.inventory_approve')
  const stockLink = canView ? '/pharmacie' : undefined
  const requestsLink = canView || canRequest || canDispense ? '/pharmacie/demandes' : undefined
  const inventoriesLink = canView && (canInventory || canApproveInventory) ? '/pharmacie/inventaires' : undefined
  const dash = useReport('dashboard', [facilityId, period.from, period.to], () => getDashboard(facilityId, period), facilityId !== '')
  const d = dash.data
  const services = (d?.service_issues ?? []) as unknown as DashboardServiceIssue[]
  const maxValue = Math.max(1, ...services.map((s) => s.value))

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : tableau de bord">
      <PharmacyNav />
      {dash.isPending ? <p className="text-slate-600">Chargement…</p> : dash.isError ? <p role="alert" className="text-red-800">{dash.error.message}</p> : !d ? null : (
        <div aria-busy={dash.isPlaceholderData} className="space-y-5">
          {dash.isPlaceholderData && <p role="status" className="text-sm text-slate-700">Mise à jour…</p>}
          <Section title="Aujourd’hui : le stock">
            <Tile label="Valeur du stock utilisable" value={formatMoney(d.stock_value)} hint="au coût d’achat, hors lots périmés ou bloqués" to={stockLink} />
            <Tile label="Produits en rupture" value={d.out_of_stock_count} hint={`sur ${d.active_product_count} produits actifs`} alert={d.out_of_stock_count > 0} to={stockLink} />
            <Tile label="Sous le stock minimum" value={d.below_minimum_count} alert={d.below_minimum_count > 0} to={stockLink} />
            <Tile label="Lots sans coût d’achat" value={d.uncosted_batch_count} hint="comptés pour 0 dans les valeurs" alert={d.uncosted_batch_count > 0} />
          </Section>
          <Section title="Aujourd’hui : les lots à surveiller">
            <Tile label="Lots qui périment bientôt" value={d.expiring_batch_count} alert={d.expiring_batch_count > 0} to="/pharmacie/etats?etat=lots&lots=EXPIRING" />
            <Tile label="Lots périmés encore en stock" value={d.expired_batch_count} hint={formatMoney(d.expired_value)} alert={d.expired_batch_count > 0} to="/pharmacie/etats?etat=lots&lots=EXPIRED" />
            <Tile label="Lots bloqués (quarantaine, rappel…)" value={d.blocked_batch_count} hint={formatMoney(d.blocked_value)} alert={d.blocked_batch_count > 0} to="/pharmacie/etats?etat=lots&lots=BLOCKED" />
            <Tile label="Inventaire en cours" value={d.open_inventory_count > 0 ? 'Oui' : 'Non'} to={inventoriesLink} />
          </Section>
          <Section title="Aujourd’hui : les demandes des services">
            <Tile label="Demandes à examiner" value={d.submitted_request_count} to={requestsLink} />
            <Tile label="Demandes à remettre" value={d.to_serve_request_count} to={requestsLink} />
          </Section>

          <div className={`space-y-3 border-t border-slate-200 pt-4 ${dash.isPlaceholderData ? 'opacity-50' : ''}`}>
            <PeriodPicker value={period} onChange={setPeriod} />
            <p className="text-sm text-slate-600">Activité du {formatDate(period.from)} au {formatDate(period.to)} :</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="Livraisons reçues" value={formatMoney(d.receipt_value)} hint="réceptions, moins les annulations faites sur la période" to={`/pharmacie/etats?etat=receptions&${span}`} />
              <Tile label="Pertes, casses, périmés, rappels" value={formatMoney(d.loss_value)} hint="valeur sortie du stock" alert={d.loss_value > 0} to={`/pharmacie/etats?etat=mouvements&types=pertes&${span}`} />
              <Tile label="Ajustements d’inventaire" value={formatMoney(d.adjustment_value)} hint="négatif = manquants" alert={d.adjustment_value < 0} to={`/pharmacie/etats?etat=inventaires&${span}`} />
            </div>
            <section aria-label="Sorties par service" className="space-y-2">
              <h2 className="font-semibold text-(--mod)">Sorties par service (retours déduits)</h2>
              {services.length === 0 ? <p className="text-sm text-slate-600">Aucune sortie vers les services sur cette période.</p> : (
                <table className="w-full max-w-3xl text-left text-sm">
                  <tbody>
                    {services.map((s) => (
                      <tr key={s.service_id} className="border-b border-slate-100">
                        <td className="w-48 py-1.5 pr-3">{s.service_name}</td>
                        <td className="py-1.5 pr-3">
                          <div aria-hidden="true" className="h-3 rounded-sm bg-(--mod)/70" style={{ width: `${Math.max(2, (100 * Math.max(s.value, 0)) / maxValue)}%` }} />
                        </td>
                        <td className="w-36 whitespace-nowrap py-1.5 text-right">{formatMoney(s.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-sm"><Link className="text-(--mod) underline" to={`/pharmacie/etats?etat=services&${span}`}>Le détail par produit</Link></p>
            </section>
          </div>
        </div>
      )}
    </ModulePage>
  )
}
