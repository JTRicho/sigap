import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import type { CatalogItem } from '@/modules/cash/types'
import { useServiceUses, useSetServicesActive } from '../../hooks/useFinance'

/** Ce qu'on active ou désactive : une prestation, une famille ou une catégorie entière. */
export interface ActivityTarget {
  /** « Consultation pédiatrique », « Pédiatrie », « Chirurgie »… */
  label: string
  kind: 'service' | 'family' | 'group'
  items: CatalogItem[]
  active: boolean
}

const count = (n: number) => (n === 1 ? '1 prestation' : `${n} prestations`)
const WHERE = { service: '', family: 'de la famille ', group: 'de la catégorie ' }

/** Confirmation avant d'activer ou de désactiver, avec ce que cela change ailleurs. */
export function ActivityDialog({ target, onClose, onDone }: { target: ActivityTarget; onClose: () => void; onDone: (text: string) => void }) {
  const { active, items, kind, label } = target
  const change = useSetServicesActive()
  const uses = useServiceUses(!active)
  const used = items.filter((i) => uses.data?.has(i.id))
  const verb = active ? 'Activer' : 'Désactiver'
  const linked = items.some((i) => ['LABORATORY', 'IMAGING', 'SURGERY'].includes(i.category))
  const unpriced = items.filter((i) => i.price_to_set).length

  function confirm() {
    change
      .mutateAsync({ ids: items.map((i) => i.id), active })
      .then((n) => onDone(n === 0 ? 'Rien à changer : c’était déjà fait.' : kind === 'service'
        ? `« ${label} » est ${active ? 'activée' : 'désactivée'}.`
        : `${count(n)} ${active ? (n > 1 ? 'activées' : 'activée') : n > 1 ? 'désactivées' : 'désactivée'} dans « ${label} ».`))
      .catch(() => undefined) // le refus s'affiche dans la fenêtre
  }

  return (
    <Dialog title={kind === 'service' ? `${verb} « ${label} »` : `${verb} ${count(items.length)}`} color="finance" locked={change.isPending} onClose={onClose}>
      <div className="space-y-3 text-sm text-slate-800">
        {kind !== 'service' && <p>
          {active
            ? <>Toutes les prestations désactivées {WHERE[kind]}« {label} » sont concernées, même celles désactivées il y a longtemps.</>
            : <>Toutes les prestations actives {WHERE[kind]}« {label} » sont concernées, avec ou sans prix, même celles que la recherche ne montre pas.</>}
        </p>}
        {active ? (
          <p>
            {kind === 'service' ? 'Elle sera de nouveau proposée' : 'Elles seront de nouveau proposées'}
            {linked ? ', ainsi que les examens et interventions désactivés en même temps' : ''}.
            {unpriced > 0 && ` ${unpriced === items.length && unpriced === 1 ? 'Son prix reste' : `${count(unpriced)} : prix`} à fixer avant de pouvoir facturer.`}
          </p>
        ) : (
          <>
            <p>
              {kind === 'service' ? 'Elle ne sera plus proposée' : 'Elles ne seront plus proposées'} dans la clinique
              {linked ? ', et les examens ou interventions liés ne pourront plus être demandés' : ''}. Les factures déjà faites ne changent pas.
              Vous pourrez réactiver à tout moment.
            </p>
            <p>Une demande déjà faite mais pas encore facturée ne pourra pas être encaissée tant que la prestation reste désactivée.</p>
            {uses.isPending && <p role="status" className="text-slate-600">Vérification de l’utilisation…</p>}
            {uses.isError && <p role="alert" className="text-red-800">Impossible de vérifier si une prestation est facturée d’office : {uses.error.message}</p>}
            {used.length > 0 && (
              <div className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-amber-950">
                <p className="font-semibold">Attention, déjà utilisé dans la clinique :</p>
                <ul className="mt-1 list-disc pl-5">
                  {used.map((i) => <li key={i.id}>« {i.name} » : {uses.data?.get(i.id)}</li>)}
                </ul>
                <p className="mt-1">Choisissez d’abord une autre prestation pour cet usage, sinon la caisse ou l’accueil sera bloqué.</p>
              </div>
            )}
          </>
        )}
        {change.error && <p role="alert" className="text-red-800">{change.error.message}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="module" onClick={confirm} disabled={change.isPending || (!active && uses.isPending)}>{verb}</Button>
          <Button variant="outline" data-autofocus onClick={onClose} disabled={change.isPending}>Annuler</Button>
        </div>
      </div>
    </Dialog>
  )
}
