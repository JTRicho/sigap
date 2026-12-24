import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { AUXILIARY_LABELS, CLASS_LABELS, usageLabel } from '../components/accountingDisplay'
import { accountText, findAccount, postingAccounts } from '../components/entryChecks'
import { AccountInput, AccountOptions } from '../components/Fields'
import { AccountingPage, Hint, Loaded } from '../components/Parts'
import { useAccounts, useSaveAccount, useSettings, useSetUsage, useUsages } from '../hooks/useAccounting'
import type { AccountRow, AuxiliaryType, Usage } from '../types'

function AccountForm({ account, onDone }: { account: AccountRow | null; onDone: () => void }) {
  const settings = useSettings()
  const [number, setNumber] = useState(account?.account_number ?? '')
  const [name, setName] = useState(account?.account_name ?? '')
  const [posting, setPosting] = useState(account?.allows_posting ?? true)
  const [type, setType] = useState(account?.auxiliary_type ?? '')
  const [active, setActive] = useState(account?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveAccount()
  const inFlight = useRef(false)
  const thirdParty = number.startsWith('4') && posting
  const length = settings.data?.account_number_length
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={account ? `Modifier le compte ${account.account_number}` : 'Nouveau compte'} className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!/^[1-8]\d{1,9}$/.test(number.trim())) return setError('Un numéro de compte a de 2 à 10 chiffres et commence par 1 à 8.')
      if (!account && posting && length && number.trim().length !== length) return setError(`Un nouveau compte a ${length} chiffres ici.`)
      if (!name.trim()) return setError('Donnez un nom au compte.')
      setError(null)
      inFlight.current = true
      save.mutateAsync({ id: account?.id ?? null, number: number.trim(), name, allowsPosting: posting, auxiliaryType: thirdParty ? type : '', isActive: active, expectedUpdatedAt: account?.updated_at ?? null })
        .then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <div className="grid gap-3 md:grid-cols-[10rem_1fr]">
        <TextField label="Numéro" autoFocus={account === null} value={number} maxLength={10} inputMode="numeric" disabled={account !== null} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} />
        <TextField label="Nom du compte" autoFocus={account !== null} value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
      </div>
      {!account && <p className="text-xs text-slate-600">Un nouveau compte prolonge un compte qui existe : 6221 prolonge 622.{length ? ` Il a ${length} chiffres.` : ''}</p>}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={posting} onChange={(e) => setPosting(e.target.checked)} /> On y passe des écritures (sinon, il regroupe seulement d’autres comptes)</label>
      {thirdParty && (
        <SelectField label="Suivi par tiers" value={type} placeholder="Non, un seul solde" onChange={(e) => setType(e.target.value)}
          options={(Object.keys(AUXILIARY_LABELS) as AuxiliaryType[]).map((t) => ({ value: t, label: `Oui : ${AUXILIARY_LABELS[t].toLowerCase()}` }))} />
      )}
      {account && <label className="flex gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Encore utilisé dans les nouvelles écritures</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function Chart({ accounts, canManage }: { accounts: AccountRow[]; canManage: boolean }) {
  const [search, setSearch] = useState('')
  const [cls, setCls] = useState('')
  const [editing, setEditing] = useState<AccountRow | 'new' | null>(null)
  const q = fold(search.trim())
  const rows = accounts.filter((a) => (!cls || String(a.account_class) === cls) && (!q || (/^\d+$/.test(q) ? a.account_number.startsWith(q) : fold(a.account_name).includes(q))))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Chercher un compte" type="search" className="w-56" value={search} placeholder="numéro ou nom" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Classe" className="w-72" value={cls} placeholder="Toutes les classes" onChange={(e) => setCls(e.target.value)}
          options={Object.entries(CLASS_LABELS).map(([value, label]) => ({ value, label }))} />
        {canManage && !editing && <Button icon="plus" onClick={() => setEditing('new')}>Ajouter un compte</Button>}
      </div>
      {editing && <AccountForm key={editing === 'new' ? 'new' : editing.id} account={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      {rows.length === 0 ? <p className="text-slate-600">Aucun compte trouvé.</p> : (
        <table aria-label="Plan comptable" className="w-full max-w-5xl text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="w-28 py-2 pr-3 font-medium">Numéro</th>
              <th className="py-2 pr-3 font-medium">Nom</th>
              <th className="py-2 pr-3 font-medium">Suivi par tiers</th>
              <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className={`border-b border-slate-100 ${a.allows_posting ? '' : 'bg-slate-50 font-semibold'}`}>
                <td className="py-1.5 pr-3">{a.account_number}</td>
                <td className="py-1.5 pr-3">{a.account_name} {!a.is_active && <Badge tone="slate">Désactivé</Badge>}</td>
                <td className="py-1.5 pr-3">{a.auxiliary_type && AUXILIARY_LABELS[a.auxiliary_type as AuxiliaryType]}</td>
                <td className="py-1.5 text-right font-normal whitespace-nowrap">
                  {a.allows_posting && <Link className="text-(--mod) underline" aria-label={`Grand livre du ${a.account_number}`} to={`/comptabilite/grand-livre?compte=${a.account_number}`}>Grand livre</Link>}
                  {canManage && <button type="button" className="ml-3 text-(--mod) underline" aria-label={`Modifier le ${a.account_number}`} onClick={() => setEditing(a)}>Modifier</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function UsageRow({ usage: u, accounts, usages, canManage }: { usage: Usage; accounts: AccountRow[]; usages: Usage[]; canManage: boolean }) {
  const listId = useId()
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const save = useSetUsage()
  const current = accounts.find((a) => a.id === u.account_id)
  const fallback = accounts.find((a) => a.id === usages.find((x) => x.code === u.default_code)?.account_id)
  const usable = postingAccounts(accounts).filter((a) => a.account_class === u.account_class && a.auxiliary_type === u.auxiliary_type)
  const name = usageLabel(u)
  const message = error ?? save.error?.message
  function submit() {
    const account = findAccount(text ?? '', usable)
    if (!account && !(u.is_optional && !text?.trim())) return setError('Choisissez un compte de la liste.')
    setError(null)
    save.mutate({ code: u.code, accountId: account?.id ?? null }, { onSuccess: () => setText(null) })
  }
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="py-1.5 pr-3">{name}</td>
      <td className="py-1.5 pr-3">
        {text === null ? (current ? accountText(current) : <span className="text-slate-600">{fallback ? `Comme les autres : ${accountText(fallback)}` : 'Aucun compte'}</span>) : (
          <form noValidate aria-label={`Compte pour ${name}`} className="space-y-1" onSubmit={(e) => { e.preventDefault(); submit() }}>
            <AccountOptions id={listId} accounts={usable} />
            <AccountInput label={`Compte pour ${name}`} listId={listId} value={text} disabled={save.isPending} onChange={setText} />
            {u.is_optional && <p className="text-xs text-slate-600">Laissez vide pour suivre le compte commun.</p>}
            {message && <ErrorText>{message}</ErrorText>}
            <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>Enregistrer</Button><Button variant="outline" onClick={() => { setText(null); setError(null); save.reset() }}>Revenir</Button></div>
          </form>
        )}
      </td>
      <td className="py-1.5 text-right">{canManage && text === null && <button type="button" className="text-(--mod) underline" aria-label={`Changer le compte : ${name}`} onClick={() => setText(current ? accountText(current) : '')}>Changer</button>}</td>
    </tr>
  )
}

function Usages({ accounts, canManage }: { accounts: AccountRow[]; canManage: boolean }) {
  const usages = useUsages()
  return (
    <div className="space-y-3">
      <Hint><p>Voici les comptes que SIGAP utilise tout seul pour les factures, les encaissements et les écarts de caisse. Un changement vaut pour les prochaines écritures ; celles déjà passées ne bougent pas.</p></Hint>
      <Loaded query={usages}>
        {(rows) => (
          <table aria-label="Comptes utilisés par SIGAP" className="w-full max-w-5xl text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-600"><th className="w-96 py-2 pr-3 font-medium">Pour</th><th className="py-2 pr-3 font-medium">Compte</th><th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{rows.map((u) => <UsageRow key={u.code} usage={u} usages={rows} accounts={accounts} canManage={canManage} />)}</tbody>
          </table>
        )}
      </Loaded>
    </div>
  )
}

/** Plan comptable et comptes des écritures automatiques. */
export function AccountsPage() {
  const canManage = useCan('accounting.manage_accounts')
  const accounts = useAccounts()
  const [view, setView] = useState<'chart' | 'usages'>('chart')
  return (
    <AccountingPage title="plan comptable">
      <div className="space-y-4">
        <div className="flex"><ViewSwitch label="À afficher" value={view} onChange={setView} options={[{ value: 'chart', label: 'Tous les comptes' }, { value: 'usages', label: 'Comptes utilisés par SIGAP' }]} /></div>
        <Loaded query={accounts}>
          {(rows) => rows.length === 0 ? <p>Le plan comptable s’installe au démarrage de la comptabilité.</p>
            : view === 'chart' ? <Chart accounts={rows} canManage={canManage} /> : <Usages accounts={rows} canManage={canManage} />}
        </Loaded>
      </div>
    </AccountingPage>
  )
}
