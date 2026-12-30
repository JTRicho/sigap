import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { SettingsPage } from '../components/SettingsParts'
import { SERVICE_TYPES, SUPPORT_TYPES } from '../components/storeDisplay'
import { useDestinations, usePeople, useSaveDestination, useSetDestinationActive } from '../hooks/useStoreSettings'
import type { DestinationRow } from '../types'

function DestinationForm({ destination: d, facilityId, admin, onDone }: { destination: DestinationRow | null; facilityId: string; admin: boolean; onDone: () => void }) {
  const save = useSaveDestination()
  const people = usePeople()
  const [expectedUpdatedAt] = useState(d?.updated_at ?? null)
  const [v, setV] = useState({ code: d?.code ?? '', name: d?.name ?? '', serviceType: d?.service_type ?? '', description: d?.description ?? '', managerId: d?.manager_id ?? '' })
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }))
  const busy = save.isPending
  const message = error ?? save.error?.message
  const known = people.data ?? []
  return (
    <form noValidate aria-label={d ? 'Modifier la destination' : 'Nouvelle destination'} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !v.name.trim() ? 'Donnez une désignation à cette destination.' : !v.serviceType ? 'Choisissez le type.'
        : v.code.trim() && !/^[A-Z0-9][A-Z0-9_-]*$/.test(v.code.trim()) ? 'Code : lettres sans accent, chiffres et tirets seulement.' : null
      setError(problem)
      if (!problem) save.mutate({ ...v, facilityId, id: d?.id ?? null, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Désignation" className="sm:col-span-2" data-autofocus="" value={v.name} maxLength={200} disabled={busy} placeholder="ex. Service informatique" onChange={(e) => set({ name: e.target.value })} />
        <TextField label={d ? 'Code' : 'Code (vide : donné par SIGAP)'} value={v.code} maxLength={30} disabled={busy} placeholder="ex. INFO" onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
        <SelectField label="Type" value={v.serviceType} disabled={busy} placeholder="— choisir —"
          options={Object.entries(SERVICE_TYPES).filter(([type]) => type === d?.service_type || (admin ? type !== 'PHARMACY' : SUPPORT_TYPES.includes(type))).map(([value, label]) => ({ value, label }))}
          onChange={(e) => set({ serviceType: e.target.value })} />
        <SelectField label="Responsable (facult.)" className="sm:col-span-2" value={v.managerId} disabled={busy} placeholder={people.isPending ? 'Chargement…' : 'aucun'}
          options={[...(d?.manager_id && !known.some((p) => p.id === d.manager_id) ? [{ id: d.manager_id, display_name: d.manager_name ?? '—' }] : []), ...known].map((p) => ({ value: p.id, label: p.display_name }))}
          onChange={(e) => set({ managerId: e.target.value })} />
        <TextField label="Description (facult.)" className="sm:col-span-2" value={v.description} maxLength={300} disabled={busy} onChange={(e) => set({ description: e.target.value })} />
      </div>
      {people.isError && <ErrorText>{people.error.message}</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Row({ destination: d, editable, onEdit }: { destination: DestinationRow; editable: boolean; onEdit: () => void }) {
  const setActive = useSetDestinationActive()
  const [closing, setClosing] = useState(false)
  const change = (active: boolean, reason: string) => setActive.mutateAsync({ id: d.id, active, reason, expectedUpdatedAt: d.updated_at })
  return (
    <tr className="align-top">
      <td className="py-2 pr-3 font-mono text-xs">{d.code}</td>
      <td className="py-2 pr-3"><span className="font-medium">{d.name}</span>{d.description && <div className="text-xs text-slate-600">{d.description}</div>}</td>
      <td className="py-2 pr-3">{SERVICE_TYPES[d.service_type] ?? d.service_type}</td>
      <td className="py-2 pr-3">{d.manager_name ?? '—'}</td>
      <td className="py-2 pr-3">{d.store_destination ? <Badge tone="green">Ouverte</Badge> : <Badge tone="slate">Désactivée</Badge>}</td>
      <td className="space-y-2 py-2">
        {!editable ? <span className="text-xs text-slate-600">Tenue par l’administrateur</span> : closing ? (
          <ReasonForm title={`Désactiver ${d.name}`} label="Pourquoi la désactiver" placeholder="ex. service fermé" submitLabel="Désactiver" missing="Indiquez pourquoi cette destination est désactivée."
            warning="Ce service ne pourra plus demander d’articles au magasin. Ses demandes déjà faites restent, et peuvent encore être servies." onDone={() => { setClosing(false); setActive.reset() }}
            action={{ mutateAsync: (reason) => change(false, reason), isPending: setActive.isPending, error: setActive.error }} />
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" icon="edit" aria-label={`Modifier ${d.name}`} onClick={onEdit}>Modifier</Button>
            {d.store_destination ? <Button variant="outline" aria-label={`Désactiver ${d.name}`} onClick={() => { setActive.reset(); setClosing(true) }}>Désactiver…</Button>
              : <Button variant="outline" aria-label={`Réactiver ${d.name}`} disabled={setActive.isPending} onClick={() => { change(true, '').catch(() => undefined) }}>Réactiver</Button>}
          </div>
        )}
        {!closing && setActive.error && <ErrorText>{setActive.error.message}</ErrorText>}
      </td>
    </tr>
  )
}

function Destinations({ rows, facilityId }: { rows: DestinationRow[]; facilityId: string }) {
  const admin = useCan('admin.manage_settings')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [form, setForm] = useState<{ row: DestinationRow | null } | null>(null)
  const q = fold(search.trim())
  const shown = rows.filter((d) => (!q || fold(`${d.code} ${d.name} ${d.manager_name ?? ''}`).includes(q)) && (!status || d.store_destination === (status === 'open')))
  return (
    <div className="space-y-4">
      <p className="max-w-4xl text-sm text-slate-700">
        {admin ? 'Les services de l’établissement. Un service créé ici est aussi proposé dans les autres modules (achats, personnel, matériel…).'
          : 'Vous créez et tenez les destinations qui ne soignent pas (administration, entretien, informatique…). Elles sont aussi proposées aux achats, au personnel et au matériel. Les services de soins sont tenus par l’administrateur.'}
        {' '}« Désactivée » : le service ne peut plus rien demander au magasin, mais il reste dans les autres modules.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher" type="search" className="w-72" value={search} placeholder="nom, code ou responsable" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="État" className="w-44" value={status} placeholder="Toutes" options={[{ value: 'open', label: 'Ouvertes' }, { value: 'closed', label: 'Désactivées' }]} onChange={(e) => setStatus(e.target.value)} />
        <Button variant="module" icon="plus" onClick={() => setForm({ row: null })}>Nouvelle destination</Button>
      </div>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
          {['Code', 'Destination', 'Type', 'Responsable', 'État', 'Actions'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {!q && status !== 'closed' && (
            <tr className="align-top">
              <td className="py-2 pr-3">—</td>
              <td className="py-2 pr-3"><span className="font-medium">Pharmacie</span><div className="text-xs text-slate-600">Reçoit les produits médicaux, puis les remet aux services.</div></td>
              <td className="py-2 pr-3">Pharmacie</td><td className="py-2 pr-3">—</td>
              <td className="py-2 pr-3"><Badge tone="green">Ouverte</Badge></td><td className="py-2 text-xs text-slate-600">Toujours présente</td>
            </tr>
          )}
          {shown.map((d) => <Row key={d.id} destination={d} editable={admin || (d.store_managed && SUPPORT_TYPES.includes(d.service_type))} onEdit={() => setForm({ row: d })} />)}
        </tbody>
      </table>
      {shown.length === 0 && <p className="text-sm text-slate-600">{rows.length === 0 ? 'Aucun service pour l’instant.' : 'Aucune destination ne correspond.'}</p>}
      {form && (
        <Dialog color="store" title={form.row ? `Modifier ${form.row.name}` : 'Nouvelle destination'} onClose={() => setForm(null)}>
          <DestinationForm destination={form.row} facilityId={facilityId} admin={admin} onDone={() => setForm(null)} />
        </Dialog>
      )}
    </div>
  )
}

/** Destinations des articles du magasin : les services de l'établissement, et la pharmacie à part. */
export function StoreDestinationsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const destinations = useDestinations(facilityId)
  return <SettingsPage title="destinations"><Loaded query={destinations}>{(rows) => <Destinations rows={rows} facilityId={facilityId} />}</Loaded></SettingsPage>
}
