import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { csvDateOf } from '@/modules/pharmacy/components/reportUtils'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, AUXILIARY_ONE, lastDay, periodProblem, periodText, sideText, yearBounds } from '../components/accountingDisplay'
import { accountText, findAccount, postingAccounts } from '../components/entryChecks'
import { AccountInput, AccountOptions, PartyInput } from '../components/Fields'
import { saveCsv } from '../components/csv'
import { AccountingPage, Loaded } from '../components/Parts'
import { PeriodFields } from '../components/PeriodFields'
import { ReportActions, ReportSheet } from '../components/Report'
import { getFullLedger } from '../services/fullLedger'
import { useAccounts, useLedger, usePeriods } from '../hooks/useAccounting'
import type { AccountRow, AuxiliaryType, Party, PeriodRow } from '../types'

function Ledger({ accounts, periods }: { accounts: AccountRow[]; periods: PeriodRow[] }) {
  const [params, setParams] = useSearchParams()
  const listId = useId()
  const today = lastDay(periods, todayIso())
  const from = params.get('du') ?? yearBounds(periods, today)?.from ?? today
  const to = params.get('au') ?? today
  const account = findAccount(params.get('compte') ?? '', accounts)
  const partyId = params.get('tiers') ?? ''
  const [text, setText] = useState(account ? accountText(account) : '')
  const [party, setParty] = useState<Party | null>(partyId ? { id: partyId, name: 'Tiers choisi' } : null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dates, setDates] = useState({ from, to })
  const typed = findAccount(text, accounts)
  const type = typed?.auxiliary_type as AuxiliaryType | null | undefined
  const ledger = useLedger({ accountId: account?.id ?? '', from, to, partyId }, account !== null)
  // Venu d'un lien, on n'a que l'identifiant du tiers : son nom est dans les lignes lues.
  const readName = ledger.data?.find((r) => r.auxiliary_name)?.auxiliary_name
  const shownParty = party && party.id === partyId && readName ? { ...party, name: readName } : party
  const debit = ledger.data?.slice(1).reduce((sum, r) => sum + r.debit, 0) ?? 0
  const credit = ledger.data?.slice(1).reduce((sum, r) => sum + r.credit, 0) ?? 0
  const closing = ledger.data?.at(-1)?.balance ?? 0

  /** Grand livre complet : tous les comptes de la période, dans un seul fichier. */
  async function downloadAll() {
    const problem = periodProblem(dates.from, dates.to)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      saveCsv(`grand-livre-complet-${dates.from}-${dates.to}`, [
        ['Compte', (r) => r.account_number], ['Nom du compte', (r) => r.account_name], ['Date', (r) => csvDateOf(r.entry_date)], ['Écriture', (r) => r.entry_number],
        ['Pièce', (r) => r.document_reference], ['Libellé', (r) => r.description], ['Tiers', (r) => r.auxiliary_name], ['Débit', (r) => r.debit], ['Crédit', (r) => r.credit], ['Solde', (r) => r.balance],
      ], await getFullLedger(dates))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Le fichier n’a pas pu être préparé.')
    } finally {
      setBusy(false)
    }
  }

  function submit() {
    const problem = !typed ? 'Choisissez un compte de la liste.' : !typed.allows_posting ? `Le compte ${typed.account_number} regroupe d’autres comptes : choisissez l’un d’eux.` : periodProblem(dates.from, dates.to)
    setError(problem)
    if (problem || !typed) return
    const next: Record<string, string> = { compte: typed.account_number, du: dates.from, au: dates.to }
    if (party && type) Object.assign(next, { tiers: party.id })
    setParams(next)
  }

  return (
    <div className="space-y-4">
      <AccountOptions id={listId} accounts={postingAccounts(accounts)} />
      <form noValidate aria-label="Compte à lire" className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="w-80"><AccountInput visibleLabel label="Compte" listId={listId} value={text} onChange={(t) => { if (findAccount(t, accounts)?.auxiliary_type !== type) setParty(null); setText(t) }} /></div>
        {type && (
          <div className="w-64">
            <p className="mb-1 text-sm font-semibold text-(--mod)">{AUXILIARY_ONE[type]} (facultatif)</p>
            <PartyInput key={type} label={AUXILIARY_ONE[type]} type={type} value={shownParty} onChange={setParty} />
          </div>
        )}
        <PeriodFields {...dates} onChange={setDates} />
        <Button type="submit" variant="module">Afficher</Button>
        <Button disabled={busy} onClick={() => void downloadAll()}>{busy ? 'Préparation…' : 'Tous les comptes, pour Excel (CSV)'}</Button>
      </form>
      {error && <ErrorText>{error}</ErrorText>}
      {!account ? <p className="text-slate-600">Choisissez un compte : vous verrez toutes ses écritures validées et son solde après chacune.</p> : (
        <Loaded query={ledger}>
          {(rows) => (
            <section aria-labelledby="compte" className="space-y-2">
              <h2 id="compte" className="font-semibold text-(--mod)">{accountText(account)}, {periodText(from, to)}</h2>
              <p className="text-sm">Solde : <strong>{formatFcfa(Math.abs(closing))}</strong> {closing !== 0 && sideText(closing)}{partyId && `, pour ${readName ?? 'le tiers choisi'} seulement`}</p>
              <ReportActions onCsv={() => saveCsv(`grand-livre-${account.account_number}-${from}-${to}`, [
                ['Date', (r) => csvDateOf(r.entry_date)], ['Écriture', (r) => r.entry_number], ['Pièce', (r) => r.document_reference], ['Libellé', (r) => r.description],
                ['Tiers', (r) => r.auxiliary_name], ['Débit', (r) => r.debit], ['Crédit', (r) => r.credit], ['Solde', (r) => r.balance],
              ], rows)} />
              <ReportSheet title={`Grand livre : ${accountText(account)}${partyId ? `, ${readName ?? 'un tiers'}` : ''}`} period={periodText(from, to)}>
              <table aria-label="Grand livre" className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Écriture</th>
                    <th className="py-2 pr-3 font-medium">Pièce</th>
                    <th className="py-2 pr-3 font-medium">Libellé</th>
                    <th className="py-2 pr-3 font-medium">Tiers</th>
                    <th className="py-2 pr-3 text-right font-medium">Débit</th>
                    <th className="py-2 pr-3 text-right font-medium">Crédit</th>
                    <th className="py-2 text-right font-medium">Solde</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.entry_id}-${i}`} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(r.entry_date)}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.entry_id && <Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${r.entry_id}`}>{r.entry_number}</Link>}</td>
                      <td className="py-1.5 pr-3">{r.document_reference}</td>
                      <td className="py-1.5 pr-3">{r.description}</td>
                      <td className="py-1.5 pr-3">{r.auxiliary_name}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{amountText(r.debit)}</td>
                      <td className="py-1.5 pr-3 text-right whitespace-nowrap">{amountText(r.credit)}</td>
                      <td className="py-1.5 text-right whitespace-nowrap">{formatNumber(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="py-2 pr-3" colSpan={5}>Mouvements de la période</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(debit)}</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(credit)}</td>
                    <td />
                  </tr>
                  <tr className="font-semibold">
                    <td className="py-2 pr-3" colSpan={7}>Solde au {formatDate(to)}</td>
                    <td className="py-2 text-right whitespace-nowrap">{formatNumber(closing)}</td>
                  </tr>
                </tfoot>
              </table>
              </ReportSheet>
              <p className="text-xs text-slate-600">Un solde négatif est créditeur. Une annulation se lit en négatif, du même côté que l’écriture d’origine.</p>
            </section>
          )}
        </Loaded>
      )}
    </div>
  )
}

/** Grand livre d'un compte. */
export function LedgerPage() {
  const accounts = useAccounts()
  const periods = usePeriods()
  // Une autre adresse (bouton Précédent) : le formulaire suit.
  const [params] = useSearchParams()
  return (
    <AccountingPage title="grand livre">
      <Loaded query={accounts}>{(a) => <Loaded query={periods}>{(p) => <Ledger key={params.toString()} accounts={a} periods={p} />}</Loaded>}</Loaded>
    </AccountingPage>
  )
}
