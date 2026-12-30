import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { Icon } from '@/core/ui/Icon'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { CodeRulesForm, LocationForm } from '../components/LocationForms'
import { branch, flattenTree, homePlace, LEVELS, searchLocations } from '../components/locations'
import { SettingsPage } from '../components/SettingsParts'
import { useStock } from '../hooks/useStore'
import { useCodeRules, useLocationContents, useLocationCounts, useLocationPlan, useLocations, usePutAway, useSetLocationActive } from '../hooks/useStoreSettings'
import type { ContentRow, LocationRow } from '../types'

/** Choix « à ranger » dans l'adresse. */
const UNPLACED = 'a-ranger'
/** Lignes de contenu affichées d'abord. */
const SHOWN = 50

function Contents({ rows, showCode, empty, goesTo }: { rows: ContentRow[]; showCode: boolean; empty: string; goesTo?: (itemId: string) => string | null }) {
  const [all, setAll] = useState(false)
  if (rows.length === 0) return <p className="text-sm text-slate-600">{empty}</p>
  return (
    <>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
          <th className="py-1 pr-3 font-medium">Article</th>{goesTo && <th className="py-1 pr-3 font-medium">Ira à</th>}{showCode && <th className="py-1 pr-3 font-medium">Emplacement</th>}<th className="py-1 pr-3 font-medium">Lot</th><th className="py-1 text-right font-medium">Quantité</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
            <tr key={`${r.lot_id}:${r.location_id}`} className="align-top">
              <td className="py-1.5 pr-3"><Link className="text-(--mod) underline" to={`/magasin/articles/${r.item_id}`}>{r.item_name}</Link>{!r.usable && <> <Badge tone="red">Ne sort plus</Badge></>}</td>
              {goesTo && <td className="py-1.5 pr-3">{goesTo(r.item_id) ? <span className="font-mono text-xs">{goesTo(r.item_id)}</span> : <span className="text-amber-900">aucun emplacement prévu</span>}</td>}
              {showCode && <td className="py-1.5 pr-3 font-mono text-xs">{r.location_code}</td>}
              <td className="py-1.5 pr-3">{r.batch_number ?? '—'}{r.expiry_date && <div className="text-xs text-slate-600">périme le {formatDate(r.expiry_date)}</div>}</td>
              <td className="py-1.5 text-right tabular-nums">{formatQty(r.quantity, r.unit_label)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!all && rows.length > SHOWN && <Button variant="outline" onClick={() => setAll(true)}>Voir les {rows.length} lignes</Button>}
    </>
  )
}

/** Ce qui est entré sans emplacement : à ranger lot par lot, ou d'un coup à l'emplacement prévu de chaque article (le sien, sinon celui de sa catégorie). */
function Unplaced({ facilityId, locations }: { facilityId: string; locations: LocationRow[] }) {
  const contents = useLocationContents(facilityId, null)
  const putAway = usePutAway()
  const stock = useStock(facilityId)
  const goesTo = (itemId: string) => locations.find((l) => l.id === homePlace(itemId, stock.data, locations))?.full_code ?? null
  const [asked, setAsked] = useState(false)
  return (
    <section aria-label="À ranger" className="space-y-3">
      <h2 className="font-semibold text-(--mod)">À ranger</h2>
      <p className="text-sm">Ces articles sont au magasin, mais SIGAP ne sait pas où. Ouvrez un article pour choisir son emplacement principal et ranger ses lots. Sans emplacement principal, il va à celui de sa catégorie.</p>
      {stock.isError && <ErrorText>{stock.error.message}</ErrorText>}
      <Loaded query={contents}>{(rows) => {
        const ready = rows.filter((r) => goesTo(r.item_id)).length
        return (
        <>
          {ready > 0 && (asked ? (
            <div className="space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
              <p><strong>{ready === 1 ? '1 lot sera rangé' : `${ready} lots seront rangés`}</strong> à l’endroit indiqué dans la colonne « Ira à ». Vérifiez que c’est bien là qu’ils se trouvent.{ready < rows.length && ` ${rows.length - ready === 1 ? 'Le dernier restera' : `Les ${rows.length - ready} autres resteront`} à ranger.`}</p>
              <div className="flex gap-2">
                <Button variant="module" disabled={putAway.isPending} onClick={() => putAway.mutate(facilityId, { onSuccess: () => setAsked(false) })}>{putAway.isPending ? 'Envoi…' : 'Oui, tout ranger'}</Button>
                {!putAway.isPending && <Button variant="outline" onClick={() => setAsked(false)}>Revenir</Button>}
              </div>
            </div>
          ) : <Button variant="module" onClick={() => { putAway.reset(); setAsked(true) }}>Tout ranger aux emplacements prévus…</Button>)}
          {putAway.isSuccess && <p role="status" className="text-sm font-medium">{putAway.data === 0 ? 'Rien n’a été rangé : ni ces articles ni leur catégorie n’ont d’emplacement prévu.' : putAway.data === 1 ? '1 lot rangé.' : `${putAway.data} lots rangés.`}</p>}
          {putAway.error && <ErrorText>{putAway.error.message}</ErrorText>}
          <Contents rows={rows} showCode={false} goesTo={stock.data ? goesTo : undefined} empty="Tout est rangé." />
        </>
        )
      }}</Loaded>
    </section>
  )
}

function Detail({ location, locations, facilityId, onOpen }: { location: LocationRow; locations: LocationRow[]; facilityId: string; onOpen: (id: string) => void }) {
  const navigate = useNavigate()
  const contents = useLocationContents(facilityId, location.id)
  const plan = useLocationPlan(facilityId, location.id)
  const setActive = useSetLocationActive()
  const [mode, setMode] = useState<'add' | 'edit' | 'close' | null>(null)
  const inside = branch(locations, location.id).filter((l) => l.is_active)
  const primaries = plan.data?.filter((p) => p.is_primary) ?? []
  const change = (active: boolean, reason: string) => setActive.mutateAsync({ id: location.id, active, reason, expectedUpdatedAt: location.updated_at })
  return (
    <section aria-label={location.full_code} className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-(--mod)"><span className="font-mono">{location.full_code}</span> {!location.is_active && <Badge tone="slate">Désactivé</Badge>}</h2>
        <p className="text-sm">{LEVELS[location.level]} · {location.name}</p>
        {location.description && <p className="text-sm text-slate-700">{location.description}</p>}
      </div>
      {mode === 'close' ? (
        <ReasonForm title={`Désactiver ${location.full_code}`} label="Pourquoi le désactiver" placeholder="ex. étagère démontée" submitLabel="Désactiver" missing="Indiquez pourquoi cet emplacement est désactivé."
          warning={`On ne pourra plus rien y ranger. Son historique reste, et vous pourrez le remettre en service.${primaries.length === 0 ? '' : ` Attention, c’est l’emplacement principal de ${primaries.length === 1 ? '1 article' : `${primaries.length} articles`} : ${primaries.slice(0, 5).map((p) => p.item_name).join(', ')}${primaries.length > 5 ? '…' : ''}. Choisissez-leur ensuite un autre emplacement.`}`} onDone={() => { setMode(null); setActive.reset() }}
          action={{ mutateAsync: (reason) => change(false, reason), isPending: setActive.isPending, error: setActive.error }} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {location.is_active && location.level < 6 && <Button variant="module" icon="plus" onClick={() => setMode('add')}>Ajouter dedans</Button>}
          <Button variant="outline" icon="edit" onClick={() => setMode('edit')}>Modifier</Button>
          {location.is_active && <Button variant="outline" onClick={() => navigate('/magasin/parametres/etiquettes', { state: { ids: inside.map((l) => l.id) } })}>{inside.length > 1 ? `Imprimer les ${inside.length} étiquettes` : 'Imprimer l’étiquette'}</Button>}
          {location.is_active ? <Button variant="outline" onClick={() => { setActive.reset(); setMode('close') }}>Désactiver…</Button>
            : <Button variant="outline" disabled={setActive.isPending} onClick={() => { change(true, '').catch(() => undefined) }}>Remettre en service</Button>}
        </div>
      )}
      {mode !== 'close' && setActive.error && <ErrorText>{setActive.error.message}</ErrorText>}
      <div className="space-y-2">
        <h3 className="font-semibold">Rangé ici{inside.length > 1 && ', sous-emplacements compris'}</h3>
        <Loaded query={contents}>{(rows) => <Contents rows={rows} showCode={rows.some((r) => r.location_id !== location.id)} empty="Rien n’est rangé ici." />}</Loaded>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Articles prévus ici</h3>
        <Loaded query={plan}>{(rows) => (rows.length === 0 ? <p className="text-sm text-slate-600">Aucun. L’emplacement prévu se choisit sur la fiche de l’article.</p> : (
          <ul className="list-disc pl-5 text-sm">
            {rows.map((p) => <li key={p.item_id}><Link className="text-(--mod) underline" to={`/magasin/articles/${p.item_id}`}>{p.item_name}</Link>{!p.is_primary && ' (emplacement secondaire)'}</li>)}
          </ul>
        ))}</Loaded>
      </div>
      {(mode === 'add' || mode === 'edit') && (
        <Dialog color="store" title={mode === 'add' ? 'Nouvel emplacement' : `Modifier ${location.full_code}`} onClose={() => setMode(null)}>
          <LocationForm parent={mode === 'add' ? location : null} location={mode === 'edit' ? location : null} onCancel={() => setMode(null)}
            onDone={(saved) => { setMode(null); onOpen(saved.id) }} />
        </Dialog>
      )}
    </section>
  )
}

function Locations({ locations, facilityId }: { locations: LocationRow[]; facilityId: string }) {
  const counts = useLocationCounts(facilityId)
  const rules = useCodeRules(facilityId)
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [withInactive, setWithInactive] = useState(false)
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [dialog, setDialog] = useState<'store' | 'rules' | null>(null)
  const chosen = params.get('lieu')
  const selected = locations.find((l) => l.id === chosen)
  // Pendant une recherche, tout est déplié.
  const nodes = flattenTree(searchLocations(locations, search, withInactive), search.trim() ? new Set() : folded)
  const perPlace = new Map(counts.data?.map((c) => [c.location_id, c.item_count]))
  const toPutAway = perPlace.get(null) ?? 0
  const open = (id: string) => setParams({ lieu: id }, { replace: true })
  const toggle = (id: string) => setFolded((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const row = (active: boolean) => `flex min-w-0 flex-1 items-baseline gap-2 rounded-sm px-2 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-(--mod) ${active ? 'bg-[color-mix(in_oklab,var(--mod)_15%,white)] font-semibold' : 'hover:bg-slate-50'}`
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(20rem,26rem)_1fr]">
      <div className="space-y-3">
        <TextField label="Chercher un emplacement" type="search" value={search} placeholder="code, nom, ou QR code scanné" onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withInactive} onChange={(e) => setWithInactive(e.target.checked)} />Montrer aussi les emplacements désactivés</label>
        {counts.isError && <ErrorText>{`Le nombre d’articles rangés et à ranger ne s’affiche pas : ${counts.error.message}`}</ErrorText>}
        {toPutAway > 0 && (
          <button type="button" aria-current={chosen === UNPLACED || undefined} className={`w-full ${row(chosen === UNPLACED)} border border-amber-300 bg-amber-50 text-amber-950`} onClick={() => open(UNPLACED)}>
            <Icon name="alert" className="size-4 shrink-0 self-center" />À ranger<span className="ml-auto">{toPutAway} {toPutAway > 1 ? 'articles' : 'article'}</span>
          </button>
        )}
        {nodes.length === 0 ? <p className="text-sm text-slate-600">{locations.length === 0 ? 'Aucun emplacement. Commencez par créer votre magasin.' : 'Aucun emplacement ne correspond.'}</p> : (
          <ul aria-label="Emplacements" className="border-y border-slate-200 py-1">
            {nodes.map(({ location: l, depth, hasChildren }) => (
              <li key={l.id} className="flex items-center" style={{ paddingLeft: `${depth * 1.1}rem` }}>
                {hasChildren && !search.trim() ? (
                  <button type="button" aria-expanded={!folded.has(l.id)} aria-label={`${folded.has(l.id) ? 'Ouvrir' : 'Fermer'} ${l.full_code}`} className="size-6 shrink-0 text-slate-600" onClick={() => toggle(l.id)}>{folded.has(l.id) ? '▸' : '▾'}</button>
                ) : <span className="size-6 shrink-0" />}
                <button type="button" aria-current={l.id === chosen || undefined} aria-label={`${l.full_code} · ${l.name}`} title={l.full_code} className={row(l.id === chosen)} onClick={() => open(l.id)}>
                  <span className="shrink-0 font-mono text-xs text-(--mod)">{l.code}</span>
                  <span className={`truncate ${l.is_active ? '' : 'text-slate-500 line-through'}`}>{l.name}</span>
                  {(perPlace.get(l.id) ?? 0) > 0 && <span className="ml-auto shrink-0 text-xs font-normal text-slate-600">{perPlace.get(l.id)} art.</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon="plus" onClick={() => setDialog('store')}>Nouveau magasin</Button>
          <Button variant="outline" disabled={!rules.data} onClick={() => setDialog('rules')}>Règles des codes…</Button>
        </div>
        {rules.isError && <ErrorText>{rules.error.message}</ErrorText>}
      </div>
      <div>
        {chosen === UNPLACED ? <Unplaced facilityId={facilityId} locations={locations} />
          : selected ? <Detail key={selected.id} location={selected} locations={locations} facilityId={facilityId} onOpen={open} />
            : <p className="text-sm text-slate-600">Choisissez un emplacement pour voir ce qu’il contient, y ajouter une zone, un rayonnage, une étagère ou un casier, ou imprimer son étiquette.</p>}
      </div>
      {dialog === 'store' && (
        <Dialog color="store" title="Nouveau magasin" onClose={() => setDialog(null)}>
          <LocationForm parent={null} location={null} onCancel={() => setDialog(null)} onDone={(saved) => { setDialog(null); open(saved.id) }} />
        </Dialog>
      )}
      {dialog === 'rules' && rules.data && <Dialog color="store" size="lg" title="Règles des codes" onClose={() => setDialog(null)}><CodeRulesForm initial={rules.data} onDone={() => setDialog(null)} /></Dialog>}
    </div>
  )
}

/** Organisation physique du magasin : l'arbre des emplacements à gauche, celui qu'on regarde à droite. */
export function StoreLocationsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const locations = useLocations(facilityId)
  return <SettingsPage title="organisation physique"><Loaded query={locations}>{(data) => <Locations locations={data} facilityId={facilityId} />}</Loaded></SettingsPage>
}
