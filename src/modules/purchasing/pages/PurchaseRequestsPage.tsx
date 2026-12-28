import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { Badge, CategoryBadge, ErrorText, PurchasingPage, RequestStatusBadge, ViewSwitch } from '../components/Parts'
import { addDays, progressText } from '../components/purchasingChecks'
import { articlesText, requestTotal } from '../components/purchasingDisplay'
import { useRequests } from '../hooks/usePurchasing'
import { REQUESTS_LIMIT } from '../services/purchasingService'
import type { RequestView } from '../types'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

const EMPTY: Record<RequestView, string> = {
  TO_DECIDE: 'Aucune demande ne vous attend.',
  TO_PRICE: 'Aucune demande n’attend de prix.',
  OPEN: 'Aucune demande en cours.',
  ENDED: 'Aucune demande terminée sur cette période.',
}

/**
 * Toutes les demandes d'achat, pour les achats et la direction ; qui donne un avis ou un accord arrive sur
 * ce qui l'attend (?vue=prix : demandes à chiffrer). Un simple demandeur a les siennes dans « Demandes ».
 */
export function PurchaseRequestsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canRequest = useCan('purchasing.request')
  const canView = useCan('purchasing.view')
  const finance = useCan('purchasing.approve')
  const direction = useCan('purchasing.approve_high')
  const canPrice = useCan('purchasing.order')
  const advises = useCan('purchasing.advise_medical')
  const [params] = useSearchParams()
  const decider = finance || direction
  const [view, setView] = useState<RequestView>(canPrice && params.get('vue') === 'prix' ? 'TO_PRICE' : decider ? 'TO_DECIDE' : 'OPEN')
  const [days, setDays] = useState('30')
  const [category, setCategory] = useState('')
  const list = useRequests(canView ? user?.facilityId ?? '' : '', view, addDays(todayIso(), -Number(days || 30)))
  const rows = list.data
    ?.filter((r) => view !== 'TO_DECIDE' || r.action === 'ADVISE' || r.action === 'DECIDE')
    .filter((r) => !category || r.medical === (category === 'MEDICAL'))
  const views: { value: RequestView; label: string }[] = [
    ...(decider ? [{ value: 'TO_DECIDE' as const, label: finance && direction ? 'Avis ou accord à donner' : direction ? 'À approuver par moi' : 'Avis à donner' }] : []),
    ...(canPrice ? [{ value: 'TO_PRICE' as const, label: 'Prix à indiquer' }] : []),
    { value: 'OPEN', label: 'En cours' },
    { value: 'ENDED', label: 'Terminées' },
  ]

  if (!canView) return <Navigate to={advises ? '/achats/avis' : '/demandes'} replace />
  return (
    <PurchasingPage title="Achats : demandes d’achat">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {canRequest && <Button variant="module" icon="plus" onClick={() => navigate('/demandes/nouvelle')}>Nouvelle demande</Button>}
          <ViewSwitch label="Demandes à afficher" value={view} options={views} onChange={setView} />
          <SelectField label="Catégorie" className="w-56" value={category} placeholder="Toutes"
            options={[{ value: 'MEDICAL', label: 'Articles médicaux' }, { value: 'OTHER', label: 'Articles non médicaux' }]} onChange={(e) => setCategory(e.target.value)} />
          {view === 'ENDED' && <SelectField label="Période" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
        </div>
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
                      <CategoryBadge medical={r.medical} /> {articlesText(r.item_count)}
                      {r.needed_by && `, souhaité pour le ${formatDate(r.needed_by)}`}
                    </div>
                  </td>
                  <td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap">{requestTotal(r)}</td>
                  <td className="py-1.5">
                    <RequestStatusBadge status={r.status} mine={r.requested_by === user?.userId} />
                    {progressText(r) && <div className="text-xs text-slate-600">{progressText(r)}</div>}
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
