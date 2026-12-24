import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { AssetsPage } from '../components/Parts'
import { useAccountCheck, useAssetsToValidate, usePurchases } from '../hooks/useAssets'

/** Le registre et la comptabilité disent-ils la même chose, compte par compte ? */
export function AccountCheckPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const rows = useAccountCheck(facilityId)
  const purchases = usePurchases(facilityId, true)
  const waiting = useAssetsToValidate(facilityId)
  /** Ce que SIGAP sait déjà d'un écart. */
  const causes = (accountId: string, difference: number) => {
    const left = purchases.data?.filter((l) => l.account_id === accountId) ?? []
    const sum = (ignored: boolean) => left.filter((l) => (l.ignored_reason !== null) === ignored).reduce((total, l) => total + l.remaining_amount, 0)
    const known = [
      { label: 'à inscrire', amount: sum(false), to: '/immobilisations/a-inscrire' },
      { label: 'en fiches à valider', amount: waiting.data?.filter((a) => a.asset_account_id === accountId).reduce((total, a) => total + a.cost, 0) ?? 0, to: '/immobilisations/a-valider' },
      { label: 'laissés hors du registre, à reclasser si ce n’est pas fait', amount: sum(true), to: '/immobilisations/a-inscrire?hors=1' },
    ].filter((x) => x.amount > 0)
    return { known, rest: difference - known.reduce((total, x) => total + x.amount, 0) }
  }
  return (
    <AssetsPage title="contrôle avec la comptabilité">
      <div className="space-y-3">
        <Hint>
          <p>Pour chaque compte, le solde en comptabilité doit être égal au registre : la valeur d’achat des biens, et pour les comptes 28, leurs amortissements.</p>
          <p>Un écart vient d’un achat pas encore inscrit, d’une fiche pas encore validée, d’un achat laissé hors du registre sans être reclassé, ou d’une écriture passée à la main.</p>
        </Hint>
        <Loaded query={rows}>
          {(data) => data.length === 0 ? <p className="text-slate-600">Aucun compte d’immobilisation n’est utilisé.</p> : (
            <table aria-label="Contrôle par compte" className="w-full max-w-4xl text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-medium">Compte</th>
                  <th className="py-2 pr-3 text-right font-medium">En comptabilité</th>
                  <th className="py-2 pr-3 text-right font-medium">Au registre</th>
                  <th className="py-2 pr-3 text-right font-medium">Écart</th>
                  <th className="py-2 font-medium">Résultat</th>
                </tr>
              </thead>
              <tbody>
                {data.map((c) => {
                  const { known, rest } = causes(c.account_id, c.difference)
                  return (
                    <tr key={c.account_id} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3"><Link className="text-(--mod) underline" to={`/comptabilite/grand-livre?compte=${c.account_number}`}>{c.account_number} {c.account_name}</Link></td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(c.ledger_balance)}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(c.register_balance)}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{c.difference === 0 ? '' : formatNumber(c.difference)}</td>
                      <td className="py-1.5">
                        {c.difference === 0 ? <Badge tone="green">Égal</Badge> : <Badge tone="amber">Écart à expliquer</Badge>}
                        {c.difference !== 0 && known.map((x) => <div key={x.to} className="text-xs">{formatNumber(x.amount)} <Link className="text-(--mod) underline" to={x.to}>{x.label}</Link></div>)}
                        {c.difference !== 0 && known.length > 0 && rest !== 0 && <div className="text-xs">{formatNumber(rest)} à chercher dans les écritures</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </Loaded>
        <p className="text-xs text-slate-600">Montants en FCFA. Les amortissements (comptes 28) sont en négatif.</p>
      </div>
    </AssetsPage>
  )
}
