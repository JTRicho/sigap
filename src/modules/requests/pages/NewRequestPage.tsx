import { useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { PharmacyRequestForm } from '@/modules/pharmacy/components/PharmacyRequestForm'
import { PurchaseRequestForm } from '@/modules/purchasing/components/PurchaseRequestForm'
import { RequestsNav } from '../components/RequestsNav'
import { requestTypesFor } from '../components/requestTypes'

/** Une seule entrée pour toutes les demandes d'un service : le type choisi décide qui la reçoit. */
export function NewRequestPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const types = requestTypesFor(user?.permissions ?? [])
  // Un seul type possible : rien à choisir.
  const type = types.find((t) => t.value === params.get('type')) ?? (types.length === 1 ? types[0] : undefined)

  return (
    <ModulePage color="purchasing" icon="edit" title="Nouvelle demande">
      <RequestsNav />
      <div className="max-w-5xl space-y-4">
        <div className="space-y-1">
          <SelectField label="Type de demande" className="max-w-xl" value={type?.value ?? ''}
            placeholder={types.length > 1 ? '— choisir —' : undefined}
            options={types.map((t) => ({ value: t.value, label: t.label }))}
            onChange={(e) => setParams(e.target.value ? { type: e.target.value } : {}, { replace: true })} />
          <p className="text-sm text-slate-700">{type ? type.hint : 'Choisissez d’abord ce que vous demandez : le formulaire s’affichera ici.'}</p>
        </div>
        {type?.value === 'consommables' && <PharmacyRequestForm existing={null} />}
        {type?.value === 'equipements' && <PurchaseRequestForm key="GENERAL" kind="GENERAL" existing={null} />}
        {type?.value === 'sante' && <PurchaseRequestForm key="HEALTH" kind="HEALTH" existing={null} />}
      </div>
    </ModulePage>
  )
}
