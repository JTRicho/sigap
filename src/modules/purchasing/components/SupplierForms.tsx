import { useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useSaveSupplier, useSetPaymentDays } from '../hooks/usePurchasing'
import type { GeneralSupplierInput, SupplierRow } from '../types'
import { ErrorText } from './Parts'
import { checkPaymentDays, checkSupplier, numberInput } from './purchasingChecks'
import { SUPPLIER_TYPE_LABELS } from './purchasingDisplay'

interface FormProps {
  onCancel: () => void
  onSaved: () => void
}

function SaveError({ error, failure }: { error: string | null; failure: Error | null }) {
  if (!error && !failure) return null
  return (
    <ErrorText>
      {error ?? failure?.message}
      {!error && failure instanceof ServiceError && failure.code === '40001'
        && ' Cliquez sur « Annuler » puis rouvrez la fiche pour voir la version à jour (votre saisie sera perdue).'}
    </ErrorText>
  )
}

function initial(s: SupplierRow | null): GeneralSupplierInput {
  return {
    id: s?.id ?? null, name: s?.name ?? '', supplierType: s?.supplier_type ?? 'OTHER',
    // Une fiche rendue par la pharmacie peut être « en attente » : l'enregistrer la rend utilisable.
    suspended: s?.status === 'SUSPENDED', statusReason: s?.status_reason ?? '',
    taxId: s?.tax_id ?? '', address: s?.address ?? '', phone: s?.phone ?? '', email: s?.email ?? '',
    contactName: s?.contact_name ?? '', contactPhone: s?.contact_phone ?? '',
    paymentDays: s?.payment_days == null ? '' : String(s.payment_days), notes: s?.notes ?? '',
    expectedUpdatedAt: s?.updated_at ?? null,
  }
}

const DAYS_LABEL = 'Délai de paiement (jours)'

/** Fiche d'un fournisseur hors produits de santé. */
export function GeneralSupplierForm({ supplier, onCancel, onSaved }: FormProps & { supplier: SupplierRow | null }) {
  const save = useSaveSupplier()
  const [v, setV] = useState(() => initial(supplier))
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const busy = save.isPending
  const set = <K extends keyof GeneralSupplierInput>(key: K, value: GeneralSupplierInput[K]) => setV((old) => ({ ...old, [key]: value }))
  return (
    <form noValidate aria-label={supplier ? `Fiche du fournisseur ${supplier.name}` : 'Nouveau fournisseur'}
      className="max-w-3xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
        e.preventDefault()
        if (inFlight.current) return
        const problem = checkSupplier(v)
        setError(problem)
        if (problem) return
        inFlight.current = true
        save.mutateAsync(v).then(onSaved, () => undefined).finally(() => { inFlight.current = false })
      }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Nom du fournisseur" className="sm:col-span-2" value={v.name} maxLength={150} disabled={busy} onChange={(e) => set('name', e.target.value)} />
        <SelectField label="Catégorie" value={v.supplierType} disabled={busy} placeholder="— choisir —"
          options={Object.entries(SUPPLIER_TYPE_LABELS).map(([value, label]) => ({ value, label }))} onChange={(e) => set('supplierType', e.target.value)} />
        <TextField label="IFU (facultatif)" value={v.taxId} maxLength={30} disabled={busy} onChange={(e) => set('taxId', e.target.value)} />
        <TextField label="Téléphone" value={v.phone} maxLength={30} disabled={busy} onChange={(e) => set('phone', e.target.value)} />
        <TextField label="Courriel" type="email" value={v.email} maxLength={150} disabled={busy} onChange={(e) => set('email', e.target.value)} />
        <TextField label="Adresse" className="sm:col-span-3" value={v.address} maxLength={300} disabled={busy} onChange={(e) => set('address', e.target.value)} />
        <TextField label="Personne à contacter" value={v.contactName} maxLength={150} disabled={busy} onChange={(e) => set('contactName', e.target.value)} />
        <TextField label="Son téléphone" value={v.contactPhone} maxLength={30} disabled={busy} onChange={(e) => set('contactPhone', e.target.value)} />
        <TextField label={DAYS_LABEL} inputMode="numeric" value={v.paymentDays} disabled={busy} placeholder="ex. 30 ; 0 = comptant"
          onChange={(e) => set('paymentDays', numberInput(e.target.value))} />
      </div>
      <TextAreaField label="Notes" rows={2} maxLength={500} value={v.notes} disabled={busy} onChange={(e) => set('notes', e.target.value)} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.suspended} disabled={busy} onChange={(e) => set('suspended', e.target.checked)} />
        Suspendre ce fournisseur (plus aucune commande possible)
      </label>
      {v.suspended && (
        <TextField label="Motif de la suspension" value={v.statusReason} maxLength={300} disabled={busy} onChange={(e) => set('statusReason', e.target.value)} />
      )}
      <SaveError error={error} failure={save.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}

/** Fournisseur de la pharmacie : les achats n'en règlent que le délai de paiement. */
export function PaymentDaysForm({ supplier, onCancel, onSaved }: FormProps & { supplier: SupplierRow }) {
  const save = useSetPaymentDays()
  const [days, setDays] = useState(supplier.payment_days == null ? '' : String(supplier.payment_days))
  const [version] = useState(supplier.updated_at)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  return (
    <form noValidate aria-label={`Délai de paiement de ${supplier.name}`} className="max-w-xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      const problem = checkPaymentDays(days)
      setError(problem)
      if (problem) return
      inFlight.current = true
      save.mutateAsync({ supplierId: supplier.id, paymentDays: days, expectedUpdatedAt: version }).then(onSaved, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">
        <strong>{supplier.name}</strong> livre des produits de santé : sa fiche et son agrément sont tenus par le pharmacien. Vous réglez ici son délai de paiement.
      </p>
      <TextField label={DAYS_LABEL} inputMode="numeric" value={days} disabled={save.isPending} placeholder="ex. 30 ; 0 = comptant ; vide = non convenu"
        onChange={(e) => setDays(numberInput(e.target.value))} />
      <SaveError error={error} failure={save.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
