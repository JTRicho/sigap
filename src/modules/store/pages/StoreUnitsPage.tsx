import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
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
import { categoryLabel, categoryOptions, inCategory } from '../components/storeDisplay'
import { sameUnit, unitText } from '../components/units'
import { useStock } from '../hooks/useStore'
import { useSaveUnit, useSetUnitActive, useUnits } from '../hooks/useStoreSettings'
import type { StockRow, UnitRow } from '../types'

const PAGE = 25

function UnitForm({ unit, onDone }: { unit: UnitRow | null; onDone: () => void }) {
  const save = useSaveUnit()
  const [expectedUpdatedAt] = useState(unit?.updated_at ?? null)
  const [name, setName] = useState(unit?.name ?? '')
  const [description, setDescription] = useState(unit?.description ?? '')
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={unit ? 'Modifier l’unité' : 'Nouvelle unité'} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = name.trim() ? null : 'Donnez un nom à cette unité (boîte, carton, flacon…).'
      setError(problem)
      if (!problem) save.mutate({ id: unit?.id ?? null, name, description, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <TextField label="Nom, au singulier" data-autofocus="" value={name} maxLength={30} disabled={busy} placeholder="ex. carton" onChange={(e) => setName(e.target.value)} />
      <TextField label="Description (facult.)" value={description} maxLength={300} disabled={busy} onChange={(e) => setDescription(e.target.value)} />
      {unit && <p className="text-xs text-slate-600">Un nouveau nom sert aux prochains choix. Les fiches, les demandes et les entrées déjà enregistrées gardent l’ancien.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function UnitLine({ unit: u, used, onEdit }: { unit: UnitRow; used: number | null; onEdit: () => void }) {
  const setActive = useSetUnitActive()
  const [closing, setClosing] = useState(false)
  const change = (active: boolean, reason: string) => setActive.mutateAsync({ id: u.id, active, reason, expectedUpdatedAt: u.updated_at })
  return (
    <tr className="align-top">
      <td className="py-2 pr-3"><span className="font-medium">{u.name}</span>{u.description && <div className="text-xs text-slate-600">{u.description}</div>}</td>
      {used !== null && <td className="py-2 pr-3 text-right tabular-nums">{used}</td>}
      <td className="py-2 pr-3">{u.is_active ? <Badge tone="green">En service</Badge> : <Badge tone="slate">Désactivée</Badge>}</td>
      <td className="space-y-2 py-2">
        {closing ? (
          <ReasonForm title={`Désactiver ${u.name}`} label="Pourquoi la désactiver" placeholder="ex. plus utilisée" submitLabel="Désactiver" missing="Indiquez pourquoi cette unité est désactivée."
            warning="Elle ne sera plus proposée. Les articles qui l’utilisent la gardent." onDone={() => { setClosing(false); setActive.reset() }}
            action={{ mutateAsync: (reason) => change(false, reason), isPending: setActive.isPending, error: setActive.error }} />
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" icon="edit" aria-label={`Modifier ${u.name}`} onClick={onEdit}>Modifier</Button>
            {u.is_active ? <Button variant="outline" aria-label={`Désactiver ${u.name}`} onClick={() => { setActive.reset(); setClosing(true) }}>Désactiver…</Button>
              : <Button variant="outline" aria-label={`Réactiver ${u.name}`} disabled={setActive.isPending} onClick={() => { change(true, '').catch(() => undefined) }}>Réactiver</Button>}
          </div>
        )}
        {!closing && setActive.error && <ErrorText>{setActive.error.message}</ErrorText>}
      </td>
    </tr>
  )
}

const uses = (r: StockRow, name: string) => sameUnit(r.unit_label, name) || r.units.some((u) => sameUnit(u.unit, name))

function UnitList({ units, stock }: { units: UnitRow[]; stock: StockRow[] | null }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [form, setForm] = useState<{ row: UnitRow | null } | null>(null)
  const q = fold(search.trim())
  const shown = units.filter((u) => (!q || fold(`${u.name} ${u.description ?? ''}`).includes(q)) && (!status || u.is_active === (status === 'on')))
  return (
    <section aria-labelledby="liste" className="space-y-3">
      <h2 id="liste" className="font-semibold text-(--mod)">Liste des unités</h2>
      <p className="max-w-4xl text-sm text-slate-700">Les unités et les emballages proposés sur les fiches. La liste est commune au magasin et à la pharmacie. Ce que contient un emballage se règle article par article.</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher une unité" type="search" className="w-64" value={search} onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="État" className="w-44" value={status} placeholder="Toutes" options={[{ value: 'on', label: 'En service' }, { value: 'off', label: 'Désactivées' }]} onChange={(e) => setStatus(e.target.value)} />
        <Button variant="module" icon="plus" onClick={() => setForm({ row: null })}>Nouvelle unité</Button>
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{units.length === 0 ? 'Aucune unité pour l’instant.' : 'Aucune unité ne correspond.'}</p> : (
        <table className="w-full max-w-4xl text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
            <th className="py-1 pr-3 font-medium">Unité</th>{stock && <th className="py-1 pr-3 text-right font-medium">Articles qui l’utilisent</th>}
            <th className="py-1 pr-3 font-medium">État</th><th className="py-1 font-medium">Actions</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((u) => <UnitLine key={u.id} unit={u} used={stock && stock.filter((r) => uses(r, u.name)).length} onEdit={() => setForm({ row: u })} />)}
          </tbody>
        </table>
      )}
      {form && (
        <Dialog color="store" title={form.row ? `Modifier « ${form.row.name} »` : 'Nouvelle unité'} onClose={() => setForm(null)}>
          <UnitForm unit={form.row} onDone={() => setForm(null)} />
        </Dialog>
      )}
    </section>
  )
}

function Equivalences({ stock }: { stock: StockRow[] }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [state, setState] = useState('')
  const [page, setPage] = useState(0)
  const q = fold(search.trim())
  const shown = stock.filter((r) => r.status !== 'WITHDRAWN' && (!q || fold(`${r.name} ${r.code ?? ''}`).includes(q)) && inCategory(r, category) && (!state || (r.units.length > 0) === (state === 'with')))
  const pages = Math.max(1, Math.ceil(shown.length / PAGE))
  const at = Math.min(page, pages - 1)
  return (
    <section aria-labelledby="articles" className="space-y-3">
      <h2 id="articles" className="font-semibold text-(--mod)">Équivalences par article</h2>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher un article" type="search" className="w-64" value={search} placeholder="ex. gants" onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
        <SelectField label="Catégorie" className="w-64" value={category} placeholder="Toutes" options={categoryOptions(stock)} onChange={(e) => { setCategory(e.target.value); setPage(0) }} />
        <SelectField label="Équivalences" className="w-52" value={state} placeholder="Toutes" options={[{ value: 'with', label: 'Déjà réglées' }, { value: 'without', label: 'Aucune' }]} onChange={(e) => { setState(e.target.value); setPage(0) }} />
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{stock.length === 0 ? 'Aucun article pour l’instant.' : 'Aucun article ne correspond.'}</p> : (
        <>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              {['Article', 'Stock', 'Achat', 'Distribution', 'Consommation', 'Équivalences'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.slice(at * PAGE, (at + 1) * PAGE).map((r) => (
                <tr key={r.item_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link className="font-medium text-(--mod) underline" to={`/magasin/parametres/unites/${r.item_id}`}>{r.name}</Link>
                    <div className="text-xs text-slate-600">{categoryLabel(r)}</div>
                  </td>
                  <td className="py-1.5 pr-3">{r.unit_label}</td>
                  <td className="py-1.5 pr-3">{r.purchase_unit ?? r.unit_label}</td>
                  <td className="py-1.5 pr-3">{r.issue_unit ?? r.unit_label}</td>
                  <td className="py-1.5 pr-3">{r.consumption_unit ?? r.unit_label}</td>
                  <td className="py-1.5 pr-3">{r.units.length === 0 ? '—' : r.units.map((u) => <div key={u.unit}>{unitText(u, r.unit_label)}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <Button variant="outline" disabled={at === 0} onClick={() => setPage(at - 1)}>Précédents</Button>
              <span>Page {at + 1} sur {pages}</span>
              <Button variant="outline" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>Suivants</Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** Unités et conditionnements : la liste commune, puis ce que valent les emballages de chaque article. */
export function StoreUnitsPage() {
  const { user } = useAuth()
  const storekeeper = useCan('store.view')
  const units = useUnits()
  const stock = useStock(user?.facilityId ?? '', storekeeper)
  const [params, setParams] = useSearchParams()
  const byItem = storekeeper && params.get('vue') === 'articles'
  return (
    <SettingsPage title="unités et conditionnements">
      <div className="space-y-5">
        {storekeeper && (
          <div role="group" aria-label="Choisir la vue" className="flex flex-wrap gap-2">
            {[{ label: 'Liste des unités', on: false }, { label: 'Équivalences par article', on: true }].map((v) => (
              <button key={v.label} type="button" aria-pressed={byItem === v.on} onClick={() => setParams(v.on ? { vue: 'articles' } : {}, { replace: true })}
                className={`rounded-sm border px-3 py-1.5 text-sm ${byItem === v.on ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>{v.label}</button>
            ))}
          </div>
        )}
        {byItem ? <Loaded query={stock}>{(rows) => <Equivalences stock={rows} />}</Loaded>
          : <Loaded query={units}>{(rows) => <UnitList units={rows} stock={stock.data ?? null} />}</Loaded>}
        {!storekeeper && <p className="text-sm text-slate-700">Les équivalences d’un produit se règlent depuis sa fiche, dans <Link className="underline" to="/pharmacie/catalogue">Pharmacie, Produits</Link>.</p>}
      </div>
    </SettingsPage>
  )
}
