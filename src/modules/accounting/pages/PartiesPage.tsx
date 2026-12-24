import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, AUXILIARY_LABELS, yearBounds } from '../components/accountingDisplay'
import { AccountingPage, Loaded } from '../components/Parts'
import { usePartyBalances, usePeriods, useSaveThirdParty, useThirdParties } from '../hooks/useAccounting'
import type { AuxiliaryType, ThirdPartyRow } from '../types'

function ThirdPartyForm({ party, onDone }: { party: ThirdPartyRow | null; onDone: () => void }) {
  const [name, setName] = useState(party?.name ?? '')
  const [active, setActive] = useState(party?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveThirdParty()
  const inFlight = useRef(false)
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={party ? `Modifier ${party.name}` : 'Nouveau débiteur ou créditeur'} className="max-w-md space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!name.trim()) return setError('Donnez un nom.')
      setError(null)
      inFlight.current = true
      save.mutateAsync({ id: party?.id ?? null, name, isActive: active, expectedUpdatedAt: party?.updated_at ?? null }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <TextField label="Nom" value={name} maxLength={150} placeholder="ex. propriétaire du local" onChange={(e) => setName(e.target.value)} />
      {party && <label className="flex gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Encore utilisé dans les nouvelles écritures</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Débiteurs et créditeurs qui ne sont ni patient, ni assureur, ni fournisseur, ni membre du personnel. */
function ThirdParties() {
  const canManage = useCan('accounting.manage_accounts')
  const list = useThirdParties(true)
  const [editing, setEditing] = useState<ThirdPartyRow | 'new' | null>(null)
  return (
    <section aria-labelledby="fiches" className="space-y-2">
      <h2 id="fiches" className="font-semibold text-(--mod)">Fiches des débiteurs et créditeurs divers</h2>
      <p className="max-w-3xl text-sm text-slate-700">Une personne ou un organisme qui doit de l’argent à la clinique, ou à qui elle en doit, sans être patient, assureur, fournisseur ou employé avec un compte SIGAP.</p>
      {editing ? <ThirdPartyForm key={editing === 'new' ? 'new' : editing.id} party={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        : canManage && <Button icon="plus" onClick={() => setEditing('new')}>Ajouter un nom</Button>}
      <Loaded query={list}>
        {(rows) => rows.length === 0 ? <p className="text-slate-600">Aucune fiche.</p> : (
          <ul className="space-y-1 text-sm">
            {rows.map((p) => (
              <li key={p.id} className="flex items-baseline gap-3">
                <span>{p.name}</span>
                {!p.is_active && <Badge tone="slate">Désactivé</Badge>}
                {canManage && <button type="button" className="text-(--mod) underline" aria-label={`Modifier ${p.name}`} onClick={() => setEditing(p)}>Modifier</button>}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </section>
  )
}

const TYPES: AuxiliaryType[] = ['SUPPLIER', 'PATIENT', 'INSURER', 'STAFF', 'OTHER']

/** Qui doit combien : solde de chaque tiers à une date. */
export function PartiesPage() {
  const [type, setType] = useState<AuxiliaryType>('SUPPLIER')
  const [date, setDate] = useState(todayIso())
  const [search, setSearch] = useState('')
  const balances = usePartyBalances({ type, date })
  const periods = usePeriods()
  const year = yearBounds(periods.data ?? [], date)
  const dates = year ? `&du=${year.from}&au=${date}` : ''
  const q = fold(search.trim())
  return (
    <AccountingPage title="tiers">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Sorte de tiers" value={type} onChange={setType} options={TYPES.map((t) => ({ value: t, label: AUXILIARY_LABELS[t] }))} />
          <TextField label="Soldes au" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label="Chercher" type="search" className="w-56" value={search} placeholder="nom" onChange={(e) => setSearch(e.target.value)} />
        </div>
        {!date ? <ErrorText>Indiquez une date.</ErrorText> : (
          <Loaded query={balances}>
            {(all) => {
              const rows = all.filter((r) => !q || fold(`${r.auxiliary_name ?? ''} ${r.account_number}`).includes(q))
              if (rows.length === 0) return <p className="text-slate-600">{q ? 'Aucun nom trouvé.' : `Aucun solde au ${formatDate(date)}.`}</p>
              const owed = rows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0)
              const owes = rows.reduce((sum, r) => sum + Math.max(-r.balance, 0), 0)
              return (
                <>
                  <p className="text-sm">On doit à la clinique : <strong>{formatFcfa(owed)}</strong>. La clinique doit : <strong>{formatFcfa(owes)}</strong>.</p>
                  <table aria-label="Soldes par tiers" className="w-full max-w-5xl text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th className="py-2 pr-3 font-medium">Nom</th>
                        <th className="py-2 pr-3 font-medium">Compte</th>
                        <th className="py-2 pr-3 text-right font-medium">Débit</th>
                        <th className="py-2 pr-3 text-right font-medium">Crédit</th>
                        <th className="py-2 pr-3 text-right font-medium">Solde débiteur (nous doit)</th>
                        <th className="py-2 text-right font-medium">Solde créditeur (nous devons)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={`${r.auxiliary_id}-${r.account_number}`} className="border-b border-slate-100">
                          <td className="py-1.5 pr-3">{r.auxiliary_name ?? 'Nom inconnu'}</td>
                          <td className="py-1.5 pr-3"><Link className="text-(--mod) underline" to={`/comptabilite/grand-livre?compte=${r.account_number}&tiers=${r.auxiliary_id}${dates}`}>{r.account_number}</Link></td>
                          <td className="py-1.5 pr-3 text-right whitespace-nowrap">{amountText(r.debit)}</td>
                          <td className="py-1.5 pr-3 text-right whitespace-nowrap">{amountText(r.credit)}</td>
                          <td className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">{r.balance > 0 && formatNumber(r.balance)}</td>
                          <td className="py-1.5 text-right font-medium whitespace-nowrap">{r.balance < 0 && formatNumber(-r.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )
            }}
          </Loaded>
        )}
        {type === 'OTHER' && <ThirdParties />}
      </div>
    </AccountingPage>
  )
}
