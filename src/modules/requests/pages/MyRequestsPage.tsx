import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { RequestStatusBadge as PharmacyStatusBadge } from '@/modules/pharmacy/components/Parts'
import { patientLabel } from '@/modules/pharmacy/components/pharmacyDisplay'
import { useRequests as usePharmacyRequests } from '@/modules/pharmacy/hooks/usePharmacy'
import { REQUESTS_LIMIT as PHARMACY_LIMIT } from '@/modules/pharmacy/services/pharmacyService'
import { Badge, ErrorText, RequestStatusBadge, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { addDays, awaitingText } from '@/modules/purchasing/components/purchasingChecks'
import { KIND_LABELS } from '@/modules/purchasing/components/purchasingDisplay'
import { useRequests as usePurchaseRequests } from '@/modules/purchasing/hooks/usePurchasing'
import { REQUESTS_LIMIT as PURCHASE_LIMIT } from '@/modules/purchasing/services/purchasingService'
import type { PurchaseRequest } from '@/modules/purchasing/types'
import { ReceivedByMe } from '@/modules/store/components/ReceivedByMe'
import { StoreRequestsTable } from '@/modules/store/components/StoreRequestsTable'
import { useRequests as useStoreRequests } from '@/modules/store/hooks/useStore'
import { LIST_LIMIT as STORE_LIMIT } from '@/modules/store/services/storeService'
import { RequestsNav } from '../components/RequestsNav'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

type View = 'OPEN' | 'ENDED'

const TABLE_HEAD = 'py-2 pr-3 font-medium'

function Head({ last }: { last: string }) {
  return (
    <thead>
      <tr className="border-b border-slate-200 text-slate-600">
        <th className={TABLE_HEAD}>N°</th>
        <th className={TABLE_HEAD}>Demandée</th>
        <th className={TABLE_HEAD}>Service</th>
        <th className={TABLE_HEAD}>{last}</th>
        <th className="py-2 font-medium">État</th>
      </tr>
    </thead>
  )
}

interface ListProps { facilityId: string; userId: string; view: View; since: string }

function empty(view: View): string {
  return view === 'OPEN' ? 'Aucune demande en cours.' : 'Aucune demande terminée sur cette période.'
}

/** Demandes au magasin ; le pharmacien suit aussi les réassorts de ses collègues. */
function StoreRequests({ facilityId, userId, view, since, pharmacist }: ListProps & { pharmacist: boolean }) {
  const list = useStoreRequests(facilityId, view === 'OPEN', since, userId, pharmacist)
  return (
    <section aria-labelledby="magasin" className="space-y-2">
      <h2 id="magasin" className="font-semibold text-(--mod)">Demandes au magasin</h2>
      {list.isPending ? <p className="text-slate-600">Chargement…</p>
        : list.isError ? <ErrorText>{list.error.message}</ErrorText>
          : list.data.length === 0 ? <p className="text-sm text-slate-600">{empty(view)}</p>
            : <StoreRequestsTable requests={list.data} userId={userId} />}
      {(list.data?.length ?? 0) >= STORE_LIMIT && <p className="text-xs text-slate-600">Seules {STORE_LIMIT} demandes sont affichées.</p>}
    </section>
  )
}

/** Demandes faites à la pharmacie, pour le service ou pour un patient. */
function PharmacyRequests({ facilityId, userId, view, since }: ListProps) {
  const list = usePharmacyRequests(facilityId, view === 'OPEN', since, userId)
  return (
    <section aria-labelledby="pharmacie" className="space-y-2">
      <h2 id="pharmacie" className="font-semibold text-(--mod)">Demandes à la pharmacie</h2>
      {list.isPending ? <p className="text-slate-600">Chargement…</p>
        : list.isError ? <ErrorText>{list.error.message}</ErrorText>
          : list.data.length === 0 ? <p className="text-sm text-slate-600">{empty(view)}</p> : (
            <table className="w-full table-fixed text-left text-sm">
              <Head last="Pour" />
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3">
                      <Link className="font-medium text-(--mod) underline" to={`/pharmacie/demandes/${r.id}`}>{r.request_number}</Link>
                      {r.priority === 'URGENT' && <> <Badge tone="red">Urgent</Badge></>}
                    </td>
                    <td className="py-1.5 pr-3">{formatDayTime(r.requested_at)}</td>
                    <td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                    <td className="py-1.5 pr-3">
                      {r.patient ? patientLabel(r.patient) : 'Le service'}
                      <div className="text-xs text-slate-600">{r.item_count} produit{r.item_count > 1 ? 's' : ''}</div>
                    </td>
                    <td className="py-1.5"><PharmacyStatusBadge status={r.status} mine /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      {(list.data?.length ?? 0) >= PHARMACY_LIMIT && <p className="text-xs text-slate-600">Seules {PHARMACY_LIMIT} demandes sont affichées.</p>}
    </section>
  )
}

/** Où en est la demande, quand son état seul ne le dit pas. */
function waiting(r: PurchaseRequest): string | null {
  if (r.status === 'TO_PRICE') return 'le responsable des achats indique les prix'
  return r.status === 'SUBMITTED' ? `attend ${awaitingText(r)}` : null
}

/** Demandes d'achat ; le pharmacien suit aussi celles que ses collègues ont faites pour la pharmacie. */
function PurchaseRequests({ facilityId, userId, view, since, pharmacist }: ListProps & { pharmacist: boolean }) {
  const list = usePurchaseRequests(facilityId, view, since, pharmacist ? null : userId)
  return (
    <section aria-labelledby="achats" className="space-y-2">
      <h2 id="achats" className="font-semibold text-(--mod)">Demandes au responsable des achats</h2>
      {list.isPending ? <p className="text-slate-600">Chargement…</p>
        : list.isError ? <ErrorText>{list.error.message}</ErrorText>
          : list.data.length === 0 ? <p className="text-sm text-slate-600">{empty(view)}</p> : (
            <table className="w-full table-fixed text-left text-sm">
              <Head last="Pour quoi" />
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3">
                      <Link className="font-medium text-(--mod) underline" to={`/achats/demandes/${r.id}`}>{r.request_number}</Link>
                      {r.priority === 'URGENT' && <> <Badge tone="red">Urgent</Badge></>}
                    </td>
                    <td className="py-1.5 pr-3">
                      {formatDayTime(r.requested_at)}
                      {r.requested_by !== userId && <div className="text-xs text-slate-600">{r.requested_by_name}</div>}
                    </td>
                    <td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                    <td className="py-1.5 pr-3">
                      {r.reason}
                      <div className="text-xs text-slate-600">{KIND_LABELS[r.kind]}, {r.item_count} article{r.item_count > 1 ? 's' : ''}</div>
                    </td>
                    <td className="py-1.5">
                      <RequestStatusBadge status={r.status} mine={r.requested_by === userId} />
                      {waiting(r) && <div className="text-xs text-slate-600">{waiting(r)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      {(list.data?.length ?? 0) >= PURCHASE_LIMIT && <p className="text-xs text-slate-600">Seules {PURCHASE_LIMIT} demandes sont affichées.</p>}
    </section>
  )
}

/** Mes demandes, au magasin, à la pharmacie et aux achats, sur un seul écran. */
export function MyRequestsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const toStore = useCan('store.request')
  const toPharmacy = useCan('pharmacy.request')
  const toPurchasing = useCan('purchasing.request')
  const pharmacist = useCan('pharmacy.manage_stock')
  const seesPatients = useCan('patient.view')
  const [view, setView] = useState<View>('OPEN')
  const [days, setDays] = useState('30')
  const props = { facilityId: user?.facilityId ?? '', userId: user?.userId ?? '', view, since: addDays(todayIso(), -Number(days || 30)) }

  // Qui note seulement les livraisons n'a pas de demandes.
  if (!toStore && !toPharmacy && !toPurchasing) return <Navigate to="/achats/livraisons" replace />
  return (
    <ModulePage color="purchasing" icon="edit" title="Demandes">
      <RequestsNav />
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <Button variant="module" icon="plus" onClick={() => navigate('/demandes/nouvelle')}>Nouvelle demande</Button>
          <ViewSwitch<View> label="Demandes à afficher" value={view} onChange={setView}
            options={[{ value: 'OPEN', label: 'En cours' }, { value: 'ENDED', label: 'Terminées' }]} />
          {view === 'ENDED' && <SelectField label="Période" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
        </div>
        {toPharmacy && seesPatients && (
          <p className="text-xs text-slate-600">Pour un patient, faites la demande depuis son dossier (encadré « Pharmacie »). Pour les articles d’un soin prescrit, utilisez le bouton « Articles pour ce soin » de la feuille de soins.</p>
        )}
        {toStore && <StoreRequests {...props} pharmacist={pharmacist} />}
        {toStore && <ReceivedByMe facilityId={props.facilityId} userId={props.userId} />}
        {toPharmacy && <PharmacyRequests {...props} />}
        {toPurchasing && <PurchaseRequests {...props} pharmacist={pharmacist} />}
      </div>
    </ModulePage>
  )
}
