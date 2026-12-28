import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { AccountRow, Entry, SettingsRow, Template } from '../types'

export type PostingAccount = Pick<AccountRow, 'id' | 'account_number' | 'account_name' | 'allows_posting' | 'is_active' | 'auxiliary_type'>

/** Ligne telle que saisie. `account` est le texte tapé (« 6052 » ou « 6052 Électricité »). */
export interface LineDraft {
  key: string
  account: string
  party: { id: string; name: string } | null
  debit: string
  credit: string
  description: string
}

export interface EntryDraft {
  journalCode: string
  documentDate: string
  reference: string
  description: string
  lines: LineDraft[]
}

let next = 0
export function emptyLine(over: Partial<LineDraft> = {}): LineDraft {
  next += 1
  return { key: `l${next}`, account: '', party: null, debit: '', credit: '', description: '', ...over }
}

export function accountText(a: Pick<AccountRow, 'account_number' | 'account_name'>): string {
  return `${a.account_number} ${a.account_name}`
}

/** Compte désigné par le texte tapé : son numéro exact, en tête. */
export function findAccount<A extends Pick<AccountRow, 'account_number'>>(text: string, accounts: A[]): A | null {
  const number = /^\s*(\d+)(?=\s|$)/.exec(text)?.[1]
  return accounts.find((a) => a.account_number === number) ?? null
}

/** Comptes où l'on peut écrire. */
export function postingAccounts<A extends PostingAccount>(accounts: A[]): A[] {
  return accounts.filter((a) => a.allows_posting && a.is_active)
}

export function isEmpty(l: LineDraft): boolean {
  return !l.account.trim() && !l.debit.trim() && !l.credit.trim() && !l.description.trim() && !l.party
}

/** Montant tapé ; vide = 0 ; null s'il est illisible. */
function amount(text: string): number | null {
  return text.trim() === '' ? 0 : parseWhole(text)
}

export function totals(lines: LineDraft[]): { debit: number; credit: number } {
  return {
    debit: lines.reduce((sum, l) => sum + (amount(l.debit) ?? 0), 0),
    credit: lines.reduce((sum, l) => sum + (amount(l.credit) ?? 0), 0),
  }
}

/** Ce qui manque à une ligne, ou null. */
export function entryLineIssue(l: LineDraft, accounts: PostingAccount[]): string | null {
  const account = findAccount(l.account, accounts)
  if (!account) return 'choisissez un compte de la liste.'
  if (!account.allows_posting || !account.is_active) return `le compte ${account.account_number} ne reçoit pas d’écritures.`
  if (account.auxiliary_type && !l.party) return `choisissez le tiers, le compte ${account.account_number} en demande un.`
  const debit = amount(l.debit)
  const credit = amount(l.credit)
  if (debit === null || credit === null) return 'les montants sont en FCFA entiers, sans virgule ni point.'
  if (debit === 0 && credit === 0) return 'indiquez un débit ou un crédit.'
  return debit > 0 && credit > 0 ? 'un débit ou un crédit, pas les deux.' : null
}

/** Ce que la base refuserait, dit avant l'envoi. Les lignes vides sont ignorées. */
export function checkEntry(
  draft: EntryDraft, accounts: PostingAccount[], rules: Pick<SettingsRow, 'reference_min_length' | 'description_min_length' | 'start_date'>, today: string,
): string | null {
  if (!draft.journalCode) return 'Choisissez le journal.'
  if (!draft.documentDate) return 'Indiquez la date de la pièce.'
  if (draft.documentDate > today) return 'La date de la pièce est au plus tard aujourd’hui.'
  if (draft.documentDate < rules.start_date) return 'Cette pièce date d’avant le départ de la comptabilité : elle fait partie des soldes de départ.'
  if (!draft.reference.trim()) return 'Indiquez le numéro de la pièce (relevé, bordereau, décision…).'
  if (draft.reference.trim().length < rules.reference_min_length) return `Le numéro de pièce a au moins ${rules.reference_min_length} caractères.`
  if (!draft.description.trim()) return 'Écrivez le libellé : ce que dit cette écriture.'
  if (draft.description.trim().length < rules.description_min_length) return `Le libellé a au moins ${rules.description_min_length} caractères.`
  if (draft.lines.filter((l) => !isEmpty(l)).length < 2) return 'Une écriture a au moins deux lignes.'
  // Les lignes vides partent avant l'envoi : on compte comme la base, qui nomme elle aussi une ligne par son rang.
  for (const [i, l] of draft.lines.filter((x) => !isEmpty(x)).entries()) {
    const issue = entryLineIssue(l, accounts)
    if (issue) return `Ligne ${i + 1} : ${issue}`
  }
  const t = totals(draft.lines)
  if (t.debit !== t.credit) return `L’écriture n’est pas équilibrée : débit ${formatFcfa(t.debit)}, crédit ${formatFcfa(t.credit)}.`
  return null
}

const numberById = (accounts: PostingAccount[], id: string) => accounts.find((a) => a.id === id)

/** Lignes proposées par un modèle ; un compte désactivé depuis reste vide. */
export function linesFromTemplate(t: Pick<Template, 'lines'>, accounts: PostingAccount[]): LineDraft[] {
  return t.lines.map((l) => {
    const account = numberById(postingAccounts(accounts), l.account_id)
    const value = l.amount === null ? '' : String(l.amount)
    return emptyLine({
      account: account ? accountText(account) : '', debit: l.side === 'DEBIT' ? value : '', credit: l.side === 'CREDIT' ? value : '', description: l.description ?? '',
    })
  })
}

/** Reprend une écriture (refusée, retirée ou semblable) dans une nouvelle saisie. */
export function draftFromEntry(e: Entry): EntryDraft {
  return {
    journalCode: e.journal_code, documentDate: e.document_date, reference: e.document_reference, description: e.description,
    lines: e.lines.map((l) => emptyLine({
      account: `${l.account_number} ${l.account_name}`, party: l.auxiliary_id ? { id: l.auxiliary_id, name: l.auxiliary_name ?? '' } : null,
      debit: l.debit > 0 ? String(l.debit) : '', credit: l.credit > 0 ? String(l.credit) : '', description: l.description ?? '',
    })),
  }
}

/** Côté et montant qui équilibreraient l'écriture. */
export function missing(lines: LineDraft[]): { side: 'debit' | 'credit'; amount: number } | null {
  const t = totals(lines)
  if (t.debit === t.credit) return null
  return t.debit > t.credit ? { side: 'credit', amount: t.debit - t.credit } : { side: 'debit', amount: t.credit - t.debit }
}

/** Comptes possibles pour une facture de fournisseur ; la base refait le contrôle. */
export function invoiceAccounts<A extends Pick<AccountRow, 'account_number' | 'allows_posting' | 'is_active'>>(accounts: A[], beforeStart: boolean): A[] {
  return accounts.filter((a) => a.allows_posting && a.is_active
    && ((/^(6|2|83|4091|476)/.test(a.account_number) && !/^(603|68|69|28|29)/.test(a.account_number)) || (beforeStart && a.account_number.startsWith('12'))))
}
