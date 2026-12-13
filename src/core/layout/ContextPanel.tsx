import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Icon } from '@/core/ui/Icon'

/**
 * Panneau de droite : qui est connecté, et plus tard le patient ouvert
 * (volet médical, volet administratif, dossier de la consultation en cours).
 */
export function ContextPanel() {
  const { user } = useAuth()
  const canCreatePatient = useCan('patient.create')
  if (!user) return null

  return (
    <div className="flex h-full flex-col gap-6 text-shell-text">
      <div>
        <p className="text-xl leading-tight font-semibold">{user.displayName}</p>
        <p className="mt-1 text-sm text-shell-muted">{user.roleLabels.join(' · ') || 'Aucun rôle actif'}</p>
        {user.facilityName && <p className="mt-0.5 text-sm text-shell-muted">{user.facilityName}</p>}
      </div>

      <section aria-labelledby="patient-en-cours">
        <h2 id="patient-en-cours" className="text-base font-medium text-sky-300">
          Patient en cours
        </h2>
        <p className="mt-2 rounded-md border border-dashed border-shell-tile px-3 py-4 text-sm text-shell-muted">
          Aucun dossier patient ouvert. Ouvrez un patient pour voir ici son volet médical et son volet
          administratif.
        </p>
      </section>

      {canCreatePatient && (
        <Link
          to="/patients"
          className="mt-auto flex size-36 flex-col justify-between rounded-md bg-shell-tile p-3 text-sm font-medium text-white transition hover:bg-shell-tile-hover focus-visible:outline-2 focus-visible:outline-white"
        >
          <Icon name="user-plus" className="size-12 self-center" />
          Nouveau patient
        </Link>
      )}
    </div>
  )
}
