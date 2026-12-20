import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { SupplierForm } from '../components/SupplierForm'
import { SUPPLIER_STATUS_LABELS, SUPPLIER_TYPE_LABELS } from '../components/pharmacyDisplay'
import { useSuppliers } from '../hooks/usePharmacy'
import type { SupplierRow } from '../types'

/** Peut-il livrer aujourd'hui ? Agréé ET justificatif encore valable. */
function canDeliver(s: SupplierRow, today: string): boolean {
  return s.status === 'APPROVED' && !!s.authorization_expires_on && s.authorization_expires_on >= today
}

/** Fournisseurs de la pharmacie, avec leur agrément ; création et modification par le pharmacien. */
export function PharmacySuppliersPage() {
  const suppliers = useSuppliers()
  const canEdit = useCan('pharmacy.manage_catalog')
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const today = todayIso()
  const editedSupplier = suppliers.data?.find((s) => s.id === editing) ?? null

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : fournisseurs">
      <PharmacyNav />
      <div className="space-y-4">
        {canEdit && editing === null && (
          <Button variant="module" icon="plus" onClick={() => setEditing('new')}>Nouveau fournisseur</Button>
        )}
        {canEdit && editing !== null && (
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
