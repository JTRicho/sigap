import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { accountText, findAccount, postingAccounts } from '../components/entryChecks'
import { AccountInput, AccountOptions, CellInput } from '../components/Fields'
import { AccountingPage, Hint, Loaded } from '../components/Parts'
import { useAccounts, useJournals, useSaveTemplate, useTemplates } from '../hooks/useAccounting'
import type { AccountRow, Journal, Template } from '../types'

interface Line { key: number; account: string; side: 'DEBIT' | 'CREDIT'; amount: string; description: string }

function TemplateForm({ template, accounts, journals, onDone }: { template: Template | null; accounts: AccountRow[]; journals: Journal[]; onDone: () => void }) {
  const listId = useId()
  const usable = postingAccounts(accounts)
  // Pour désactiver un modèle, ses comptes désactivés restent lisibles.
  const known = accounts.filter((a) => usable.includes(a) || template?.lines.some((l) => l.account_id === a.id))
  const [name, setName] = useState(template?.name ?? '')
  const [journal, setJournal] = useState(template?.journal_code ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const [active, setActive] = useState(template?.is_active ?? true)
  const [lines, setLines] = useState<Line[]>(() => template ? template.lines.map((l, key) => {
    const account = known.find((a) => a.id === l.account_id)
    return { key, account: account ? accountText(account) : '', side: l.side, amount: l.amount === null ? '' : String(l.amount), description: l.description ?? '' }
  }) : [{ key: 0, account: '', side: 'DEBIT', amount: '', description: '' }, { key: 1, account: '', side: 'CREDIT', amount: '', description: '' }])
  const nextKey = useRef(lines.length)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveTemplate()
  const inFlight = useRef(false)
  const message = error ?? save.error?.message
  const change = (key: number, over: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...over } : l)))

  function submit() {
    if (inFlight.current) return
    if (!name.trim()) return setError('Donnez un nom au modèle.')
    if (!journal) return setError('Choisissez le journal.')
    if (!description.trim()) return setError('Écrivez le libellé proposé.')
    const ready: { accountId: string; side: 'DEBIT' | 'CREDIT'; amount: number | null; description: string }[] = []
    for (const [i, l] of lines.entries()) {
      const account = findAccount(l.account, active ? usable : known)
      const amount = l.amount.trim() ? parseWhole(l.amount) : null
      if (!account) return setError(`Ligne ${i + 1} : choisissez un compte de la liste.`)
      if (l.amount.trim() && !amount) return setError(`Ligne ${i + 1} : montant en FCFA entiers, ou vide.`)
      ready.push({ accountId: account.id, side: l.side, amount, description: l.description })
    }
    if (new Set(ready.map((l) => l.side)).size < 2) return setError('Un modèle a au moins une ligne au débit et une au crédit.')
    setError(null)
    inFlight.current = true
    save.mutateAsync({ id: template?.id ?? null, name, journalCode: journal, description, isActive: active, expectedUpdatedAt: template?.updated_at ?? null, lines: ready })
      .then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label={template ? `Modifier « ${template.name} »` : 'Nouveau modèle'} className="max-w-5xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <AccountOptions id={listId} accounts={usable} />
      <div className="grid gap-3 md:grid-cols-3">
        <TextField label="Nom du modèle" autoFocus value={name} maxLength={100} placeholder="ex. Internet du mois" onChange={(e) => setName(e.target.value)} />
        <SelectField label="Journal" value={journal} placeholder="Choisir" onChange={(e) => setJournal(e.target.value)}
          options={journals.filter((j) => j.accepts_manual && j.code !== 'AN').map((j) => ({ value: j.code, label: `${j.code} : ${j.name}` }))} />
        <TextField label="Libellé proposé" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <table aria-label="Lignes du modèle" className="w-full text-left text-sm">
        <thead><tr className="text-slate-600">
          <th className="w-72 pr-2 pb-1 font-medium">Compte</th><th className="w-28 pr-2 pb-1 font-medium">Côté</th><th className="w-36 pr-2 pb-1 font-medium">Montant habituel</th>
          <th className="pr-2 pb-1 font-medium">Libellé de la ligne (facultatif)</th><th className="w-16"><span className="sr-only">Enlever</span></th>
        </tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key}>
              <td className="pr-2 pb-2"><AccountInput label={`Compte, ligne ${i + 1}`} listId={listId} value={l.account} onChange={(account) => change(l.key, { account })} /></td>
              <td className="pr-2 pb-2">
                <select aria-label={`Côté, ligne ${i + 1}`} value={l.side} className="w-full rounded-sm border border-slate-300 bg-white px-2 py-1.5" onChange={(e) => change(l.key, { side: e.target.value as Line['side'] })}>
                  <option value="DEBIT">Débit</option><option value="CREDIT">Crédit</option>
                </select>
              </td>
              <td className="pr-2 pb-2"><CellInput label={`Montant habituel, ligne ${i + 1}`} numeric value={l.amount} onChange={(t) => change(l.key, { amount: numberInput(t) })} /></td>
              <td className="pr-2 pb-2"><CellInput label={`Libellé, ligne ${i + 1}`} value={l.description} maxLength={200} onChange={(t) => change(l.key, { description: t })} /></td>
              <td className="pb-2">{lines.length > 2 && <button type="button" className="text-xs underline" aria-label={`Enlever la ligne ${i + 1}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>Enlever</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button icon="plus" onClick={() => setLines([...lines, { key: nextKey.current++, account: '', side: 'DEBIT', amount: '', description: '' }])}>Ajouter une ligne</Button>
      <p className="text-xs text-slate-600">Laissez le montant vide s’il change chaque fois. Le tiers se choisit au moment de la saisie.</p>
      {template && <label className="flex gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Proposé dans la saisie</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer le modèle'}</Button>
        <Button variant="outline" onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Modèles d'écritures par type d'opération. */
export function TemplatesPage() {
  const canRecord = useCan('accounting.record')
  const templates = useTemplates()
  const accounts = useAccounts()
  const journals = useJournals()
  const [editing, setEditing] = useState<Template | 'new' | null>(null)
  const all = {
    data: templates.data && accounts.data && journals.data ? { templates: templates.data, accounts: accounts.data, journals: journals.data } : undefined,
    isError: [templates, accounts, journals].some((q) => q.isError && q.data === undefined), error: templates.error ?? accounts.error ?? journals.error,
  }
  return (
    <AccountingPage title="modèles d’écritures">
      <div className="space-y-4">
        <Hint><p>Un modèle prépare une écriture qui revient souvent : loyer, salaires, frais bancaires… Il propose le journal, les comptes et le libellé ; vous complétez la date, la pièce et les montants.</p></Hint>
        <Loaded query={all}>
          {(d) => (
            <>
              {editing ? <TemplateForm key={editing === 'new' ? 'new' : editing.id} template={editing === 'new' ? null : editing} accounts={d.accounts} journals={d.journals} onDone={() => setEditing(null)} />
                : canRecord && <Button icon="plus" onClick={() => setEditing('new')}>Créer un modèle</Button>}
              {d.templates.length === 0 ? <p className="text-slate-600">Aucun modèle.</p> : (
                <ul aria-label="Modèles" className="max-w-5xl">
                  {d.templates.map((t) => (
                    <li key={t.id} className="space-y-1 border-b border-slate-200 py-2 text-sm">
                      <p className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-semibold">{t.name}</span>
                        <span className="text-slate-600">{d.journals.find((j) => j.code === t.journal_code)?.name}</span>
                        {!t.is_active && <Badge tone="slate">Plus proposé</Badge>}
                        {canRecord && t.is_active && <Link className="ml-auto text-(--mod) underline" aria-label={`Utiliser « ${t.name} »`} to={`/comptabilite/ecritures/nouvelle?modele=${t.id}`}>Utiliser</Link>}
                        {canRecord && <button type="button" className={`text-(--mod) underline ${t.is_active ? '' : 'ml-auto'}`} aria-label={`Modifier « ${t.name} »`} onClick={() => setEditing(t)}>Modifier</button>}
                      </p>
                      <p className="text-slate-700">
                        {t.lines.map((l) => {
                          const a = d.accounts.find((x) => x.id === l.account_id)
                          return `${l.side === 'DEBIT' ? 'Débit' : 'Crédit'} ${a ? accountText(a) : ''}${l.amount === null ? '' : ` (${formatFcfa(l.amount)})`}`
                        }).join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Loaded>
      </div>
    </AccountingPage>
  )
}
