import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { DISPOSAL_LABELS, DISPOSAL_STATUS } from '../components/assetDisplay'
import { DisposalRequest } from '../components/Disposals'
import { AssetsPage } from '../components/Parts'
import { useDisposals, useSaleReceivable } from '../hooks/useAssets'
import { LIST_LIMIT } from '../services/assetService'
import type { Disposal } from '../types'

const TONES = { TO_VALIDATE: 'amber', CONFIRMED: 'green', REFUSED: 'red', CANCELLED: 'slate' } as const
const net = (d: Disposal) => (d.cost === null || d.accumulated === null ? null : d.cost - d.accumulated)
const result = (d: Disposal) => (net(d) === null ? null : d.price - net(d)!)

function Receivable({ facilityId }: { facilityId: string }) {
  const amount = useSaleReceivable(facilityId)
  const canRecord = useCan('accounting.record')
  if (!amount.data) return null
  return (
    <Hint>
      {amount.data > 0
        ? <p>Il reste <strong>{formatFcfa(amount.data)}</strong> à encaisser sur des ventes de biens (compte 485). {canRecord ? <>Quand l’argent arrive, passez l’écriture avec le modèle « Encaissement d’un bien vendu », dans <Link className="text-(--mod) underline" to="/comptabilite/ecritures/nouvelle">Comptabilité, nouvelle écriture</Link>, en changeant le compte si ce n’est pas la bonne banque. L’acheteur a payé en espèces à la caisse ? L’argent y est déjà compté en excédent : une fois la caisse validée, prenez plutôt le modèle « Bien vendu payé en espèces à la caisse ».</> : 'Le comptable note l’argent à son arrivée.'}</p>
        : <p>Le compte 485 (ventes de biens à encaisser) montre {formatFcfa(-amount.data)} de trop : un encaissement a été passé deux fois, ou une vente annulée est à rembourser.</p>}
    </Hint>
  )
}

function Disposals({ rows }: { rows: Disposal[] }) {
  const [view, setView] = useState<'live' | 'all'>('live')
  const waiting = rows.filter((d) => d.status === 'TO_VALIDATE')
  const others = rows.filter((d) => d.status !== 'TO_VALIDATE' && (view === 'all' || d.status === 'CONFIRMED'))
  return (
    <div className="space-y-4">
      {waiting.length > 0 && (
        <ul aria-label="Sorties à valider" className="space-y-3">
          {waiting.map((d) => <li key={d.id} className="space-y-1"><Link className="text-sm font-semibold text-(--mod) underline" to={`/immobilisations/biens/${d.asset_id}`}>{d.asset_number} {d.asset_name}</Link><DisposalRequest disposal={d} /></li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ViewSwitch label="Sorties affichées" value={view} options={[{ value: 'live', label: 'Validées' }, { value: 'all', label: 'Toutes' }]} onChange={setView} />
        <Button variant="outline" disabled={others.length === 0} onClick={() => saveCsv(`sorties-immobilisations-${todayIso()}`, [
          ['Sortie', (d) => d.disposal_number], ['Bien', (d) => `${d.asset_number} ${d.asset_name}`], ['Comment', (d) => DISPOSAL_LABELS[d.disposal_type]], ['Date', (d) => formatDate(d.disposal_date)],
          ['Acheteur', (d) => d.buyer], ['Motif', (d) => d.reason], ['Valeur d’achat', (d) => d.cost], ['Amorti', (d) => d.accumulated], ['Valeur nette', net], ['Prix', (d) => d.price], ['Gain ou perte', result], ['État', (d) => DISPOSAL_STATUS[d.status]],
        ], others)}>Télécharger pour Excel (CSV)</Button>
      </div>
      {others.length === 0 ? <p className="text-slate-600">Aucune sortie. Pour sortir un bien, ouvrez sa fiche dans le registre.</p> : (
        <table aria-label="Sorties" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Bien</th>
              <th className="py-2 pr-3 font-medium">Sortie</th>
              <th className="py-2 pr-3 font-medium">Date</th>
              <th className="py-2 pr-3 text-right font-medium">Valeur nette</th>
              <th className="py-2 pr-3 text-right font-medium">Prix</th>
              <th className="py-2 pr-3 text-right font-medium">Gain ou perte</th>
              <th className="py-2 font-medium">État</th>
            </tr>
          </thead>
          <tbody>
            {others.map((d) => (
              <tr key={d.id} className="border-b border-slate-100 align-top">
                <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/immobilisations/biens/${d.asset_id}`}>{d.asset_name}</Link><div className="text-xs text-slate-600">{d.asset_number}</div></td>
                <td className="py-1.5 pr-3">{DISPOSAL_LABELS[d.disposal_type]}{d.buyer && `, à ${d.buyer}`}<div className="text-xs text-slate-600">{d.disposal_number} : « {d.reason} »</div></td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(d.disposal_date)}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{net(d) === null ? '' : formatNumber(net(d)!)}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{d.price > 0 ? formatNumber(d.price) : ''}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{result(d) === null ? '' : formatNumber(result(d)!)}</td>
                <td className="py-1.5"><Badge tone={TONES[d.status]}>{DISPOSAL_STATUS[d.status]}</Badge>{d.end_reason && <div className="text-xs text-slate-600">{d.ended_by_name} : « {d.end_reason} »</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-xs text-slate-600">Montants en FCFA. Gain ou perte : le prix, moins ce que le bien valait encore.</p>
      {rows.length >= LIST_LIMIT && <p className="text-xs text-amber-900">Seules les {LIST_LIMIT} dernières sorties sont affichées.</p>}
    </div>
  )
}

/** Biens vendus, jetés, perdus ou donnés, et les demandes en attente. */
export function DisposalsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const rows = useDisposals(facilityId)
  return (
    <AssetsPage title="sorties">
      <div className="space-y-4">
        <Receivable facilityId={facilityId} />
        <Loaded query={rows}>{(data) => <Disposals rows={data} />}</Loaded>
      </div>
    </AssetsPage>
  )
}
