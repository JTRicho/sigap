import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText, PurchasingPage } from '../components/Parts'
import { fold } from '../components/purchasingChecks'
import { SUPPLIER_TYPE_LABELS, paymentDaysLabel } from '../components/purchasingDisplay'
import { GeneralSupplierForm, PaymentDaysForm } from '../components/SupplierForms'
import { useSuppliers } from '../hooks/usePurchasing'
import type { SupplierRow } from '../types'

function StatusCell({ supplier: s, today }: { supplier: SupplierRow; today: string }) {
  if (s.status === 'SUSPENDED') {
    return <><Badge tone="red">Suspendu</Badge>{s.status_reason && <div className="text-xs text-slate-600">{s.status_reason}</div>}</>
  }
  if (!s.supplies_health_products) return <Badge tone="green">Actif</Badge>
  if (s.status === 'TO_CONFIRM') return <Badge tone="amber">Agrément en attente de la direction</Badge>
  if (s.status !== 'APPROVED') return <Badge tone="amber">À agréer (médecin-chef, puis direction)</Badge>
  if (s.authorization_expires_on && s.authorization_expires_on < today) {
    return <><Badge tone="red">Agrément expiré</Badge><div className="text-xs text-slate-600">depuis le {formatDate(s.authorization_expires_on)}</div></>
  }
  return <Badge tone="green">Agréé</Badge>
}

/** Tous les fournisseurs de la clinique ; le responsable des achats tient ceux hors produits de santé. */
export function PurchaseSuppliersPage() {
  const suppliers = useSuppliers()
  const canEdit = useCan('purchasing.manage_suppliers')
  const [search, setSearch] = useState('')
  // La fiche ouverte est celle du moment du clic : une relecture de la liste ne change pas la saisie.
  const [editing, setEditing] = useState<SupplierRow | 'new' | null>(null)
  const today = todayIso()
  const q = fold(search.trim())
  const rows = (suppliers.data ?? []).filter((s) => !q || fold(`${s.name} ${s.contact_name ?? ''} ${s.phone ?? ''} ${s.tax_id ?? ''}`).includes(q))
  const stop = () => setEditing(null)

  return (
    <PurchasingPage title="Achats : fournisseurs">
      <div className="space-y-4">
        {canEdit && editing !== null && (editing !== 'new' && editing.supplies_health_products
          ? <PaymentDaysForm key={editing.id} supplier={editing} onCancel={stop} onSaved={stop} />
          : <GeneralSupplierForm key={editing === 'new' ? 'new' : editing.id} supplier={editing === 'new' ? null : editing} onCancel={stop} onSaved={stop} />)}
        <div className="flex flex-wrap items-end gap-3">
          {canEdit && editing === null && <Button variant="module" icon="plus" onClick={() => setEditing('new')}>Nouveau fournisseur</Button>}
          <TextField label="Chercher un fournisseur" type="search" className="w-72" value={search} placeholder="nom, contact, téléphone, IFU"
            onChange={(e) => setSearch(e.target.value)} />
        </div>
        {suppliers.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : suppliers.isError ? (
          <ErrorText>{suppliers.error.message}</ErrorText>
        ) : rows.length === 0 ? (
          <p className="text-slate-600">{q ? 'Aucun fournisseur trouvé.' : 'Aucun fournisseur pour l’instant.'}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-medium">Fournisseur</th>
                <th className="py-2 pr-3 font-medium">Livre</th>
                <th className="py-2 pr-3 font-medium">Contact</th>
                <th className="py-2 pr-3 font-medium">Paiement</th>
                <th className="py-2 pr-3 font-medium">État</th>
                <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3 font-medium">
                    {s.name}
                    <div className="text-xs font-normal text-slate-600">{SUPPLIER_TYPE_LABELS[s.supplier_type] ?? s.supplier_type}{s.tax_id && `, IFU ${s.tax_id}`}</div>
                  </td>
                  <td className="py-1.5 pr-3">{s.supplies_health_products ? 'Produits de santé' : 'Autres achats'}</td>
                  <td className="py-1.5 pr-3">{[s.contact_name, s.contact_phone ?? s.phone].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="py-1.5 pr-3">{paymentDaysLabel(s.payment_days)}</td>
                  <td className="py-1.5 pr-3"><StatusCell supplier={s} today={today} /></td>
                  <td className="py-1.5 text-right">
                    {canEdit && editing === null && (
                      <Button variant="outline" aria-label={`${s.supplies_health_products ? 'Délai de paiement de' : 'Modifier'} ${s.name}`} onClick={() => setEditing(s)}>
                        {s.supplies_health_products ? 'Délai' : 'Modifier'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </PurchasingPage>
  )
}
