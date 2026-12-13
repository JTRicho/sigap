import { useEffect, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ModulePage } from '@/core/ui/ModulePage'
import { useConsultationOfEncounter, useStartConsultation } from '../hooks/useConsultations'

/**
 * Arrivée depuis la file (bouton « Consulter ») : ?ticket=…&venue=…
 * Ouvre le brouillon de la venue (ou le rend s'il existe) puis affiche la consultation.
 */
export function ConsultationStartPage() {
  const [params] = useSearchParams()
  const ticketId = params.get('ticket') ?? ''
  const encounterId = params.get('venue') ?? ''
  const navigate = useNavigate()
  const start = useStartConsultation()
  const started = useRef(false)
  // Brouillon d'un confrère : on retrouve la consultation pour proposer de la reprendre.
  const existing = useConsultationOfEncounter(encounterId, start.isError)

  useEffect(() => {
    if (!ticketId || started.current) return
    started.current = true
    start.mutateAsync(ticketId).then(
      (c) => navigate(`/consultations/${c.id}?ticket=${encodeURIComponent(ticketId)}`, { replace: true }),
      () => undefined,
    )
  }, [ticketId, start, navigate])

  return (
    <ModulePage color="consultation" title="Consultation" icon="stethoscope">
      {!ticketId ? (
        <p className="text-slate-700">
          Appelez d’abord le patient depuis la file. <Link to="/file-attente" className="underline">Aller à la file d’attente</Link>
        </p>
      ) : start.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-red-800">{start.error.message}</p>
          <div className="flex flex-wrap gap-3">
            {existing.data && (
              <Link
                to={`/consultations/${existing.data.id}?ticket=${encodeURIComponent(ticketId)}`}
                className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95"
              >
                Voir la consultation
              </Link>
            )}
            <Link to="/file-attente" className="inline-flex min-h-9 items-center text-sm underline">Retour à la file d’attente</Link>
          </div>
        </div>
      ) : (
        <p className="text-slate-600">Ouverture de la consultation…</p>
      )}
    </ModulePage>
  )
}
