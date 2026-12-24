import type { PeriodAsset, PeriodReport } from '../types'

const AMOUNTS = ['cost_start', 'cost_in', 'cost_out', 'accumulated_start', 'accumulated_in', 'accumulated_out'] as const
export type Amounts = Record<(typeof AMOUNTS)[number], number>

export function sumAmounts(rows: Amounts[]): Amounts {
  return Object.fromEntries(AMOUNTS.map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0)])) as Amounts
}
export const costEnd = (r: Amounts) => r.cost_start + r.cost_in - r.cost_out
export const accumulatedEnd = (r: Amounts) => r.accumulated_start + r.accumulated_in - r.accumulated_out

export interface AccountGroup { number: string; name: string; rows: PeriodAsset[]; total: Amounts }

/** Biens réunis par compte, dans l'ordre des comptes. */
export function byAccount(assets: PeriodAsset[]): AccountGroup[] {
  const groups = new Map<string, AccountGroup>()
  for (const a of assets) {
    const group = groups.get(a.account_number) ?? { number: a.account_number, name: a.account_name, rows: [], total: sumAmounts([]) }
    group.rows.push(a)
    groups.set(a.account_number, group)
  }
  return [...groups.values()].map((g) => ({ ...g, total: sumAmounts(g.rows) })).sort((x, y) => x.number.localeCompare(y.number))
}

export interface LedgerGap { number: string; name: string; ledger: number; register: number }

/** Comptes où le registre et la comptabilité ne disent pas la même chose à la fin de la période. */
export function ledgerGaps(report: PeriodReport): LedgerGap[] {
  const register = new Map<string, number>()
  const add = (account: string, amount: number) => register.set(account, (register.get(account) ?? 0) + amount)
  for (const a of report.assets) {
    add(a.account_number, costEnd(a))
    if (a.depreciation_account_number) add(a.depreciation_account_number, -accumulatedEnd(a))
  }
  const ledger = new Map(report.ledger.map((l) => [l.account_number, l]))
  return [...new Set([...register.keys(), ...ledger.keys()])].sort()
    .map((number) => ({ number, name: ledger.get(number)?.account_name ?? '', ledger: ledger.get(number)?.balance ?? 0, register: register.get(number) ?? 0 }))
    .filter((g) => g.ledger !== g.register)
}
