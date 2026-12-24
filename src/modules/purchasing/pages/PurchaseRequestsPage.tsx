import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { Badge, ErrorText, PurchasingPage, RequestStatusBadge } from '../components/Parts'
import { addDays, awaitingText, canDecide } from '../components/purchasingChecks'
import { KIND_LABELS, formatFcfa } from '../components/purchasingDisplay'
import { useRequests } from '../hooks/usePurchasing'
import { REQUESTS_LIMIT } from '../services/purchasingService'
import type { RequestView } from '../types'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

const EMPTY: Record<RequestView, string> = {
  TO_DECIDE: 'Aucune demande n’attend votre décision.',
  OPEN: 'Aucune demande en cours.',
  ENDED: 'Aucune demande terminée sur cette période.',
}

/**
 * Demandes d'achat. Le demandeur voit les siennes, le pharmacien aussi celles de produits de santé,
 * les achats et la direction toutes ; celui qui valide arrive sur ce qui l'attend.
 */
export function PurchaseRequestsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canRequest = useCan('purchasing.request')
  const canView = useCan('purchasing.view')
  const finance = useCan('purchasing.approve')
  const direction = useCan('purchasing.approve_high')
  const pharmacist = useCan('pharmacy.manage_stock')
  const decider = finance || direction
  const [view, setView] = useState<RequestView>(decider ? 'TO_DECIDE' : 'OPEN')
  const [days, setDays] = useState('30')
  const list = useRequests(user?.facilityId ?? '', view, addDays(todayIso(), -Number(days || 30)))
  const me = { userId: user?.userId ?? '', finance, direction }
  const rows = view === 'TO_DECIDE' ? list.data?.filter((r) => canDecide(r, me)) : list.data
  const views: { v: RequestView; l: string }[] = [
    ...(decider ? [{ v: 'TO_DECIDE' as const, l: 'À valider par moi' }] : []),
    { v: 'OPEN', l: 'En cours' },
    { v: 'ENDED', l: 'Terminées' },
  ]

  return (
    <PurchasingPage title="Achats : demandes d’achat">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {canRequest && pharmacist && (
            <Button variant="module" icon="plus" onClick={() => navigate('/achats/demandes/nouvelle?type=sante')}>Produits de santé</Button>
          )}
          {canRequest && (
            <Button variant="module" icon="plus" onClick={() => navigate('/achats/demandes/nouvelle')}>
              {pharmacist ? 'Autre achat' : 'Nouvelle demande d’achat'}
            </Button>
          )}
          <div role="group" aria-label="Demandes à afficher" className="flex overflow-hidden rounded-sm border border-slate-300">
            {views.map((t) => (
              <button key={t.v} type="button" aria-pressed={view === t.v} onClick={() => setView(t.v)}
                className={`px-3 py-2 text-sm ${view === t.v ? 'bg-(--mod) font-semibold text-white' : 'bg-white text-slate-800 hover:bg-slate-50'}`}>
                {t.l}
              </button>
            ))}
          </div>
          {view === 'ENDED' && <SelectField label="Période" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
        </div>
        {!canView && (
          <p className="text-xs text-slate-600">
            {pharmacist ? 'Vous voyez vos demandes et toutes celles de produits de santé.' : 'Vous voyez les demandes que vous avez faites.'}
          </p>
        )}
        {list.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : list.isError ? (
          <ErrorText>{list.error.message}</ErrorText>
        ) : !rows || rows.length === 0 ? (
          <p className="text-slate-600">{view === 'TO_DECIDE' && (list.data?.length ?? 0) >= REQUESTS_LIMIT ? 'Aucune demande pour vous parmi celles lues : voyez aussi « En cours ».' : EMPTY[view]}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-medium">N°</th>
                <th className="py-2 pr-3 font-medium">Demandée</th>
                <th className="py-2 pr-3 font-medium">Pour quoi</th>
                <th className="py-2 pr-3 font-medium">Service</th>
                <th className="py-2 pr-3 text-right font-medium">Total estimé</th>
                <th className="py-2 font-medium">État</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    <Link className="font-medium text-(--mod) underline" to={`/achats/demandes/${r.id}`}>{r.request_number}</Link>
                    {r.priority === 'URGENT' && <> <Badge tone="red">Urgent</Badge></>}
                  </td>
                  <td className="py-1.5 pr-3">
                    {formatDayTime(r.requested_at)}
                    <div className="text-xs text-slate-600">{r.requested_by_name}</div>
                  </td>
                  <td className="py-1.5 pr-3">
                    {r.reason}
                    <div className="text-xs text-slate-600">
                      {KIND_LABELS[r.kind]}, {r.item_count} article{r.item_count > 1 ? 's' : ''}
                      {r.needed_by && `, souhaité pour le ${formatDate(r.needed_by)}`}
                    </div>
                  </td>
                  <td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(r.estimated_total)}</td>
                  <td className="py-1.5">
                    <RequestStatusBadge status={r.status} mine={r.requested_by === me.userId} />
                    {r.status === 'SUBMITTED' && <div className="text-xs text-slate-600">attend {awaitingText(r)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(list.data?.length ?? 0) >= REQUESTS_LIMIT && (
          <p className="text-xs text-slate-600">Seules {REQUESTS_LIMIT} demandes ont été lues{view === 'ENDED' ? ' : réduisez la période' : ''}.</p>
        )}
      </div>
    </PurchasingPage>
  )
}
