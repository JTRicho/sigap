import { useIsMutating } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { PharmacyRequestForm } from '@/modules/pharmacy/components/PharmacyRequestForm'
import { PurchaseRequestForm } from '@/modules/purchasing/components/PurchaseRequestForm'
import { StoreRequestForm } from '@/modules/store/components/StoreRequestForm'
import { RequestsNav } from '../components/RequestsNav'
import { requestTypesFor, type RequestType } from '../components/requestTypes'

function TypeForm({ type }: { type: RequestType }) {
  if (type === 'fournitures') return <StoreRequestForm destination="SERVICE" />
  if (type === 'reassort') return <StoreRequestForm destination="PHARMACY" />
  if (type === 'consommables') return <PharmacyRequestForm existing={null} />
  return <PurchaseRequestForm kind={type === 'sante' ? 'HEALTH' : 'GENERAL'} existing={null} />
}

/** Une seule entrée pour toutes les demandes d'un service : le type choisi décide qui la reçoit. */
export function NewRequestPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const sending = useIsMutating() > 0
  const types = requestTypesFor(user?.permissions ?? [])
  // Un seul type possible : rien à choisir.
  const type = types.find((t) => t.value === params.get('type')) ?? (types.length === 1 ? types[0] : undefined)
  // Un formulaire déjà ouvert reste en place, caché : changer de type puis revenir ne perd pas la saisie.
  const [opened, setOpened] = useState<RequestType[]>([])
  if (type && !opened.includes(type.value)) setOpened([...opened, type.value])

  return (
    <ModulePage color="purchasing" icon="edit" title="Nouvelle demande">
      <RequestsNav />
      <div className="max-w-5xl space-y-4">
        <div className="space-y-1">
          <SelectField label="Type de demande" className="max-w-xl" value={type?.value ?? ''} disabled={sending}
            placeholder={types.length > 1 ? '— choisir —' : null}
            options={types.map((t) => ({ value: t.value, label: t.label }))}
            onChange={(e) => setParams(e.target.value ? { type: e.target.value } : {}, { replace: true })} />
          <p className="text-sm text-slate-700">{type ? type.hint : 'Choisissez d’abord ce que vous demandez : le formulaire s’affichera ici.'}</p>
        </div>
        {opened.map((t) => <div key={t} hidden={t !== type?.value}><TypeForm type={t} /></div>)}
      </div>
    </ModulePage>
  )
}
