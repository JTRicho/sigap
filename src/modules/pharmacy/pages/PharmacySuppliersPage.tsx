import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { SupplierApprovalsNotice } from '../components/SupplierApprovalsNotice'
import { SupplierForm } from '../components/SupplierForm'
import { checkApproval } from '../components/pharmacyChecks'
import { canDeliver, SUPPLIER_STATUS_LABELS, SUPPLIER_TYPE_LABELS } from '../components/pharmacyDisplay'
import {
  useAddHealthSupplier, useApproveSupplier, useDecideSupplier, usePurchasingSuppliers, useSuppliers, useSuspendSupplier,
} from '../hooks/usePharmacy'
import type { SupplierRow, SupplierWithApprovers } from '../types'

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
      <p className="text-xs text-slate-600">Il passe dans vos fournisseurs « à agréer » : sa fiche s’ouvre pour noter son justificatif. Le médecin-chef l’agréera, puis le directeur. C’est ensuite vous qui tenez sa fiche : les achats ne pourront plus changer que son délai de paiement.</p>
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={add.isPending}>{add.isPending ? 'Enregistrement…' : 'Ajouter à mes fournisseurs'}</Button>
        {!add.isPending && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}

function conflictHint(error: unknown): string {
  return error instanceof ServiceError && error.code === '40001' ? ' Cliquez sur « Annuler » puis rouvrez le fournisseur.' : ''
}

/** Premier accord : le médecin-chef note le numéro d'agrément et sa date de fin. */
function ApproveForm({ supplier: s, onDone }: { supplier: SupplierWithApprovers; onDone: () => void }) {
  const approve = useApproveSupplier()
  // Repris de la proposition du pharmacien (ou de l'agrément en cours, pour un renouvellement).
  const [reference, setReference] = useState(s.authorization_reference ?? '')
  const [expiresOn, setExpiresOn] = useState(s.authorization_expires_on ?? '')
  const [error, setError] = useState<string | null>(null)
  // Version figée à l'ouverture : un changement entre-temps est signalé, jamais écrasé.
  const [expectedUpdatedAt] = useState(s.updated_at)
  const busy = approve.isPending
  const renewal = s.status === 'APPROVED'
  return (
    <form noValidate aria-label={`Agréer le fournisseur ${s.name}`} className="space-y-2 rounded-sm border border-slate-200 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        const problem = checkApproval(reference, expiresOn, todayIso())
        setError(problem)
        if (!problem) approve.mutateAsync({ id: s.id, reference, expiresOn, expectedUpdatedAt }).then(onDone, () => undefined)
      }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <TextField label="N° d’agrément ou d’autorisation" value={reference} maxLength={100} disabled={busy}
          onChange={(e) => setReference(e.target.value)} />
        <TextField label="Agrément valable jusqu’au" type="date" value={expiresOn} disabled={busy}
          onChange={(e) => setExpiresOn(e.target.value)} />
      </div>
      <p className="text-xs text-slate-600">
        {renewal ? 'Le renouvellement remplace l’agrément en cours : le fournisseur ne livre plus jusqu’à l’accord de la direction. '
          : 'Le fournisseur pourra livrer après l’accord de la direction. '}
        Agréer engage votre nom.
      </p>
      {(error ?? approve.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{error ?? approve.error?.message}{!error && conflictHint(approve.error)}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : renewal ? 'Renouveler l’agrément' : 'Agréer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}

/** Second accord : le directeur confirme, ou renvoie le dossier avec un motif. */
function DecideForm({ supplier: s, onDone }: { supplier: SupplierWithApprovers; onDone: () => void }) {
  const decide = useDecideSupplier()
  const [returning, setReturning] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expectedUpdatedAt] = useState(s.updated_at)
  const busy = decide.isPending
  const send = (confirm: boolean) => {
    if (busy) return
    if (!confirm && !reason.trim()) return setError('Indiquez pourquoi vous renvoyez le dossier.')
    setError(null)
    decide.mutateAsync({ id: s.id, confirm, reason, expectedUpdatedAt }).then(onDone, () => undefined)
  }
  return (
    <div role="group" aria-label={`Second accord pour ${s.name}`} className="space-y-2 rounded-sm border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm">
        <strong>{s.name}</strong> ({SUPPLIER_TYPE_LABELS[s.supplier_type] ?? s.supplier_type}
        {s.tax_id ? `, IFU ${s.tax_id}` : ', IFU non renseigné'}{s.address ? `, ${s.address}` : ''}).
      </p>
      <p className="text-sm">
        Agrément n° <strong>{s.authorization_reference}</strong>, valable jusqu’au {formatDate(s.authorization_expires_on ?? '')},
        donné par {s.first_approver_name ?? 'le médecin-chef'}.
      </p>
      {returning && (
        <TextField label="Motif du renvoi" value={reason} maxLength={270} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      )}
      {(error ?? decide.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{error ?? decide.error?.message}{!error && conflictHint(decide.error)}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {!returning ? (
          <>
            <Button variant="module" disabled={busy} onClick={() => send(true)}>{busy ? 'Enregistrement…' : 'Donner mon accord'}</Button>
            {!busy && <Button variant="outline" onClick={() => setReturning(true)}>Renvoyer le dossier</Button>}
          </>
        ) : (
          <Button variant="module" disabled={busy} onClick={() => send(false)}>{busy ? 'Enregistrement…' : 'Renvoyer au médecin-chef'}</Button>
        )}
        {!busy && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </div>
  )
}

/** Suspension par le médecin-chef ou le directeur (le pharmacien suspend depuis la fiche). */
function SuspendForm({ supplier: s, onDone }: { supplier: SupplierWithApprovers; onDone: () => void }) {
  const suspend = useSuspendSupplier()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expectedUpdatedAt] = useState(s.updated_at)
  const busy = suspend.isPending
  return (
    <form noValidate aria-label={`Suspendre le fournisseur ${s.name}`} className="space-y-2 rounded-sm border border-slate-200 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        if (!reason.trim()) return setError('Indiquez pourquoi ce fournisseur est suspendu.')
        setError(null)
        suspend.mutateAsync({ id: s.id, reason, expectedUpdatedAt }).then(onDone, () => undefined)
      }}>
      <TextField label="Motif de la suspension" value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-slate-600">Il ne livre plus. Pour reprendre, le pharmacien lève la suspension, puis l’agrément est redonné (médecin-chef, puis directeur).</p>
      {(error ?? suspend.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{error ?? suspend.error?.message}{!error && conflictHint(suspend.error)}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Suspendre'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}

function StatusCell({ supplier: s, today }: { supplier: SupplierWithApprovers; today: string }) {
  const expired = s.status === 'APPROVED' && !!s.authorization_expires_on && s.authorization_expires_on < today
  const tone = s.status === 'SUSPENDED' ? 'red' : 'amber'
  return (
    <>
      {canDeliver(s, today) ? <Badge tone="green">Agréé</Badge>
        : expired ? <Badge tone="red">Agrément expiré</Badge>
        : <Badge tone={tone}>{SUPPLIER_STATUS_LABELS[s.status] ?? s.status}</Badge>}
      {!canDeliver(s, today) && <div className="text-xs text-slate-600">ne peut pas livrer</div>}
      {s.status_reason && (s.status === 'SUSPENDED' || s.status === 'PENDING') && <div className="text-xs text-slate-600">{s.status_reason}</div>}
    </>
  )
}

function ApprovalCell({ supplier: s }: { supplier: SupplierWithApprovers }) {
  const proposed = s.status === 'PENDING' || s.status === 'SUSPENDED'
  return (
    <>
      {s.authorization_reference ?? '—'}
      {proposed && s.authorization_reference && <span className="text-xs text-slate-600"> (proposé)</span>}
      {s.authorization_expires_on && <div className="text-xs text-slate-600">valable jusqu’au {formatDate(s.authorization_expires_on)}</div>}
      {s.first_approved_at && (
        <div className="text-xs text-slate-600">Accord du médecin-chef : {s.first_approver_name ?? '—'}, le {formatTimestampDate(s.first_approved_at)}</div>
      )}
      {s.approved_at && (
        <div className="text-xs text-slate-600">Accord de la direction : {s.approver_name ?? '—'}, le {formatTimestampDate(s.approved_at)}</div>
      )}
    </>
  )
}

type Action = { id: string; kind: 'edit' | 'approve' | 'decide' | 'suspend' }

/**
 * Fournisseurs de la pharmacie. Le pharmacien tient les fiches ; le médecin-chef agrée (premier accord) ;
 * le directeur confirme (second accord) ou renvoie. Jamais la même personne pour les deux accords.
 */
export function PharmacySuppliersPage() {
  const suppliers = useSuppliers()
  const { user } = useAuth()
  const me = user?.userId ?? ''
  const canEdit = useCan('pharmacy.manage_catalog')
  const canApprove = useCan('pharmacy.supplier_approve')
  const canConfirm = useCan('pharmacy.supplier_confirm')
  const [editing, setEditing] = useState<'new' | 'known' | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  // Fiche tout juste reprise des achats : pas encore dans la liste relue.
  const [added, setAdded] = useState<SupplierRow | null>(null)
  const today = todayIso()
  const busy = editing !== null || action !== null
  const editedSupplier = action?.kind === 'edit'
    ? suppliers.data?.find((s) => s.id === action.id) ?? (added?.id === action.id ? added : null)
    : null

  const mayApprove = (s: SupplierWithApprovers) => canApprove && s.status !== 'SUSPENDED'
  const mayDecide = (s: SupplierWithApprovers) => canConfirm && s.status === 'TO_CONFIRM' && s.first_approved_by !== me

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : fournisseurs">
      <PharmacyNav />
      <SupplierApprovalsNotice />
      <div className="space-y-4">
        {canEdit && !busy && (
          <div className="flex flex-wrap gap-2">
            <Button variant="module" icon="plus" onClick={() => setEditing('new')}>Nouveau fournisseur</Button>
            <Button variant="outline" onClick={() => setEditing('known')}>Reprendre un fournisseur des achats</Button>
          </div>
        )}
        {canEdit && editing === 'known' && (
          <AddKnownSupplier onCancel={() => setEditing(null)}
            onAdded={(s) => { setAdded(s); setEditing(null); setAction({ id: s.id, kind: 'edit' }) }} />
        )}
        {canEdit && editing === 'new' && (
          <SupplierForm key="new" supplier={null} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />
        )}
        {canEdit && action?.kind === 'edit' && (
          <SupplierForm key={action.id} supplier={editedSupplier} onCancel={() => setAction(null)} onSaved={() => setAction(null)} />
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
                const open = action?.id === s.id && action.kind !== 'edit' ? action.kind : null
                return (
                  <tr key={s.id} className="align-top">
                    <td className="py-1.5 pr-3 font-medium">{s.name}</td>
                    <td className="py-1.5 pr-3">{SUPPLIER_TYPE_LABELS[s.supplier_type] ?? s.supplier_type}</td>
                    <td className="py-1.5 pr-3"><ApprovalCell supplier={s} /></td>
                    <td className="py-1.5 pr-3">
                      <StatusCell supplier={s} today={today} />
                      {open === 'approve' && <div className="mt-2"><ApproveForm supplier={s} onDone={() => setAction(null)} /></div>}
                      {open === 'decide' && <div className="mt-2"><DecideForm supplier={s} onDone={() => setAction(null)} /></div>}
                      {open === 'suspend' && <div className="mt-2"><SuspendForm supplier={s} onDone={() => setAction(null)} /></div>}
                    </td>
                    <td className="py-1.5 pr-3">{[s.contact_name, s.contact_phone ?? s.phone].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="py-1.5 text-right">
                      {!busy && (
                        <div className="flex flex-col items-end gap-1">
                          {canEdit && (
                            <Button variant="outline" aria-label={`Modifier le fournisseur ${s.name}`} onClick={() => setAction({ id: s.id, kind: 'edit' })}>Modifier</Button>
                          )}
                          {mayApprove(s) && (
                            <Button variant="outline" aria-label={`${s.status === 'APPROVED' ? 'Renouveler l’agrément de' : 'Agréer'} ${s.name}`}
                              onClick={() => setAction({ id: s.id, kind: 'approve' })}>
                              {s.status === 'APPROVED' ? 'Renouveler' : s.status === 'TO_CONFIRM' ? 'Corriger l’agrément' : 'Agréer'}
                            </Button>
                          )}
                          {mayDecide(s) && (
                            <Button variant="module" aria-label={`Second accord pour ${s.name}`} onClick={() => setAction({ id: s.id, kind: 'decide' })}>Second accord</Button>
                          )}
                          {canConfirm && s.status === 'TO_CONFIRM' && s.first_approved_by === me && (
                            <span className="text-xs text-slate-600">Vous avez donné le premier accord : le second vient d’une autre personne.</span>
                          )}
                          {!canEdit && (canApprove || canConfirm) && s.status === 'SUSPENDED' && (
                            <span className="text-xs text-slate-600">Seul le pharmacien peut lever la suspension ; l’agrément sera ensuite à redonner.</span>
                          )}
                          {!canEdit && (canApprove || canConfirm) && s.status !== 'SUSPENDED' && (
                            <Button variant="outline" aria-label={`Suspendre ${s.name}`} onClick={() => setAction({ id: s.id, kind: 'suspend' })}>Suspendre</Button>
                          )}
                        </div>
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
