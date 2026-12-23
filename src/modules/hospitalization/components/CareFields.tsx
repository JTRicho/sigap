import { useId } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useAvailability } from '@/modules/pharmacy/hooks/usePharmacy'
import type { CareType } from '../types'
import { CARE_LABELS, isDrug, type CareWhat } from './careDisplay'

const ROUTES = ['Par la bouche', 'Intraveineuse', 'Intramusculaire', 'Sous-cutanée', 'Rectale', 'Inhalée', 'Sur la peau']

/** Type de soin, médicament ou soin, dose et voie. */
export function CareFields({ what, facilityId, doseLabel, careLabel = 'Soin à faire', types, onChange }: {
  what: CareWhat
  facilityId: string
  doseLabel: string
  careLabel?: string
  /** Types proposés ; absent : tous. */
  types?: CareType[]
  onChange: (next: CareWhat) => void
}) {
  const canSeeProducts = useCan('pharmacy.request')
  const products = useAvailability(canSeeProducts ? facilityId : '')
  const routes = useId()
  const drug = what.type !== '' && isDrug(what.type)
  const drugs = (products.data ?? []).filter((p) => p.category === 'MEDICATION')
  return (
    <>
      <SelectField label="Type de soin" value={what.type} placeholder="— choisir —"
        options={(types ?? (Object.keys(CARE_LABELS) as CareType[])).map((t) => ({ value: t, label: CARE_LABELS[t] }))}
        onChange={(e) => {
          const type = e.target.value as CareType | ''
          // Un pansement n'a pas de produit prescrit : le nom repris du produit part avec lui.
          const orphan = what.productId !== '' && !(type && isDrug(type))
          onChange({ ...what, type, ...(orphan && { productId: '', label: '' }) })
        }} />
      {drug && canSeeProducts && (
        <SelectField label="Produit de la pharmacie (facultatif)" value={what.productId}
          placeholder={products.isPending ? 'Chargement…' : products.isError ? 'Liste illisible' : '— pas dans la liste —'}
          options={drugs.map((p) => ({ value: p.product_id, label: `${p.name}${p.quantity_available > 0 ? '' : ' (plus en stock)'}` }))}
          // Le nom suit le produit : l'un ne doit pas contredire l'autre.
          onChange={(e) => onChange({ ...what, productId: e.target.value, label: drugs.find((d) => d.product_id === e.target.value)?.name ?? '' })} />
      )}
      <TextField label={drug ? 'Médicament' : careLabel} maxLength={200} value={what.label} readOnly={drug && what.productId !== ''}
        placeholder={drug ? 'ex. Paracétamol' : 'ex. Refaire le pansement du genou'} onChange={(e) => onChange({ ...what, label: e.target.value })} />
      {drug && <TextField label={doseLabel} maxLength={100} value={what.dose} placeholder="ex. 1 g ; 500 ml en 4 heures" onChange={(e) => onChange({ ...what, dose: e.target.value })} />}
      {drug && <TextField label="Voie" maxLength={50} placeholder="ex. Intraveineuse" list={routes} value={what.route} onChange={(e) => onChange({ ...what, route: e.target.value })} />}
      {drug && what.productId === '' && (
        <p className="text-xs text-slate-600 md:col-span-2">Écrivez le nom du principe actif (ex. « Paracétamol », pas la marque) : c’est lui qui sert à repérer une double prescription.</p>
      )}
      <datalist id={routes}>{ROUTES.map((r) => <option key={r} value={r} />)}</datalist>
    </>
  )
}
