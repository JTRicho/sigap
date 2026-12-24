import type { BalanceRow, JournalLine } from '../types'
import { getBalance, getJournalLines } from './accountingService'

export interface FullLedgerRow {
  account_number: string
  account_name: string
  entry_date: string
  entry_number: string | null
  document_reference: string | null
  description: string
  auxiliary_name: string | null
  debit: number
  credit: number
  balance: number
}

/**
 * Compte par compte : solde d'ouverture, puis chaque écriture avec le solde qui suit. Comme la balance, il se lit avant
 * l'écriture de clôture de l'année, et les soldes de départ (journal AN) sont une ouverture.
 */
export function buildFullLedger(balance: BalanceRow[], lines: JournalLine[], from: string): FullLedgerRow[] {
  const byAccount = new Map<string, JournalLine[]>()
  for (const l of lines) {
    if (l.is_closing || l.journal_code === 'AN') continue
    const own = byAccount.get(l.account_number)
    if (own) own.push(l)
    else byAccount.set(l.account_number, [l])
  }
  // Une écriture annulée dans la période laisse un compte à zéro : la balance l'omet, le grand livre non.
  const known = new Set(balance.map((a) => a.account_number))
  const cancelled = [...byAccount].filter(([number]) => !known.has(number)).map(([number, [first]]) => (
    { account_id: number, account_number: number, account_name: first.account_name, opening_debit: 0, opening_credit: 0 }))
  return [...balance, ...cancelled].sort((a, b) => a.account_number.localeCompare(b.account_number)).flatMap((a) => {
    let running = a.opening_debit - a.opening_credit
    const account = { account_number: a.account_number, account_name: a.account_name }
    return [
      { ...account, entry_date: from, entry_number: null, document_reference: null, description: 'Solde d’ouverture', auxiliary_name: null, debit: a.opening_debit, credit: a.opening_credit, balance: running },
      ...(a.account_id ? byAccount.get(a.account_number) ?? [] : []).map((l) => {
        running += l.debit - l.credit
        return {
          ...account, entry_date: l.entry_date, entry_number: l.entry_number, document_reference: l.document_reference, description: l.description,
          auxiliary_name: l.auxiliary_name, debit: l.debit, credit: l.credit, balance: running,
        }
      }),
    ]
  })
}

export async function getFullLedger(input: { from: string; to: string }): Promise<FullLedgerRow[]> {
  const [balance, lines] = await Promise.all([getBalance(input), getJournalLines({ ...input, journalId: '' })])
  return buildFullLedger(balance, lines, input.from)
}
