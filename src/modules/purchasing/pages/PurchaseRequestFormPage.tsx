import { useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { PurchaseRequestForm } from '../components/PurchaseRequestForm'
import { EDITABLE_STATUSES } from '../components/purchasingChecks'
import { REQUEST_STATUS_LABELS } from '../components/purchasingDisplay'
import { useRequest } from '../hooks/usePurchasing'
import type { PurchaseKind, RequestDetail } from '../types'

/**
 * Demande d'achat. Une nouvelle se fait dans « Demandes » (ancienne adresse redirigée). Modification : /achats/demandes/:requestId/modifier.
 */
export function PurchaseRequestFormPage() {
  const { requestId = '' } = useParams()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const pharmacist = useCan('pharmacy.manage_stock')
  const storekeeper = useCan('store.issue')
  const existing = useRequest(requestId, true)
  // Ouvre la saisie à la première relecture réussie, et ne la referme plus.
  const [opened, setOpened] = useState(false)
  if (!opened && existing.isFetchedAfterMount && existing.isSuccess && !existing.isFetching) setOpened(true)
  if (!requestId) return <Navigate to={`/demandes/nouvelle?type=${params.get('type') === 'sante' ? 'sante' : 'equipements'}`} replace />
  // On attend la relecture : partir d'une copie ancienne ferait refuser toute la saisie à l'envoi.
  // Une fois ouverte, la saisie reste à l'écran même si une relecture échoue.
  if (!opened || !existing.data) {
    return (
      <PurchasingPage title="Achats : modifier une demande">
        {existing.isError ? <ErrorText>{existing.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
      </PurchasingPage>
    )
  }
  return <EditGate key={requestId} detail={existing.data} allowed={existing.data.request.kind === 'HEALTH' ? pharmacist || storekeeper : existing.data.request.requested_by === user?.userId} />
}

/** Vérifie une seule fois, à l'ouverture : un changement en cours de saisie est dit par la base à l'envoi. */
function EditGate({ detail, allowed }: { detail: RequestDetail; allowed: boolean }) {
  const [start] = useState(detail)
  const r = start.request
  if (!allowed || !EDITABLE_STATUSES.includes(r.status)) {
    return (
      <PurchasingPage title={`Achats : demande ${r.request_number}`}>
        <ErrorText>
          {allowed ? `Cette demande ne se modifie plus (état : ${REQUEST_STATUS_LABELS[r.status]}).` : 'Seule la personne qui a fait la demande peut la modifier.'}
        </ErrorText>
        <Link to={`/achats/demandes/${r.id}`} className="mt-3 inline-block text-sm underline">Voir la demande {r.request_number}</Link>
      </PurchasingPage>
    )
  }
  return (
    <PurchasingPage title={`Achats : modifier la demande ${r.request_number}`}>
      <PurchaseRequestForm kind={r.kind as PurchaseKind} existing={start} />
    </PurchasingPage>
  )
}
