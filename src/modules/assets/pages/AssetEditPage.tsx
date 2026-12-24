import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { descriptionValues, draftOf, draftValues } from '../components/assetChecks'
import { AssetForm, type FormContext } from '../components/AssetForm'
import { AssetsPage } from '../components/Parts'
import { useAsset, useUpdateAsset } from '../hooks/useAssets'
import { toOther, useFormLists } from '../hooks/useFormContext'
import type { Asset, PurchaseLine } from '../types'

/** Ce qui reste à inscrire, sans compter ce que cette fiche prend elle-même. */
function contextOf(a: Asset, purchases: PurchaseLine[]): Pick<FormContext, 'available' | 'others'> {
  // Une fiche refusée ne compte plus sur ses achats : leur reste est déjà entier.
  const own = (lineId: string) => (a.status === 'TO_VALIDATE' ? a.sources.find((s) => s.entry_line_id === lineId)?.amount ?? 0 : 0)
  const left = (lineId: string) => (purchases.find((l) => l.entry_line_id === lineId)?.remaining_amount ?? 0) + own(lineId)
  const mine = a.sources.filter((s) => s.entry_line_id !== a.source_line_id)
  const same = purchases.filter((l) => l.ignored_reason === null && l.account_id === a.asset_account_id && l.entry_line_id !== a.source_line_id && !mine.some((s) => s.entry_line_id === l.entry_line_id))
  return {
    available: left(a.source_line_id),
    others: [
      ...mine.map((s) => ({ id: s.entry_line_id, reference: s.document_reference, description: s.description, date: s.document_date, available: left(s.entry_line_id) })),
      ...same.map(toOther),
    ],
  }
}

function EditForm({ asset, lists }: { asset: Asset; lists: Omit<FormContext, 'accountId' | 'accountNumber' | 'accountName' | 'isOpening' | 'available' | 'others'> & { purchases: PurchaseLine[] } }) {
  // La version lue à l'ouverture reste celle qu'on corrige : la base refuse si un collègue l'a changée entre-temps.
  const [a] = useState(asset)
  const update = useUpdateAsset()
  const navigate = useNavigate()
  const page = `/immobilisations/biens/${a.id}`
  const active = a.status === 'ACTIVE'
  const { purchases, ...context } = lists
  const parents = context.parents.filter((p) => p.asset_id !== a.id)
  const draft = draftOf(a)
  // L'équipement principal a quitté le registre : la liste dirait « Non » alors que la fiche l'enverrait encore.
  const orphan = draft.parentId !== '' && !parents.some((p) => p.asset_id === draft.parentId)
  const initial = orphan ? { ...draft, parentId: '' } : draft
  return (
    <div className="space-y-4">
      {active
        ? <p className="max-w-4xl text-sm">Cette fiche est validée : sa valeur et son amortissement ne changent plus ici. Pour une nouvelle durée, demandez une révision depuis la fiche.</p>
        : a.decision_note && <p className="max-w-4xl text-sm">Motif du refus : « {a.decision_note} ». Une fois corrigée, la fiche repart au directeur financier.</p>}
      {!active && a.sources.length > 1 && <p className="text-sm">La valeur de {formatFcfa(a.cost)} vient de {a.sources.length} achats.</p>}
      {!active && orphan && <p className="max-w-4xl text-sm text-amber-900">L’équipement principal de ce bien n’est plus au registre : « Partie d’un autre bien ? » est remis à « Non ». Choisissez-en un autre au besoin.</p>}
      <AssetForm initial={initial} single descriptionOnly={active} submitLabel={active ? 'Enregistrer' : 'Envoyer au directeur financier'} action={update} backTo={page}
        context={{
          ...context, parents, accountId: a.asset_account_id, accountNumber: a.account_number, accountName: a.account_name,
          isOpening: a.sources.find((s) => s.entry_line_id === a.source_line_id)?.is_opening ?? false, ...contextOf(a, purchases),
        }}
        onSubmit={async (d) => {
          await update.mutateAsync({ id: a.id, values: active ? descriptionValues(d) : draftValues(d)[0], updatedAt: a.updated_at })
          await navigate(page)
        }} />
    </div>
  )
}

/** Corriger une fiche : toute la fiche avant sa validation, sa description ensuite. */
export function AssetEditPage() {
  const { assetId = '' } = useParams()
  const { user } = useAuth()
  const asset = useAsset(assetId)
  const lists = useFormLists(true)
  const query = { ...lists, data: asset.isFetchedAfterMount && asset.data && lists.data ? { asset: asset.data, lists: lists.data } : undefined, isError: asset.isError || lists.isError, error: asset.error ?? lists.error }
  return (
    <AssetsPage title="corriger une fiche">
      <Loaded query={query}>
        {({ asset: a, lists: l }) => a.facility_id !== user?.facilityId
          ? <p className="text-slate-600">Ce bien appartient à un autre établissement : sa fiche se corrige depuis celui-ci.</p>
          : a.status === 'CANCELLED' || a.status === 'DISPOSED'
          ? <p className="text-slate-600">Ce bien n’est plus au registre : sa fiche ne change plus.</p>
          : <EditForm key={a.id} asset={a} lists={l} />}
      </Loaded>
    </AssetsPage>
  )
}
