import { useEffect, useRef } from 'react'
import { Button } from '@/core/ui/Button'
import { formatFcfa } from '@/modules/cash/components/money'
import type { CatalogItem } from '@/modules/cash/types'
import type { ActivityTarget } from './ActivityDialog'
import type { FamilyNode } from './catalogTree'
import { PriceEntry } from './PriceEntry'

export interface CatalogRights {
  prices: boolean
  activity: boolean
}

/** « Tout activer » et « Tout désactiver » d'une famille ou d'une catégorie : seulement ce qui change quelque chose. */
export function ActivityButtons({ label, kind, items, onToggle }: {
  label: string
  kind: 'family' | 'group'
  items: CatalogItem[]
  onToggle: (target: ActivityTarget) => void
}) {
  const what = kind === 'family' ? 'la famille' : 'la catégorie'
  return [true, false].map((active) => {
    const concerned = items.filter((i) => i.is_active !== active)
    return concerned.length > 0 && (
      <Button key={String(active)} variant="outline" aria-label={`${active ? 'Activer' : 'Désactiver'} ${what} ${label}`}
        onClick={() => onToggle({ label, kind, active, items: concerned })}>
        {active ? 'Tout activer' : 'Tout désactiver'}
      </Button>
    )
  })
}

function StateBadge({ item }: { item: CatalogItem }) {
  if (!item.is_active) return <span className="rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs text-slate-800">désactivée</span>
  if (item.price_to_set) return <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs text-amber-950">prix à fixer</span>
  return <span className="text-xs text-slate-700">proposée</span>
}

/** Une famille : ses prestations, et la saisie de tous ses prix à la fois. */
export function FamilySection({ family, all, rights, entering, onEnter, onClosePrices, onPricesSaved, onDirty, onEdit, onHistory, onToggle }: {
  /** Prestations trouvées par la recherche. */
  family: FamilyNode
  /** Toutes les prestations de la famille : c'est elles que « Tout désactiver » concerne. */
  all: CatalogItem[]
  rights: CatalogRights
  entering: boolean
  onEnter: () => void
  onClosePrices: () => void
  onPricesSaved: (text: string) => void
  onDirty: (dirty: boolean) => void
  onEdit: (item: CatalogItem) => void
  onHistory: (item: CatalogItem) => void
  onToggle: (target: ActivityTarget) => void
}) {
  // À la fermeture de la saisie, le clavier revient sur le bouton qui l'avait ouverte.
  const head = useRef<HTMLDivElement>(null)
  const wasEntering = useRef(entering)
  useEffect(() => {
    if (wasEntering.current && !entering) head.current?.querySelector('button')?.focus()
    wasEntering.current = entering
  }, [entering])
  return (
    <section aria-label={family.name} className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1">
        <h3 className="font-semibold text-slate-800">{family.name}</h3>
        <div ref={head} className="ml-auto flex flex-wrap gap-2">
          {rights.prices && !entering && (
            <Button variant="outline" onClick={onEnter} aria-label={`Saisir les prix de ${family.name}`}>Saisir les prix</Button>
          )}
          {rights.activity && !entering && all.length > 1 && <ActivityButtons label={family.name} kind="family" items={all} onToggle={onToggle} />}
        </div>
      </div>
      {entering ? (
        <PriceEntry title={family.name} items={family.items} onDone={onPricesSaved} onCancel={onClosePrices} onDirty={onDirty} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sr-only">
              <tr>
                <th>Code</th><th>Prestation</th>
                {rights.prices && <th>Prix</th>}
                <th>État</th><th>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {family.items.map((c) => (
                <tr key={c.id} className={c.is_active ? '' : 'text-slate-600'}>
                  <td className="w-28 py-1.5 pr-3 font-mono whitespace-nowrap">{c.code}</td>
                  <td className="py-1.5 pr-3">{c.name}{c.tax_rate > 0 && <span className="text-xs text-slate-600"> (taxe {String(c.tax_rate).replace('.', ',')} %)</span>}</td>
                  {rights.prices && (
                    <td className="w-44 py-1.5 pr-4 text-right whitespace-nowrap">
                      {c.price_to_set ? '—' : (
                        <>
                          <span className="block font-mono">{formatFcfa(c.unit_price)}</span>
                          <span className="block text-xs text-slate-600">assuré <span className="font-mono">{formatFcfa(c.insured_price)}</span></span>
                        </>
                      )}
                    </td>
                  )}
                  <td className="w-28 py-1.5 pr-3 whitespace-nowrap"><StateBadge item={c} /></td>
                  <td className="w-px space-x-2 py-1.5 text-right whitespace-nowrap">
                    {rights.prices && (
                      <>
                        <Button variant="outline" onClick={() => onEdit(c)} aria-label={`Modifier ${c.name}`}>Modifier</Button>
                        <Button variant="outline" onClick={() => onHistory(c)} aria-label={`Historique de ${c.name}`}>Historique</Button>
                      </>
                    )}
                    {rights.activity && (
                      <Button variant="outline" className="min-w-26" aria-label={`${c.is_active ? 'Désactiver' : 'Activer'} ${c.name}`}
                        onClick={() => onToggle({ label: c.name, kind: 'service', active: !c.is_active, items: [c] })}>
                        {c.is_active ? 'Désactiver' : 'Activer'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
