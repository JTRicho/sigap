import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { useCategories, useItemSheet, useSetItemCategory } from '../hooks/useStoreSettings'
import type { CategoryRow, ItemSheet } from '../types'
import { CategorySelect } from './CategorySelect'
import { categoryPath } from './storeDisplay'
import { UnitSummary } from './UnitSummary'

function Classification({ sheet, categories }: { sheet: ItemSheet; categories: CategoryRow[] }) {
  const save = useSetItemCategory()
  const [editing, setEditing] = useState<{ value: string; expectedUpdatedAt: string } | null>(null)
  const current = categories.find((c) => c.id === sheet.category_id)
  const root = current?.parent_id ?? current?.id
  const divided = categories.some((c) => c.parent_id === root && c.is_active)
  return (
    <div className="space-y-3">
      {editing ? (
        <form aria-label="Classer le produit" className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
          e.preventDefault()
          if (!save.isPending && editing.value) save.mutate({ itemId: sheet.item_id, categoryId: editing.value, expectedUpdatedAt: editing.expectedUpdatedAt }, { onSuccess: () => setEditing(null) })
        }}>
          <CategorySelect label="Sous-catégorie" className="w-96" categories={categories} kind="MEDICAL" root={root} value={editing.value} disabled={save.isPending} onChange={(value) => setEditing({ ...editing, value })} />
          <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
          {!save.isPending && <Button variant="outline" onClick={() => { setEditing(null); save.reset() }}>Revenir</Button>}
        </form>
      ) : (
        <p className="text-sm">
          Classé dans <strong>{categoryPath(categories, sheet.category_id)}</strong>{' '}
          {sheet.can_edit && divided && <button type="button" className="text-(--mod) underline" onClick={() => setEditing({ value: sheet.category_id, expectedUpdatedAt: sheet.updated_at })}>Changer</button>}
          {sheet.can_edit && !divided && <Link className="text-(--mod) underline" to="/magasin/parametres/categories">Créer des sous-catégories</Link>}
        </p>
      )}
      {save.error && <ErrorText>{save.error.message}</ErrorText>}
      <UnitSummary sheet={sheet} />
      {sheet.can_edit && <p className="text-sm"><Link className="text-(--mod) underline" to={`/magasin/parametres/unites/${sheet.item_id}`}>Régler les équivalences et l’unité de distribution</Link></p>}
    </div>
  )
}

/** Sur la fiche d'un produit de la pharmacie : son classement et ses unités, partagés avec le magasin. */
export function ProductClassification({ productId }: { productId: string }) {
  const allowed = useCan('pharmacy.view')
  return allowed ? <Shown productId={productId} /> : null
}

function Shown({ productId }: { productId: string }) {
  const sheet = useItemSheet({ productId })
  const categories = useCategories()
  return (
    <section aria-labelledby="classement" className="space-y-2">
      <h2 id="classement" className="font-semibold text-(--mod)">Classement et unités</h2>
      <Loaded query={sheet}>{(s) => <Loaded query={categories}>{(c) => <Classification sheet={s} categories={c} />}</Loaded>}</Loaded>
    </section>
  )
}
