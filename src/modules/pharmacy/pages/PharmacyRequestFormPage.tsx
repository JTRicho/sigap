import type { ReactNode } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { EDITABLE_REQUEST_STATUSES } from '../components/pharmacyChecks'
import { REQUEST_STATUS_LABELS } from '../components/pharmacyDisplay'
import { PharmacyNav } from '../components/PharmacyNav'
import { PharmacyRequestForm } from '../components/PharmacyRequestForm'
import { useRequest } from '../hooks/usePharmacy'

/**
 * Demande à la pharmacie. Nouvelle, pour un patient (?patient=…) ; celle du service se fait dans « Demandes ».
 * Modification (/pharmacie/demandes/:requestId/modifier) : motif, priorité et produits.
 */
export function PharmacyRequestFormPage() {
  const { requestId = '' } = useParams()
  const editing = requestId !== ''
  const [params] = useSearchParams()
  const { user } = useAuth()
  const existing = useRequest(requestId)
  if (editing) {
    if (existing.isPending) return <Shell><p className="text-slate-600">Chargement…</p></Shell>
    if (existing.isError) return <Shell><p role="alert" className="text-red-800">{existing.error.message}</p></Shell>
    const r = existing.data.request
    // Même règle que la base : seul le demandeur modifie, tant que le pharmacien n’a pas tranché.
    if (r.requested_by !== user?.userId || !EDITABLE_REQUEST_STATUSES.includes(r.status)) {
      return (
        <Shell>
          <p role="alert" className="text-slate-800">
            {r.requested_by !== user?.userId
              ? 'Seule la personne qui a fait la demande peut la modifier.'
              : `Cette demande ne se modifie plus (état : ${REQUEST_STATUS_LABELS[r.status]}).`}
          </p>
          <Link to={`/pharmacie/demandes/${r.id}`} className="mt-3 inline-block text-sm underline">Voir la demande {r.request_number}</Link>
        </Shell>
      )
    }
    // Clé = identifiant : un rechargement après conflit ne vide pas la saisie.
    return <Shell title={`modifier la demande ${r.request_number}`}><PharmacyRequestForm key={r.id} existing={existing.data} /></Shell>
  }
  if (!params.get('patient')) return <Navigate to="/demandes/nouvelle?type=consommables" replace />
  return <Shell title="nouvelle demande"><PharmacyRequestForm existing={null} /></Shell>
}

function Shell({ title = 'demande', children }: { title?: string; children: ReactNode }) {
  return (
    <ModulePage color="pharmacy" icon="pill" title={`Pharmacie : ${title}`}>
      <PharmacyNav />
      {children}
    </ModulePage>
  )
}
