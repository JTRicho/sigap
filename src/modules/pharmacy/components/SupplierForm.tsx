import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useSaveSupplier } from '../hooks/usePharmacy'
import type { SupplierInput, SupplierRow, SupplierStatus, SupplierType } from '../types'
import { SUPPLIER_STATUS_LABELS, SUPPLIER_TYPE_LABELS } from './pharmacyDisplay'
import { checkSupplier } from './pharmacyChecks'
import { ServiceError } from '@/core/data/serviceError'

function initial(s: SupplierRow | null): SupplierInput {
  return {
    id: s?.id ?? null,
    name: s?.name ?? '',
    supplierType: (s?.supplier_type as SupplierType | undefined) ?? 'WHOLESALER',
    status: (s?.status as SupplierStatus | undefined) ?? 'PENDING',
    authorizationReference: s?.authorization_reference ?? '',
    authorizationExpiresOn: s?.authorization_expires_on ?? '',
    statusReason: s?.status_reason ?? '',
    taxId: s?.tax_id ?? '',
    address: s?.address ?? '',
    phone: s?.phone ?? '',
    email: s?.email ?? '',
    contactName: s?.contact_name ?? '',
    contactPhone: s?.contact_phone ?? '',
    notes: s?.notes ?? '',
    expectedUpdatedAt: s?.updated_at ?? null,
  }
}

/**
 * Fiche fournisseur tenue par le pharmacien. Il propose le justificatif ; l'agrément vient du médecin-chef,
 * puis du directeur. Il peut retirer l'agrément (« à agréer ») ou suspendre, jamais agréer.
 */
export function SupplierForm({ supplier, onCancel, onSaved }: {
  supplier: SupplierRow | null
  onCancel: () => void
  onSaved: () => void
}) {
  const save = useSaveSupplier()
  const [v, setV] = useState<SupplierInput>(() => initial(supplier))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const set = <K extends keyof SupplierInput>(key: K, value: SupplierInput[K]) => setV((old) => ({ ...old, [key]: value }))
  // Agréé ou en attente du directeur : le numéro et la date sont ceux du médecin-chef.
  const approvedStatus = supplier && (supplier.status === 'APPROVED' || supplier.status === 'TO_CONFIRM') ? supplier.status : null
  const locked = approvedStatus !== null && v.status === approvedStatus
  const statusOptions = [
    ...(approvedStatus ? [{ value: approvedStatus, label: SUPPLIER_STATUS_LABELS[approvedStatus] }] : []),
    // Un agrément ne se retire pas sans motif : depuis « agréé », seulement la suspension.
    ...(approvedStatus ? [] : [{ value: 'PENDING', label: SUPPLIER_STATUS_LABELS.PENDING }]),
    { value: 'SUSPENDED', label: SUPPLIER_STATUS_LABELS.SUSPENDED },
  ]

  return (
    <form noValidate aria-label={supplier ? `Fiche du fournisseur ${supplier.name}` : 'Nouveau fournisseur'}
      className="max-w-3xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
        e.preventDefault()
        const problem = checkSupplier(v)
        setError(problem)
        if (!problem) save.mutateAsync(v).then(onSaved, () => undefined)
      }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Raison sociale" className="sm:col-span-2" value={v.name} maxLength={150} disabled={busy || locked}
          onChange={(e) => set('name', e.target.value)} />
        <SelectField label="Catégorie" value={v.supplierType} disabled={busy || locked} placeholder="— choisir —"
          options={Object.entries(SUPPLIER_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => set('supplierType', (e.target.value || 'OTHER') as SupplierType)} />
        <SelectField label="Statut" value={v.status} disabled={busy} placeholder="— choisir —"
          options={statusOptions}
          onChange={(e) => set('status', (e.target.value || 'PENDING') as SupplierStatus)} />
        <TextField label={locked ? 'N° d’agrément' : 'N° d’agrément ou d’autorisation (proposé)'} value={v.authorizationReference}
          maxLength={100} disabled={busy || locked} onChange={(e) => set('authorizationReference', e.target.value)} />
        <TextField label={locked ? 'Agrément valable jusqu’au' : 'Justificatif valable jusqu’au (proposé)'} type="date"
          value={v.authorizationExpiresOn} disabled={busy || locked} onChange={(e) => set('authorizationExpiresOn', e.target.value)} />
        {v.status === 'SUSPENDED' && (
          <TextField label="Motif de la suspension" className="sm:col-span-3" value={v.statusReason} maxLength={300}
            disabled={busy} onChange={(e) => set('statusReason', e.target.value)} />
        )}
        <TextField label="IFU (facultatif)" value={v.taxId} maxLength={30} disabled={busy || locked} onChange={(e) => set('taxId', e.target.value)} />
        <TextField label="Téléphone" value={v.phone} maxLength={30} disabled={busy} onChange={(e) => set('phone', e.target.value)} />
        <TextField label="Courriel" type="email" value={v.email} maxLength={150} disabled={busy} onChange={(e) => set('email', e.target.value)} />
        <TextField label="Adresse" className="sm:col-span-3" value={v.address} maxLength={300} disabled={busy}
          onChange={(e) => set('address', e.target.value)} />
        <TextField label="Contact (nom)" value={v.contactName} maxLength={150} disabled={busy} onChange={(e) => set('contactName', e.target.value)} />
        <TextField label="Contact (téléphone)" value={v.contactPhone} maxLength={30} disabled={busy}
          onChange={(e) => set('contactPhone', e.target.value)} />
      </div>
      <TextAreaField label="Notes" rows={2} maxLength={500} value={v.notes} disabled={busy} onChange={(e) => set('notes', e.target.value)} />
      <p className="text-xs text-slate-600">
        Le médecin-chef agrée le fournisseur (numéro d’agrément et date de fin), puis le directeur donne son accord.
        Seul un fournisseur agréé par les deux, dont l’agrément est encore valable, peut livrer.
        {locked && ' L’agrément porte sur cette société : la raison sociale, la catégorie et l’IFU ne changent pas. Pour changer le numéro ou la date, demandez au médecin-chef de renouveler l’agrément. Pour retirer l’agrément, suspendez le fournisseur en indiquant pourquoi.'}
      </p>
      {(error ?? save.error?.message) && (
        <p role="alert" className="text-sm text-red-800">
          {error ?? save.error?.message}
          {!error && save.error instanceof ServiceError && save.error.code === '40001' && ' Cliquez sur « Annuler » puis rouvrez la fiche pour voir la version à jour (votre saisie sera perdue).'}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
