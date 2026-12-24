import { useId, useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { accountText, findAccount, postingAccounts } from '@/modules/accounting/components/entryChecks'
import { AccountInput, AccountOptions } from '@/modules/accounting/components/Fields'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { useAccounts } from '@/modules/accounting/hooks/useAccounting'
import type { AccountRow } from '@/modules/accounting/types'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { fold, numberInput } from '@/modules/purchasing/components/purchasingChecks'
import { lifeFields, lifeMonths } from '../components/assetChecks'
import { lifeText, METHOD_LABELS, options, rateText } from '../components/assetDisplay'
import { AssetsPage } from '../components/Parts'
import { useCategories, useSaveCategory } from '../hooks/useAssets'
import type { Category, Method } from '../types'

/** Code interne tiré du nom ; `taken` : codes déjà pris. */
function codeOf(name: string, taken: string[]): string {
  const base = fold(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+|_+$/g, '').slice(0, 17) || 'FAMILLE'
  let code = base
  for (let n = 2; taken.includes(code); n += 1) code = `${base}_${n}`
  return code
}

function CategoryForm({ category, accounts, codes, onDone }: { category: Category | null; accounts: AccountRow[]; codes: string[]; onDone: () => void }) {
  // La version lue à l'ouverture : la base refuse si un collègue l'a changée entre-temps.
  const [c] = useState(category)
  const assetList = useId()
  const depreciationList = useId()
  const usable = postingAccounts(accounts)
  const assetAccounts = usable.filter((a) => /^2[1-4]/.test(a.account_number) && !/^2[1-4]9/.test(a.account_number))
  const depreciationAccounts = usable.filter((a) => a.account_number.startsWith('28'))
  const [name, setName] = useState(c?.name ?? '')
  const [asset, setAsset] = useState(c ? accountText({ account_number: c.asset_account_number, account_name: c.asset_account_name }) : '')
  const [depreciation, setDepreciation] = useState(c?.depreciation_account_number ? accountText({ account_number: c.depreciation_account_number, account_name: c.depreciation_account_name ?? '' }) : '')
  const [method, setMethod] = useState<string>(c?.default_method ?? 'LINEAR')
  const [life, setLife] = useState(lifeFields(c?.default_life_months ?? null))
  const [active, setActive] = useState(c?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveCategory()
  const inFlight = useRef(false)
  const message = error ?? save.error?.message
  const none = method === 'NONE'
  function submit() {
    if (inFlight.current) return
    const assetAccount = findAccount(asset, assetAccounts)
    const depreciationAccount = none ? null : findAccount(depreciation, depreciationAccounts)
    const months = none ? null : lifeMonths(life)
    if (!name.trim()) return setError('Donnez un nom à la famille.')
    if (!assetAccount) return setError('Choisissez dans la liste le compte du bien (21 à 24, sauf les comptes « en cours »).')
    if (!method) return setError('Choisissez le mode d’amortissement.')
    if (!none && !depreciationAccount) return setError('Choisissez dans la liste le compte d’amortissement (28).')
    if (!none && (!months || months > 1200)) return setError('Indiquez la durée, de 1 mois à 100 ans.')
    if (method === 'DECLINING' && (months ?? 0) < 36) return setError('Le mode dégressif demande une durée d’au moins 3 ans.')
    setError(null)
    inFlight.current = true
    save.mutateAsync({
      id: c?.id ?? null, code: c?.code ?? codeOf(name, codes), name, assetAccountId: assetAccount.id, depreciationAccountId: depreciationAccount?.id ?? null,
      method: method as Method, lifeMonths: months, isActive: active, updatedAt: c?.updated_at ?? null,
    }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }
  return (
    <form noValidate aria-label={c ? `Modifier ${c.name}` : 'Nouvelle famille'} className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <AccountOptions id={assetList} accounts={assetAccounts} />
      <AccountOptions id={depreciationList} accounts={depreciationAccounts} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom de la famille" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Mode" placeholder="Choisir" value={method} options={options(METHOD_LABELS)} onChange={(e) => setMethod(e.target.value)} />
        <AccountInput visibleLabel label="Compte du bien" listId={assetList} value={asset} onChange={setAsset} />
        {!none && <AccountInput visibleLabel label="Compte d’amortissement" listId={depreciationList} value={depreciation} onChange={setDepreciation} />}
        {!none && (
          <div className="flex gap-2">
            <TextField label="Durée (ans)" inputMode="numeric" value={life.years} onChange={(e) => setLife({ ...life, years: numberInput(e.target.value) })} />
            <TextField label="et mois" inputMode="numeric" value={life.months} onChange={(e) => setLife({ ...life, months: numberInput(e.target.value) })} />
          </div>
        )}
      </div>
      {c && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Proposée dans les nouvelles fiches</label>}
      <p className="text-sm">Les fiches déjà faites gardent leur compte et leur durée : seules les prochaines suivent ce réglage.</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Familles de biens : compte, mode et durée proposés dans les fiches. */
export function CategoriesPage() {
  const canRecord = useCan('asset.record')
  const categories = useCategories()
  const accounts = useAccounts()
  const [open, setOpen] = useState<string | null>(null)
  const failed = [categories, accounts].find((q) => q.isError)
  const query = { data: categories.data && accounts.data ? { rows: categories.data, accounts: accounts.data } : undefined, isError: failed !== undefined, error: failed?.error ?? null }
  return (
    <AssetsPage title="familles et durées">
      <div className="space-y-3">
        <Hint><p>La famille donne à chaque nouvelle fiche son compte et sa durée d’amortissement. Les durées proposées sont celles d’usage : faites-les confirmer par votre expert-comptable.</p></Hint>
        <Loaded query={query}>
          {({ rows, accounts: all }) => {
            const codes = rows.map((c) => c.code)
            const edited = rows.find((c) => c.id === open) ?? null
            return (
              <>
                {canRecord && open === null && <Button onClick={() => setOpen('new')}>Ajouter une famille</Button>}
                {open !== null && <CategoryForm key={open} category={edited} accounts={all} codes={codes} onDone={() => setOpen(null)} />}
                <table aria-label="Familles" className="w-full max-w-5xl text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      <th className="py-2 pr-3 font-medium">Famille</th><th className="py-2 pr-3 font-medium">Compte du bien</th><th className="py-2 pr-3 font-medium">Compte d’amortissement</th>
                      <th className="py-2 pr-3 font-medium">Mode</th><th className="py-2 pr-3 font-medium">Durée</th><th className="py-2 pr-3 text-right font-medium">Taux par an</th><th className="py-2"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100">
                        <td className="py-1.5 pr-3 font-medium">{c.name} {!c.is_active && <Badge tone="slate">Retirée</Badge>}</td>
                        <td className="py-1.5 pr-3">{c.asset_account_number} {c.asset_account_name}</td>
                        <td className="py-1.5 pr-3">{c.depreciation_account_number ? `${c.depreciation_account_number} ${c.depreciation_account_name}` : '—'}</td>
                        <td className="py-1.5 pr-3">{METHOD_LABELS[c.default_method]}</td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">{lifeText(c.default_life_months) || '—'}</td>
                        <td className="py-1.5 pr-3 text-right whitespace-nowrap">{rateText(c.default_method, c.default_life_months) || '—'}</td>
                        <td className="py-1.5 text-right">{canRecord && <button type="button" className="text-(--mod) underline" aria-label={`Modifier ${c.name}`} onClick={() => setOpen(c.id)}>Modifier</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )
          }}
        </Loaded>
      </div>
    </AssetsPage>
  )
}
