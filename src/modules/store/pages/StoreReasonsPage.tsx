import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { REASON_GROUPS, REASON_TYPES, typeInfo } from '../components/reasons'
import { SettingsPage } from '../components/SettingsParts'
import { useReasons, useSaveReason, useSetReasonActive } from '../hooks/useStoreSettings'
import type { ReasonRow, ReasonType } from '../types'

const CHECK = 'flex items-start gap-2 text-sm'

function ReasonEdit({ row, onDone }: { row: ReasonRow | null; onDone: () => void }) {
  const save = useSaveReason()
  const [expectedUpdatedAt] = useState(row?.updated_at ?? null)
  const [type, setType] = useState<ReasonType | ''>(row?.movement_type ?? '')
  const [name, setName] = useState(row?.name ?? '')
  const [description, setDescription] = useState(row?.description ?? '')
  const [needsNote, setNeedsNote] = useState(row?.requires_note ?? false)
  const [first, setFirst] = useState(row?.is_default ?? false)
  const [error, setError] = useState<string | null>(null)
  const info = type ? typeInfo(type) : undefined
  const busy = save.isPending
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={row ? 'Modifier le motif' : 'Nouveau motif'} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !type ? 'Choisissez le type de mouvement.' : !name.trim() ? 'Donnez un nom à ce motif.' : null
      setError(problem)
      if (!problem && type) save.mutate({ id: row?.id ?? null, type, name, description, requiresNote: !!info?.sensitive || needsNote, isDefault: first, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      {row ? <p className="text-sm">Type de mouvement : <strong>{info?.label}</strong></p> : (
        <SelectField label="Type de mouvement" data-autofocus="" value={type} disabled={busy} placeholder="— choisir —"
          options={REASON_TYPES.filter((t) => !t.automatic).map((t) => ({ value: t.type, label: `${t.group} : ${t.label}` }))} onChange={(e) => setType(e.target.value as ReasonType | '')} />
      )}
      <TextField label="Nom" value={name} maxLength={80} disabled={busy} placeholder="ex. vol constaté" onChange={(e) => setName(e.target.value)} />
      <TextField label="Description (facult.)" value={description} maxLength={300} disabled={busy} placeholder="ex. quand choisir ce motif" onChange={(e) => setDescription(e.target.value)} />
      {!info?.automatic && (
        <>
          <label className={CHECK}><input type="checkbox" className="mt-0.5" checked={!!info?.sensitive || needsNote} disabled={busy || !!info?.sensitive} onChange={(e) => setNeedsNote(e.target.checked)} />
            Exiger une explication{info?.sensitive && ' (toujours, pour ce type de mouvement)'}</label>
          <label className={CHECK}><input type="checkbox" className="mt-0.5" checked={first} disabled={busy || !!row?.is_default || row?.is_active === false} onChange={(e) => setFirst(e.target.checked)} />
            Le proposer en premier{row?.is_default ? ' (pour en changer, ouvrez celui qui le remplacera)' : ', à la place de l’actuel'}</label>
        </>
      )}
      {row && <p className="text-xs text-slate-600">Les mouvements déjà enregistrés gardent l’ancien nom.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function ReasonLine({ row: r, editable, onEdit }: { row: ReasonRow; editable: boolean; onEdit: () => void }) {
  const setActive = useSetReasonActive()
  const [closing, setClosing] = useState(false)
  const info = typeInfo(r.movement_type)
  const change = (active: boolean, reason: string) => setActive.mutateAsync({ id: r.id, active, reason, expectedUpdatedAt: r.updated_at })
  return (
    <tr className="align-top">
      <td className="py-2 pr-3"><span className="font-medium">{r.name}</span>{r.description && <div className="text-xs text-slate-600">{r.description}</div>}</td>
      <td className="py-2 pr-3">{info?.label}</td>
      <td className="py-2 pr-3">{info?.automatic ? '—' : r.requires_note ? 'obligatoire' : 'facultative'}</td>
      <td className="py-2 pr-3">{!r.is_active ? <Badge tone="slate">Désactivé</Badge> : info?.automatic ? <Badge tone="slate">Posé par SIGAP</Badge> : r.is_default ? <Badge tone="green">Proposé en premier</Badge> : <Badge tone="green">En service</Badge>}</td>
      {editable && (
        <td className="space-y-2 py-2">
          {closing ? (
            <ReasonForm title={`Désactiver ${r.name}`} label="Pourquoi le désactiver" placeholder="ex. fait double emploi" submitLabel="Désactiver" missing="Indiquez pourquoi ce motif est désactivé."
              warning="Il ne sera plus proposé. Les mouvements qui le portent le gardent." onDone={() => { setClosing(false); setActive.reset() }}
              action={{ mutateAsync: (reason) => change(false, reason), isPending: setActive.isPending, error: setActive.error }} />
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" icon="edit" aria-label={`Modifier ${r.name}, ${info?.label}`} onClick={onEdit}>{info?.automatic ? 'Renommer' : 'Modifier'}</Button>
              {!r.is_active ? <Button variant="outline" aria-label={`Réactiver ${r.name}, ${info?.label}`} disabled={setActive.isPending} onClick={() => { change(true, '').catch(() => undefined) }}>Réactiver</Button>
                : r.is_default ? !info?.automatic && <span className="self-center text-xs text-slate-600">Pour le désactiver, proposez-en d’abord un autre en premier.</span> : <Button variant="outline" aria-label={`Désactiver ${r.name}, ${info?.label}`} onClick={() => { setActive.reset(); setClosing(true) }}>Désactiver…</Button>}
            </div>
          )}
          {!closing && setActive.error && <ErrorText>{setActive.error.message}</ErrorText>}
        </td>
      )}
    </tr>
  )
}

function ReasonList({ reasons, editable }: { reasons: ReasonRow[]; editable: boolean }) {
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [status, setStatus] = useState('')
  const [form, setForm] = useState<{ row: ReasonRow | null } | null>(null)
  const q = fold(search.trim())
  const shown = reasons.filter((r) => (!q || fold(`${r.name} ${r.description ?? ''} ${typeInfo(r.movement_type)?.label ?? ''}`).includes(q))
    && (!group || typeInfo(r.movement_type)?.group === group) && (!status || r.is_active === (status === 'on')))
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher un motif" type="search" className="w-64" value={search} onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Famille" className="w-44" value={group} placeholder="Toutes" options={REASON_GROUPS.map((g) => ({ value: g, label: g }))} onChange={(e) => setGroup(e.target.value)} />
        <SelectField label="État" className="w-44" value={status} placeholder="Tous" options={[{ value: 'on', label: 'En service' }, { value: 'off', label: 'Désactivés' }]} onChange={(e) => setStatus(e.target.value)} />
        {editable && <Button variant="module" icon="plus" onClick={() => setForm({ row: null })}>Nouveau motif</Button>}
      </div>
      {shown.length === 0 && <p className="text-sm text-slate-600">{reasons.length === 0 ? 'Aucun motif pour l’instant.' : 'Aucun motif ne correspond.'}</p>}
      {REASON_GROUPS.map((g) => {
        const rows = REASON_TYPES.filter((t) => t.group === g).flatMap((t) => shown.filter((r) => r.movement_type === t.type))
        return rows.length > 0 && (
          <section key={g} aria-label={g} className="space-y-1">
            <h2 className="font-semibold text-(--mod)">{g}</h2>
            <table className="w-full max-w-5xl table-fixed text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
                <th className="w-[27%] py-1 pr-3 font-medium">Motif</th><th className="w-[19%] py-1 pr-3 font-medium">Type de mouvement</th><th className="w-[12%] py-1 pr-3 font-medium">Explication</th><th className="w-[16%] py-1 pr-3 font-medium">État</th>
                {editable && <th className="py-1 font-medium">Actions</th>}
              </tr></thead>
              <tbody className="divide-y divide-slate-100">{rows.map((r) => <ReasonLine key={r.id} row={r} editable={editable} onEdit={() => setForm({ row: r })} />)}</tbody>
            </table>
          </section>
        )
      })}
      {form && <Dialog color="store" title={form.row ? `Modifier « ${form.row.name} »` : 'Nouveau motif'} onClose={() => setForm(null)}><ReasonEdit row={form.row} onDone={() => setForm(null)} /></Dialog>}
    </>
  )
}

/** Motifs des mouvements du magasin, rattachés à un type de mouvement. */
export function StoreReasonsPage() {
  const reasons = useReasons()
  const editable = useCan('store.manage_settings')
  return (
    <SettingsPage title="motifs des mouvements">
      <div className="space-y-5">
        <p className="max-w-4xl text-sm text-slate-700">
          Chaque mouvement du magasin porte un motif. Les livraisons, les remises, les envois et le rangement prennent le leur d’eux-mêmes. Une explication est toujours exigée pour ce qui sort sans être remis à un service (sauf un lot périmé), et pour un blocage ou une quarantaine. Les motifs de correction viendront avec les inventaires.
        </p>
        <Loaded query={reasons}>{(rows) => <ReasonList reasons={rows} editable={editable} />}</Loaded>
      </div>
    </SettingsPage>
  )
}
