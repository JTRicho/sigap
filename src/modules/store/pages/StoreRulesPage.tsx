import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { LocationField } from '../components/LocationField'
import { locationLabel } from '../components/locations'
import { RuleForm } from '../components/RuleForm'
import { Choices, Paged, SettingsPage } from '../components/SettingsParts'
import { categoryLabel, categoryOptions, inCategory, orderLevel, TRACKING, TRACKING_OPTIONS } from '../components/storeDisplay'
import { useStock } from '../hooks/useStore'
import { useCategories, useCategoryRules, useLocations, useSaveCategoryRule } from '../hooks/useStoreSettings'
import type { CategoryRow, CategoryRule, LocationRow, LotTracking, StockRow } from '../types'

const STATES: { value: string; label: string; test: (r: StockRow) => boolean }[] = [
  { value: 'set', label: 'Avec un niveau d’alerte', test: (r) => orderLevel(r) !== null },
  { value: 'none', label: 'Sans niveau d’alerte', test: (r) => r.is_watched && orderLevel(r) === null },
  { value: 'off', label: 'Non surveillés', test: (r) => !r.is_watched },
]

function ItemRules({ stock, facilityId, editable }: { stock: StockRow[]; facilityId: string; editable: boolean }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [state, setState] = useState('')
  const [page, setPage] = useState(0)
  const [form, setForm] = useState<StockRow | null>(null)
  const active = stock.filter((r) => r.status === 'ACTIVE')
  const q = fold(search.trim())
  const test = STATES.find((s) => s.value === state)?.test ?? (() => true)
  const shown = active.filter((r) => test(r) && inCategory(r, category) && (!q || fold(`${r.name} ${r.code ?? ''}`).includes(q)))
  const level = (n: number | null) => (n ? formatNumber(n) : '—')
  return (
    <section aria-label="Règles par article" className="space-y-3">
      <p className="max-w-4xl text-sm text-slate-700">Les niveaux se comparent au disponible : ce qui est utilisable, moins ce que les services attendent déjà. Un changement vaut à partir de maintenant.</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher un article" type="search" className="w-64" value={search} placeholder="ex. gants" onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
        <SelectField label="Catégorie" className="w-64" value={category} placeholder="Toutes" options={categoryOptions(active)} onChange={(e) => { setCategory(e.target.value); setPage(0) }} />
        <SelectField label="Réglage" className="w-56" value={state} placeholder="Tous" options={STATES.map((s) => ({ value: s.value, label: `${s.label} (${active.filter(s.test).length})` }))} onChange={(e) => { setState(e.target.value); setPage(0) }} />
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{active.length === 0 ? 'Aucun article pour l’instant.' : 'Aucun article ne correspond.'}</p> : (
        <Paged all={shown} page={page} onPage={setPage}>{(rows) => (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              <th className="py-1 pr-3 font-medium">Article</th>
              {['Disponible', 'Critique', 'Sécurité', 'Minimum', 'Maximum', 'Délai', 'Quantité habituelle'].map((h) => <th key={h} className="py-1 pr-3 text-right font-medium">{h}</th>)}
              {editable && <th className="py-1"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.item_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link className="font-medium text-(--mod) underline" to={`/magasin/articles/${r.item_id}`}>{r.name}</Link>
                    <div className="text-xs text-slate-600">{categoryLabel(r)}</div>
                    {!r.is_watched ? <Badge tone="slate">Non surveillé</Badge> : orderLevel(r) === null && <Badge tone="amber">Sans niveau d’alerte</Badge>}
                  </td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{formatQty(r.quantity_available, r.unit_label)}</td>
                  {[r.critical_level, r.safety_level, r.minimum_level, r.maximum_level].map((n, i) => <td key={i} className="py-1.5 pr-3 text-right tabular-nums">{level(n)}</td>)}
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{r.lead_days ? `${r.lead_days} j` : '—'}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.reorder_quantity ? formatNumber(r.reorder_quantity) : <span className="text-slate-600">calculée</span>}</td>
                  {editable && <td className="py-1.5 text-right"><Button variant="outline" icon="edit" aria-label={`Régler ${r.name}`} onClick={() => setForm(r)}>Régler</Button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      {form && <Dialog color="store" title={form.name} onClose={() => setForm(null)}><RuleForm row={form} facilityId={facilityId} onDone={() => setForm(null)} /></Dialog>}
    </section>
  )
}

function CategoryRuleForm({ category, rule, parentTracking, locations, facilityId, onDone }: { category: CategoryRow; rule: CategoryRule | undefined; parentTracking: string | null; locations: LocationRow[]; facilityId: string; onDone: () => void }) {
  const save = useSaveCategoryRule()
  const [expectedUpdatedAt] = useState(rule?.updated_at ?? null)
  // Un emplacement désactivé depuis ne se garde pas.
  const [locationId, setLocationId] = useState(locations.find((l) => l.id === rule?.location_id && l.is_active)?.id ?? '')
  const [instructions, setInstructions] = useState(rule?.instructions ?? '')
  const [tracking, setTracking] = useState(rule?.lot_tracking ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  // Ce qui s'applique vraiment : son réglage, sinon celui de sa catégorie.
  const loosened = (rule?.lot_tracking ?? parentTracking) === 'REQUIRED' && (tracking || parentTracking) !== 'REQUIRED'
  return (
    <form noValidate aria-label={`Règles de la catégorie ${category.name}`} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = loosened && !reason.trim() ? 'Indiquez pourquoi le numéro de lot n’est plus obligatoire.' : null
      setError(problem)
      if (!problem) save.mutate({ facilityId, categoryId: category.id, locationId: locationId || null, instructions, lotTracking: (tracking || null) as LotTracking | null, reason, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <LocationField label="Ranger à" locations={locations} value={locationId} disabled={busy} placeholder={category.parent_id ? 'comme sa catégorie' : 'aucun emplacement'} onChange={setLocationId} />
      <p className="text-xs text-slate-600">Proposé à l’entrée pour les articles qui n’ont pas leur propre emplacement principal.</p>
      <TextField label="Consigne de rangement (facult.)" value={instructions} maxLength={300} disabled={busy} placeholder="ex. au sec, loin de la chaleur" onChange={(e) => setInstructions(e.target.value)} />
      {category.kind === 'MEDICAL' ? <p className="text-sm text-slate-700">Numéro de lot : toujours obligatoire pour un produit médical.</p> : (
        <SelectField label="Numéro de lot à l’entrée" value={tracking} disabled={busy} placeholder={category.parent_id ? 'Comme sa catégorie' : 'Sans numéro de lot'} options={TRACKING_OPTIONS.filter((o) => category.parent_id || o.value !== 'NONE')} onChange={(e) => setTracking(e.target.value)} />
      )}
      {loosened && <TextField label="Pourquoi il n’est plus obligatoire" value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function CategoryRules({ facilityId, editable }: { facilityId: string; editable: boolean }) {
  const categories = useCategories()
  const rules = useCategoryRules(facilityId)
  const locations = useLocations(facilityId)
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<CategoryRow | null>(null)
  const query = { data: categories.data && rules.data && locations.data ? { categories: categories.data, rules: rules.data, locations: locations.data } : undefined,
    error: categories.error ?? rules.error ?? locations.error, isError: categories.isError || rules.isError || locations.isError }
  const q = fold(search.trim())
  return (
    <section aria-label="Règles par catégorie" className="space-y-4">
      <p className="max-w-4xl text-sm text-slate-700">Où ranger chaque catégorie, avec quelle consigne, et s’il faut noter le numéro de lot. Une sous-catégorie sans réglage suit sa catégorie ; un article peut avoir son propre réglage.</p>
      <TextField label="Rechercher une catégorie" type="search" className="w-72" value={search} placeholder="nom ou code" onChange={(e) => setSearch(e.target.value)} />
      <Loaded query={query}>{(d) => {
        const hit = (c: CategoryRow) => c.is_active && (!q || fold(`${c.code} ${c.name}`).includes(q))
        return (
          <>
            {([['GENERAL', 'Articles non médicaux'], ['MEDICAL', 'Articles médicaux']] as const).map(([kind, title]) => {
              const shown = d.categories.filter((c) => c.kind === kind && !c.parent_id && c.is_active).flatMap((root) => {
                const children = d.categories.filter((c) => c.parent_id === root.id && c.is_active && (hit(c) || hit(root)))
                return hit(root) || children.length > 0 ? [root, ...children] : []
              })
              return (
                <div key={kind} className="space-y-2">
                  <h2 className="font-semibold text-(--mod)">{title}</h2>
                  {shown.length === 0 ? <p className="text-sm text-slate-600">Aucune catégorie ne correspond.</p> : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
                        {['Catégorie', 'Ranger à', 'Consigne', 'Numéro de lot'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
                        {editable && <th className="py-1"><span className="sr-only">Actions</span></th>}
                      </tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {shown.map((c) => {
                          const rule = d.rules.find((r) => r.category_id === c.id)
                          const place = d.locations.find((l) => l.id === rule?.location_id)
                          const none = <span className="text-slate-600">{c.parent_id ? 'comme sa catégorie' : '—'}</span>
                          return (
                            <tr key={c.id} className="align-top">
                              <td className={`py-1.5 pr-3 ${c.parent_id ? 'pl-6' : 'font-semibold'}`}>{c.name}</td>
                              <td className="py-1.5 pr-3">{place ? <>{locationLabel(place)} {!place.is_active && <Badge tone="slate">Désactivé</Badge>}</> : none}</td>
                              <td className="py-1.5 pr-3">{rule?.instructions ?? none}</td>
                              <td className="py-1.5 pr-3">{kind === 'MEDICAL' ? 'toujours obligatoire' : rule?.lot_tracking ? TRACKING[rule.lot_tracking as LotTracking] : c.parent_id ? none : TRACKING.NONE}</td>
                              {editable && <td className="py-1.5 text-right"><Button variant="outline" icon="edit" aria-label={`Régler ${c.name}`} onClick={() => setForm(c)}>Régler</Button></td>}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )
            })}
            {form && (
              <Dialog color="store" title={form.name} onClose={() => setForm(null)}>
                <CategoryRuleForm category={form} rule={d.rules.find((r) => r.category_id === form.id)} parentTracking={d.rules.find((r) => r.category_id === form.parent_id)?.lot_tracking ?? null} locations={d.locations} facilityId={facilityId} onDone={() => setForm(null)} />
              </Dialog>
            )}
          </>
        )
      }}</Loaded>
    </section>
  )
}

/** Règles de stock : les niveaux de chaque article, et le rangement de chaque catégorie. */
export function StoreRulesPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const editable = useCan('store.manage_settings')
  const stock = useStock(facilityId)
  const [params, setParams] = useSearchParams()
  const byCategory = params.get('vue') === 'categories'
  return (
    <SettingsPage title="règles de stock">
      <div className="space-y-5">
        <Choices label="Choisir la vue" options={[{ value: 'articles', label: 'Par article' }, { value: 'categories', label: 'Par catégorie' }]} value={byCategory ? 'categories' : 'articles'}
          onChange={(vue) => setParams(vue === 'categories' ? { vue } : {}, { replace: true })} />
        {byCategory ? <CategoryRules facilityId={facilityId} editable={editable} /> : <Loaded query={stock}>{(rows) => <ItemRules stock={rows} facilityId={facilityId} editable={editable} />}</Loaded>}
      </div>
    </SettingsPage>
  )
}
