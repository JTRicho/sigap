import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'

/** Accueil du laboratoire (la liste de travail arrive à l'étape suivante). */
export function LabHomePage() {
  const canRequest = useCan('lab.request')
  return (
    <ModulePage color="lab" title="Laboratoire" icon="flask">
      <p className="text-slate-700">Demandes d’examens, prélèvements, saisie et validation des résultats.</p>
      {canRequest && (
        <p className="mt-3 text-slate-700">
          Pour demander des examens, ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>),
          sa consultation, sa CPN ou son intervention, puis « Demander des examens ».
        </p>
      )}
      <div className="mt-8 flex flex-col items-center gap-3 rounded-md border border-dashed border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] px-6 py-12 text-center">
        <Icon name="flask" className="size-12 text-(--mod)" />
        <p className="font-semibold text-(--mod)">La liste de travail du laboratoire arrive dans une prochaine étape.</p>
      </div>
    </ModulePage>
  )
}
