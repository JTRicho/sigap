import { useState } from 'react'
import { todayIso } from '@/core/format/dates'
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

/** Fiche fournisseur. Seul un fournisseur agréé, au justificatif valable, peut livrer. */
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
  const today = todayIso()

  return (
    <form noValidate aria-label={supplier ? `Fiche du fournisseur ${supplier.name}` : 'Nouveau fournisseur'}
      className="max-w-3xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
        e.preventDefault()
        const problem = checkSupplier(v, today)
        setError(problem)
        if (!problem) save.mutateAsync(v).then(onSaved, () => undefined)
      }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Raison sociale" className="sm:col-span-2" value={v.name} maxLength={150} disabled={busy}
          onChange={(e) => set('name', e.target.value)} />
        <SelectField label="Catégorie" value={v.supplierType} disabled={busy} placeholder="— choisir —"
          options={Object.entries(SUPPLIER_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => set('supplierType', (e.target.value || 'OTHER') as SupplierType)} />
        <SelectField label="Statut" value={v.status} disabled={busy} placeholder="— choisir —"
          options={Object.entries(SUPPLIER_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => set('status', (e.target.value || 'PENDING') as SupplierStatus)} />
        <TextField label="N° d’agrément ou d’autorisation" value={v.authorizationReference} maxLength={100} disabled={busy}
          onChange={(e) => set('authorizationReference', e.target.value)} />
        <TextField label="Justificatif valable jusqu’au" type="date" value={v.authorizationExpiresOn} disabled={busy}
          onChange={(e) => set('authorizationExpiresOn', e.target.value)} />
        {v.status === 'SUSPENDED' && (
          <TextField label="Motif de la suspension" className="sm:col-span-3" value={v.statusReason} maxLength={300}
            disabled={busy} onChange={(e) => set('statusReason', e.target.value)} />
        )}
        <TextField label="IFU (facultatif)" value={v.taxId} maxLength={30} disabled={busy} onChange={(e) => set('taxId', e.target.value)} />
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
        Seul un fournisseur « agréé », dont le justificatif est encore valable, peut être choisi à la réception d’une livraison.
        Agréer un fournisseur engage votre nom.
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
