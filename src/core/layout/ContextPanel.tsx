import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Icon } from '@/core/ui/Icon'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'

/**
 * Panneau de droite : qui est connecté, et plus tard le patient ouvert
 * (volet médical, volet administratif, dossier de la consultation en cours).
 */
export function ContextPanel() {
  const { user } = useAuth()
  const canCreatePatient = useCan('patient.create')
  const { active } = useOpenRecords()
  if (!user) return null

  return (
    <div className="flex h-full flex-col gap-6 text-shell-text">
      <div>
        <p className="text-xl leading-tight font-semibold">{user.displayName}</p>
        <p className="mt-1 text-sm text-shell-muted">{user.roleLabels.join(' · ') || 'Aucun rôle actif'}</p>
        {user.facilityName && <p className="mt-0.5 text-sm text-shell-muted">{user.facilityName}</p>}
      </div>

      <section aria-labelledby="patient-en-cours">
        <h2 id="patient-en-cours" className="text-xs font-semibold tracking-wide text-shell-muted uppercase">
          Patient en cours
        </h2>
        {active ? (
          <div className="mt-2">
            <p className="text-lg leading-tight font-semibold text-white">{active.title}</p>
            <p className="mt-0.5 text-sm text-shell-muted">{active.subtitle}</p>
            {active.details.map((line) => (
              <p key={line} className="text-sm text-shell-muted">
                {line}
              </p>
            ))}
            <Link
              to={active.path}
              className="mt-3 inline-flex items-center gap-1.5 rounded-sm bg-shell-tile px-3 py-2 text-sm font-medium text-white hover:bg-shell-tile-hover focus-visible:outline-2 focus-visible:outline-white"
            >
              <Icon name="folder" className="size-4" />
              Ouvrir la fiche
            </Link>
          </div>
        ) : (
          <p className="mt-2 text-sm text-shell-muted">Aucun dossier ouvert.</p>
        )}
      </section>

      {canCreatePatient && (
        <Link
          to="/patients/nouveau"
          className="mt-auto flex size-36 flex-col justify-between rounded-sm bg-shell-tile p-3 text-sm font-medium text-white transition hover:bg-shell-tile-hover focus-visible:outline-2 focus-visible:outline-white"
        >
          <Icon name="user-plus" className="size-12 self-center" />
          Nouveau patient
        </Link>
      )}
    </div>
  )
}
