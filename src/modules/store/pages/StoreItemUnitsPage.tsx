import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ItemUnitsForm } from '../components/ItemUnitsForm'
import { UnitSummary } from '../components/UnitSummary'
import { SettingsPage } from '../components/SettingsParts'
import { equivalenceText } from '../components/units'
import { useItemSheet, useUnits } from '../hooks/useStoreSettings'
import type { ItemSheet, UnitRow } from '../types'

function Sheet({ sheet, units }: { sheet: ItemSheet; units: UnitRow[] }) {
  const [editing, setEditing] = useState(false)
  const pharmacist = useCan('pharmacy.view')
  const storekeeper = useCan('store.view')
  return (
    <div className="space-y-5">
      {editing ? <ItemUnitsForm sheet={sheet} units={units} onDone={() => setEditing(false)} /> : (
        <>
          <UnitSummary sheet={sheet} />
          {sheet.can_edit ? <Button variant="outline" icon="edit" onClick={() => setEditing(true)}>Modifier les unités</Button>
            : <p className="text-sm text-slate-700">{sheet.kind === 'MEDICAL' ? 'Les unités d’un produit médical sont tenues par le pharmacien.' : 'Les unités d’une fourniture sont tenues par le magasinier.'}</p>}
        </>
      )}
      {sheet.past.length > 0 && (
        <section aria-labelledby="anciennes" className="space-y-1">
          <h2 id="anciennes" className="font-semibold text-(--mod)">Valeurs d’avant</h2>
          <ul className="list-disc pl-5 text-sm text-slate-700">
            {sheet.past.map((p) => <li key={`${p.text}-${p.to}`}>{equivalenceText(p.text)}, du {formatDate(p.from.slice(0, 10))} au {formatDate(p.to.slice(0, 10))}</li>)}
          </ul>
        </section>
      )}
      <p className="flex flex-wrap gap-4 text-sm">
        <Link className="underline" to={storekeeper ? '/magasin/parametres/unites?vue=articles' : '/magasin/parametres/unites'}>← Toutes les unités</Link>
        {storekeeper && <Link className="underline" to={`/magasin/articles/${sheet.item_id}`}>Fiche de l’article</Link>}
        {pharmacist && sheet.product_id && <Link className="underline" to={`/pharmacie/produits/${sheet.product_id}`}>Fiche du produit à la pharmacie</Link>}
      </p>
    </div>
  )
}

/** Unités d'un article : ce que contient chacun de ses conditionnements. */
export function StoreItemUnitsPage() {
  const { itemId = '' } = useParams()
  const sheet = useItemSheet({ itemId })
  const units = useUnits()
  return (
    <SettingsPage title={sheet.data ? `unités de ${sheet.data.name}` : 'unités de l’article'}>
      <Loaded query={sheet}>{(s) => <Loaded query={units}>{(u) => <Sheet sheet={s} units={u} />}</Loaded>}</Loaded>
    </SettingsPage>
  )
}
