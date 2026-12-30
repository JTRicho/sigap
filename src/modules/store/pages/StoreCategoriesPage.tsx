import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { SettingsPage } from '../components/SettingsParts'
import { useStock } from '../hooks/useStore'
import { useCategories, useSaveCategory, useSetCategoryActive } from '../hooks/useStoreSettings'
import type { CategoryKind, CategoryRow, StockRow } from '../types'

interface FormState { row: CategoryRow | null; kind: CategoryKind; parentId: string }

function CategoryForm({ state, categories, onDone }: { state: FormState; categories: CategoryRow[]; onDone: () => void }) {
  const { row, kind } = state
  const save = useSaveCategory()
  const [expectedUpdatedAt] = useState(row?.updated_at ?? null)
  const [v, setV] = useState({ parentId: state.parentId, code: row?.code ?? '', name: row?.name ?? '', description: row?.description ?? '' })
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }))
  const busy = save.isPending
  const message = error ?? save.error?.message
  const roots = categories.filter((c) => c.kind === kind && !c.parent_id && (c.is_active || c.id === state.parentId))
  // Une catégorie principale le reste ; une sous-catégorie médicale reste où elle est.
  const showParent = row ? row.parent_id !== null : true
  return (
    <form noValidate aria-label={row ? 'Modifier la catégorie' : 'Nouvelle catégorie'} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !v.name.trim() ? 'Donnez un nom à cette catégorie.' : row && !v.code.trim() ? 'Donnez un code à cette catégorie.'
        : v.code.trim() && !/^[A-Z0-9][A-Z0-9_-]*$/.test(v.code.trim()) ? 'Code : lettres sans accent, chiffres et tirets seulement.'
          : showParent && (row || kind === 'MEDICAL') && !v.parentId ? 'Choisissez la catégorie qui la contient.' : null
      setError(problem)
      if (!problem) save.mutate({ ...v, id: row?.id ?? null, kind, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom" className="sm:col-span-2" data-autofocus="" value={v.name} maxLength={100} disabled={busy} placeholder="ex. Gants" onChange={(e) => set({ name: e.target.value })} />
        <TextField label={row ? 'Code' : 'Code (vide : donné par SIGAP)'} value={v.code} maxLength={12} disabled={busy} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
        {showParent && (
          <SelectField label="Dans la catégorie" value={v.parentId} disabled={busy || (kind === 'MEDICAL' && row !== null)} placeholder={kind === 'MEDICAL' || row ? '— choisir —' : 'aucune : catégorie principale'}
            options={roots.map((c) => ({ value: c.id, label: c.name }))} onChange={(e) => set({ parentId: e.target.value })} />
        )}
        <TextField label="Description (facult.)" className="sm:col-span-2" value={v.description} maxLength={300} disabled={busy} onChange={(e) => set({ description: e.target.value })} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

interface Totals { count: number; value: number }

function Line({ category: c, totals, editable, onEdit, onAdd }: { category: CategoryRow; totals: Totals | null; editable: boolean; onEdit: () => void; onAdd: () => void }) {
  const setActive = useSetCategoryActive()
  const [closing, setClosing] = useState(false)
  const change = (active: boolean, reason: string) => setActive.mutateAsync({ id: c.id, active, reason, expectedUpdatedAt: c.updated_at })
  const fixed = c.product_category !== null
  return (
    <tr className="align-top">
      <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap">{c.code}</td>
      <td className={`py-2 pr-3 ${c.parent_id ? 'pl-6' : ''}`}><span className={c.parent_id ? '' : 'font-semibold'}>{c.name}</span>{c.description && <div className="text-xs text-slate-600">{c.description}</div>}</td>
      {totals && <td className="py-2 pr-3 text-right tabular-nums">{totals.count}</td>}
      {totals && <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{totals.value > 0 ? formatFcfa(totals.value) : '—'}</td>}
      <td className="py-2 pr-3 whitespace-nowrap">{c.is_active ? <Badge tone="green">En service</Badge> : <Badge tone="slate">Désactivée</Badge>}</td>
      {editable && (
        <td className="space-y-2 py-2">
          {closing ? (
            <ReasonForm title={`Désactiver ${c.name}`} label="Pourquoi la désactiver" placeholder="ex. regroupée avec une autre" submitLabel="Désactiver" missing="Indiquez pourquoi cette catégorie est désactivée."
              warning="Elle ne sera plus proposée. Les articles déjà classés dedans y restent." onDone={() => { setClosing(false); setActive.reset() }}
              action={{ mutateAsync: (reason) => change(false, reason), isPending: setActive.isPending, error: setActive.error }} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {!c.parent_id && c.is_active && <Button variant="outline" icon="plus" aria-label={`Ajouter une sous-catégorie à ${c.name}`} onClick={onAdd}>Sous-catégorie</Button>}
              {!fixed && <Button variant="outline" icon="edit" aria-label={`Modifier ${c.name}`} onClick={onEdit}>Modifier</Button>}
              {!fixed && (c.is_active ? <Button variant="outline" aria-label={`Désactiver ${c.name}`} onClick={() => { setActive.reset(); setClosing(true) }}>Désactiver…</Button>
                : <Button variant="outline" aria-label={`Réactiver ${c.name}`} disabled={setActive.isPending} onClick={() => { change(true, '').catch(() => undefined) }}>Réactiver</Button>)}
            </div>
          )}
          {!closing && setActive.error && <ErrorText>{setActive.error.message}</ErrorText>}
        </td>
      )}
    </tr>
  )
}

function Categories({ categories, stock }: { categories: CategoryRow[]; stock: StockRow[] | null }) {
  const rights: Record<CategoryKind, boolean> = { MEDICAL: useCan('pharmacy.manage_catalog'), GENERAL: useCan('store.manage_settings') }
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [form, setForm] = useState<FormState | null>(null)
  const q = fold(search.trim())
  const hit = (c: CategoryRow) => (!q || fold(`${c.code} ${c.name} ${c.description ?? ''}`).includes(q)) && (!status || c.is_active === (status === 'on'))
  const totalsOf = (c: CategoryRow): Totals | null => {
    if (!stock) return null
    const ids = new Set([c.id, ...categories.filter((x) => x.parent_id === c.id).map((x) => x.id)])
    const rows = stock.filter((r) => ids.has(r.category_id) && r.status !== 'WITHDRAWN')
    return { count: rows.length, value: rows.reduce((sum, r) => sum + r.stock_value, 0) }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher" type="search" className="w-72" value={search} placeholder="nom ou code" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="État" className="w-44" value={status} placeholder="Toutes" options={[{ value: 'on', label: 'En service' }, { value: 'off', label: 'Désactivées' }]} onChange={(e) => setStatus(e.target.value)} />
        {rights.GENERAL && <Button variant="module" icon="plus" onClick={() => setForm({ row: null, kind: 'GENERAL', parentId: '' })}>Nouvelle catégorie de fournitures</Button>}
      </div>
      {([['GENERAL', 'Articles non médicaux', 'Fournitures achetées et suivies par le magasin. Le magasinier tient ces catégories.'],
        ['MEDICAL', 'Articles médicaux', 'Les catégories principales sont celles de la pharmacie. Le pharmacien leur ajoute des sous-catégories.']] as const).map(([kind, title, text]) => {
        // Une sous-catégorie trouvée s'affiche sous sa catégorie.
        const shown = categories.filter((c) => c.kind === kind && !c.parent_id).flatMap((root) => {
          const children = categories.filter((c) => c.parent_id === root.id && (hit(c) || (hit(root) && !status)))
          return hit(root) || children.length > 0 ? [root, ...children] : []
        })
        return (
          <section key={kind} aria-label={title} className="space-y-2">
            <h2 className="font-semibold text-(--mod)">{title}</h2>
            <p className="max-w-4xl text-sm text-slate-700">{text}</p>
            {shown.length === 0 ? <p className="text-sm text-slate-600">Aucune catégorie ne correspond.</p> : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
                  <th className="py-1 pr-3 font-medium">Code</th><th className="py-1 pr-3 font-medium">Catégorie</th>
                  {stock && <><th className="py-1 pr-3 text-right font-medium">Articles</th><th className="py-1 pr-3 text-right font-medium">Valeur du stock</th></>}
                  <th className="py-1 pr-3 font-medium">État</th>{rights[kind] && <th className="py-1 font-medium">Actions</th>}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((c) => (
                    <Line key={c.id} category={c} totals={totalsOf(c)} editable={rights[kind]}
                      onEdit={() => setForm({ row: c, kind, parentId: c.parent_id ?? '' })} onAdd={() => setForm({ row: null, kind, parentId: c.id })} />
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )
      })}
      {form && (
        <Dialog color="store" title={form.row ? `Modifier ${form.row.name}` : form.parentId ? 'Nouvelle sous-catégorie' : 'Nouvelle catégorie'} onClose={() => setForm(null)}>
          <CategoryForm state={form} categories={categories} onDone={() => setForm(null)} />
        </Dialog>
      )}
    </div>
  )
}

/** Catégories et sous-catégories des articles, médicales et non médicales. */
export function StoreCategoriesPage() {
  const { user } = useAuth()
  const stock = useStock(user?.facilityId ?? '', useCan('store.view'))
  const categories = useCategories()
  return <SettingsPage title="catégories"><Loaded query={categories}>{(rows) => <Categories categories={rows} stock={stock.data ?? null} />}</Loaded></SettingsPage>
}
