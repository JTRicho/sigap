import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { SupplierForm } from '../components/SupplierForm'
import { canDeliver, SUPPLIER_STATUS_LABELS, SUPPLIER_TYPE_LABELS } from '../components/pharmacyDisplay'
import { useAddHealthSupplier, usePurchasingSuppliers, useSuppliers } from '../hooks/usePharmacy'
import type { SupplierRow } from '../types'

/** Fournisseur déjà connu des achats : on l'ajoute au lieu de le créer une seconde fois. */
function AddKnownSupplier({ onAdded, onCancel }: { onAdded: (supplier: SupplierRow) => void; onCancel: () => void }) {
  const known = usePurchasingSuppliers(true)
  const add = useAddHealthSupplier()
  const [id, setId] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (known.isPending) return <p className="text-slate-600">Chargement…</p>
  const message = known.error?.message ?? error ?? add.error?.message
  return (
    <form noValidate aria-label="Reprendre un fournisseur des achats" className="max-w-xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
      e.preventDefault()
      if (add.isPending) return
      if (!id) return setError('Choisissez le fournisseur.')
      setError(null)
      add.mutateAsync(id).then(onAdded, () => undefined)
    }}>
      <SelectField label="Fournisseur connu des achats" value={id} disabled={add.isPending}
        placeholder={known.data?.length === 0 ? '— aucun fournisseur à reprendre —' : '— choisir —'}
        options={(known.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setId(e.target.value)} />
      <p className="text-xs text-slate-600">Il passe dans vos fournisseurs « à agréer » : sa fiche s’ouvre pour noter son agrément. C’est ensuite vous qui la tenez : les achats ne pourront plus changer que son délai de paiement.</p>
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={add.isPending}>{add.isPending ? 'Enregistrement…' : 'Ajouter à mes fournisseurs'}</Button>
        {!add.isPending && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}

/** Fournisseurs de la pharmacie, avec leur agrément ; création et modification par le pharmacien. */
export function PharmacySuppliersPage() {
  const suppliers = useSuppliers()
  const canEdit = useCan('pharmacy.manage_catalog')
  const [editing, setEditing] = useState<string | 'new' | 'known' | null>(null)
  // Fiche tout juste reprise des achats : pas encore dans la liste relue.
  const [added, setAdded] = useState<SupplierRow | null>(null)
  const today = todayIso()
  const editedSupplier = suppliers.data?.find((s) => s.id === editing) ?? (added?.id === editing ? added : null)

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : fournisseurs">
      <PharmacyNav />
      <div className="space-y-4">
        {canEdit && editing === null && (
          <div className="flex flex-wrap gap-2">
            <Button variant="module" icon="plus" onClick={() => setEditing('new')}>Nouveau fournisseur</Button>
            <Button variant="outline" onClick={() => setEditing('known')}>Reprendre un fournisseur des achats</Button>
          </div>
        )}
        {canEdit && editing === 'known' && (
          <AddKnownSupplier onCancel={() => setEditing(null)} onAdded={(s) => { setAdded(s); setEditing(s.id) }} />
        )}
        {canEdit && editing !== null && editing !== 'known' && (
          <SupplierForm key={editing} supplier={editing === 'new' ? null : editedSupplier}
            onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />
        )}
        {suppliers.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : suppliers.isError ? (
          <p role="alert" className="text-red-800">{suppliers.error.message}</p>
        ) : suppliers.data.length === 0 ? (
          <p className="text-slate-600">Aucun fournisseur pour l’instant.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-1 pr-3 font-medium">Fournisseur</th>
                <th className="py-1 pr-3 font-medium">Catégorie</th>
                <th className="py-1 pr-3 font-medium">Agrément</th>
                <th className="py-1 pr-3 font-medium">Statut</th>
                <th className="py-1 pr-3 font-medium">Contact</th>
                <th className="py-1 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.data.map((s) => {
                const expired = s.status === 'APPROVED' && !!s.authorization_expires_on && s.authorization_expires_on < today
                return (
                  <tr key={s.id} className="align-top">
                    <td className="py-1.5 pr-3 font-medium">{s.name}</td>
                    <td className="py-1.5 pr-3">{SUPPLIER_TYPE_LABELS[s.supplier_type] ?? s.supplier_type}</td>
                    <td className="py-1.5 pr-3">
                      {s.authorization_reference ?? '—'}
                      {s.authorization_expires_on && <div className="text-xs text-slate-600">valable jusqu’au {formatDate(s.authorization_expires_on)}</div>}
                    </td>
                    <td className="py-1.5 pr-3">
                      {canDeliver(s, today) ? <Badge tone="green">Agréé</Badge>
                        : expired ? <Badge tone="red">Agrément expiré</Badge>
                        : <Badge tone={s.status === 'SUSPENDED' ? 'red' : 'amber'}>{SUPPLIER_STATUS_LABELS[s.status] ?? s.status}</Badge>}
                      {!canDeliver(s, today) && <div className="text-xs text-slate-600">ne peut pas livrer</div>}
                      {s.status === 'SUSPENDED' && s.status_reason && <div className="text-xs text-slate-600">{s.status_reason}</div>}
                    </td>
                    <td className="py-1.5 pr-3">{[s.contact_name, s.contact_phone ?? s.phone].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="py-1.5 text-right">
                      {canEdit && editing === null && (
                        <Button variant="outline" aria-label={`Modifier le fournisseur ${s.name}`} onClick={() => setEditing(s.id)}>Modifier</Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
