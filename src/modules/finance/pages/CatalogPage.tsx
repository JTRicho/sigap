import { useEffect, useMemo, useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import type { CatalogItem } from '@/modules/cash/types'
import { ActivityDialog, type ActivityTarget } from '../components/catalog/ActivityDialog'
import { CatalogForm } from '../components/catalog/CatalogForm'
import { buildTree, countStates, searchItems, type CatalogFilter } from '../components/catalog/catalogTree'
import { ActivityButtons, FamilySection } from '../components/catalog/FamilySection'
import { ChangeHistory } from '../components/ChangeHistory'
import { FinanceTabs } from '../components/FinanceTabs'
import { useCatalogHistory, useFullCatalog, useServiceFamilies } from '../hooks/useFinance'

const FILTERS: { value: CatalogFilter; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'offered', label: 'Proposées' },
  { value: 'to_price', label: 'Prix à fixer' },
  { value: 'off', label: 'Désactivées' },
]

/**
 * Catalogue des prestations, par catégorie et par famille. Les finances ajoutent, modifient et fixent les prix ;
 * le directeur, le directeur financier et le médecin-chef activent ou désactivent.
 */
export function CatalogPage() {
  const canPrices = useCan('billing.manage_prices')
  const canActivity = useCan('billing.toggle_services')
  const catalog = useFullCatalog()
  const familyList = useServiceFamilies()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CatalogFilter>('all')
  // Les prestations sans famille sont ouvertes d'office : il reste à les ranger.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['']))
  const [entering, setEntering] = useState<string | null>(null)
  // null : pas de formulaire ; 'new' : nouvel acte ; sinon l'acte modifié.
  const [editing, setEditing] = useState<CatalogItem | 'new' | null>(null)
  const [historyOf, setHistoryOf] = useState<CatalogItem | null>(null)
  const [target, setTarget] = useState<ActivityTarget | null>(null)
  const [notice, setNotice] = useState<{ text: string; seq: number } | null>(null)
  // Une saisie commencée ne se perd pas en ouvrant une autre ligne ou une autre famille.
  const [formDirty, setFormDirty] = useState(false)
  const [entryDirty, setEntryDirty] = useState(false)
  // Bouton qui a ouvert le formulaire ou l'historique : le clavier y revient à la fermeture.
  const opener = useRef<HTMLElement | null>(null)
  const historyBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!historyOf) return
    historyBox.current?.scrollIntoView?.({ block: 'nearest' })
    historyBox.current?.focus()
  }, [historyOf])
  const history = useCatalogHistory(historyOf?.id ?? null)

  const { data } = catalog
  const families = useMemo(() => familyList.data ?? [], [familyList.data])
  const all = useMemo(() => buildTree(data ?? [], families), [data, families])
  // La famille dont on saisit les prix reste entière à l'écran, même si la recherche ou un prix tout juste fixé l'écarterait.
  const shown = useMemo(() => {
    const found = new Set(searchItems(data ?? [], families, query, filter).map((i) => i.id))
    return buildTree((data ?? []).filter((i) => found.has(i.id) || (entering !== null && (i.family_code ?? '') === entering)), families)
  }, [data, families, query, filter, entering])
  const counts = useMemo(() => countStates(data ?? []), [data])
  const searching = query.trim() !== '' || filter !== 'all'
  const found = shown.reduce((n, g) => n + g.families.reduce((m, f) => m + f.items.length, 0), 0)
  // L'acte modifié est relu dans la liste à jour : après un refus 40001, le prochain essai part de la bonne version.
  const current = editing && editing !== 'new' ? (data?.find((c) => c.id === editing.id) ?? editing) : null
  // Une relecture ratée ne ferme pas une saisie commencée : l'erreur bloque seulement sans données.
  const error = (data ? null : catalog.error) ?? (familyList.data ? null : familyList.error)

  const say = (text: string) => setNotice((n) => ({ text, seq: (n?.seq ?? 0) + 1 }))
  const itemsOf = (groupCode: string, familyCode?: string) =>
    (all.find((g) => g.code === groupCode)?.families ?? []).filter((f) => familyCode === undefined || f.code === familyCode).flatMap((f) => f.items)
  const rememberOpener = () => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }
  function backToOpener() {
    if (opener.current?.isConnected) opener.current.focus()
    opener.current = null
  }
  function edit(item: CatalogItem | 'new') {
    if (formDirty) return say('Une modification est en cours en haut de la page : enregistrez-la ou fermez-la d’abord.')
    rememberOpener()
    setNotice(null)
    setHistoryOf(null)
    setEditing(item)
  }
  function closeForm(text?: string) {
    setEditing(null)
    backToOpener()
    if (text) say(text)
  }
  function enterPrices(familyCode: string) {
    if (entryDirty) return say(`Des prix sont en cours de saisie dans « ${families.find((f) => f.code === entering)?.name ?? 'Sans famille'} » : enregistrez-les ou fermez cette saisie d’abord.`)
    setNotice(null)
    setEntering(familyCode)
  }
  function toggleGroup(code: string) {
    setOpen((o) => {
      const next = new Set(o)
      if (!next.delete(code)) next.add(code)
      return next
    })
  }

  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-slate-700">
            {canPrices ? 'Prestations de la clinique et leurs prix, en FCFA.' : 'Prestations de la clinique.'}
            {canActivity && ' Désactivez celles que la clinique n’offre pas ou plus.'}
          </p>
          {canPrices && editing === null && (
            <Button variant="module" className="ml-auto" onClick={() => edit('new')}>Ajouter un acte</Button>
          )}
        </div>
        {editing !== null && !familyList.isPending && (
          <CatalogForm
            key={editing === 'new' ? 'new' : current?.id}
            item={editing === 'new' ? null : current}
            families={families}
            onCancel={() => closeForm()}
            onDone={closeForm}
            onDirty={setFormDirty}
          />
        )}
        {historyOf && (
          <div ref={historyBox} tabIndex={-1} className="outline-none">
            <ChangeHistory title={`Historique des prix : ${historyOf.name}`} entries={history.data}
              isPending={history.isPending} error={history.error} onClose={() => { setHistoryOf(null); backToOpener() }} />
          </div>
        )}
        {error ? (
          <p role="alert" className="text-red-800">{error.message}</p>
        ) : !data || !familyList.data ? (
          <p className="text-slate-600">Chargement…</p>
        ) : data.length === 0 ? (
          <p className="text-slate-600">Le catalogue est vide.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <TextField label="Rechercher une prestation" type="search" className="min-w-64 flex-1" autoComplete="off" placeholder="Nom, code ou famille : pédiatrie, EC-PEL…"
                value={query} onChange={(e) => setQuery(e.target.value)} />
              <div role="group" aria-label="Prestations à montrer" className="flex flex-wrap gap-1">
                {FILTERS.map((f) => (
                  <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
                    className="min-h-9 rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-(--mod) aria-pressed:border-(--mod) aria-pressed:bg-(--mod) aria-pressed:text-white">
                    {f.label} ({counts[f.value]})
                  </button>
                ))}
              </div>
            </div>
            <p role="status" className="text-sm text-slate-600">
              {searching ? (found === 0 ? 'Aucune prestation trouvée.' : found === 1 ? '1 prestation trouvée.' : `${found} prestations trouvées.`) : ''}
            </p>
            <div className="space-y-2">
              {shown.map((group) => {
                const items = itemsOf(group.code)
                const state = countStates(items)
                const holdsEntry = entering !== null && group.families.some((f) => f.code === entering)
                // Une recherche ouvre ce qu'elle trouve ; une saisie en cours reste visible.
                const isOpen = searching || holdsEntry || open.has(group.code)
                const bodyId = `categorie-${group.code || 'a-ranger'}`
                return (
                  <section key={group.code} aria-label={group.name} className="rounded-sm border border-slate-200">
                    <div className="flex flex-wrap items-center gap-2 pr-3">
                      <h2 className="min-w-0 flex-1">
                        <button type="button" aria-expanded={isOpen} aria-controls={bodyId} aria-disabled={searching || holdsEntry}
                          onClick={() => { if (!searching && !holdsEntry) toggleGroup(group.code) }}
                          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-sm px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-(--mod) aria-disabled:cursor-default aria-disabled:hover:bg-transparent">
                          <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-4 shrink-0 text-(--mod) transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                            <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <span className="font-semibold text-slate-800">{group.name}</span>{' '}
                          <span className="text-sm text-slate-600">
                            {state.all === 1 ? '1 prestation' : `${state.all} prestations`}
                            {state.to_price > 0 && ` · ${state.to_price} prix à fixer`}
                            {state.off > 0 && ` · ${state.off} désactivée${state.off > 1 ? 's' : ''}`}
                          </span>
                        </button>
                      </h2>
                      {canActivity && group.code !== '' && <ActivityButtons label={group.name} kind="group" items={items} onToggle={setTarget} />}
                    </div>
                    <div id={bodyId} hidden={!isOpen} className="space-y-5 px-4 pt-1 pb-4">
                      {isOpen && group.families.map((family) => (
                        <FamilySection key={family.code} family={family} all={itemsOf(group.code, family.code)}
                          rights={{ prices: canPrices, activity: canActivity }}
                          entering={entering === family.code}
                          onEnter={() => enterPrices(family.code)}
                          onDirty={setEntryDirty}
                          onClosePrices={() => setEntering(null)}
                          onPricesSaved={(text) => { setEntering(null); say(text) }}
                          onEdit={edit} onHistory={(item) => { rememberOpener(); setHistoryOf(item) }} onToggle={setTarget} />
                      ))}
                    </div>
                  </section>
                )
              })}
            </div>
          </>
        )}
        {/* Message en bas de l'écran : la personne garde sa place dans la liste. */}
        <div role="status" className="sticky bottom-3 z-10">
          {notice && (
            <div key={notice.seq} className="flex items-center gap-3 rounded-sm border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950 shadow-md">
              <p>{notice.text}</p>
              <button type="button" className="ml-auto font-medium underline" onClick={() => setNotice(null)}>Fermer</button>
            </div>
          )}
        </div>
      </div>
      {target && <ActivityDialog target={target} onClose={() => setTarget(null)} onDone={(text) => { setTarget(null); say(text) }} />}
    </ModulePage>
  )
}
