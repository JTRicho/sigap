import type { PayrollStatement, ProviderMonth, StatementAmounts, StatementRow } from '../types'
import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { addMonths, monthOf, monthText } from './payrollDisplay'

export type StatementKind = 'CNSS' | 'TAX' | 'YEAR'

export interface Period { value: string; label: string; from: string; to: string }

/** Mois finis de l'année écoulée, du plus récent au plus ancien, puis le mois en cours : sa paie peut déjà être validée. */
function months(today: string): Period[] {
  const current = monthOf(today)
  return Array.from({ length: 13 }, (_, n) => addMonths(current, -n)).map((m) => ({ value: m, label: monthText(m), from: m, to: m }))
}

function quarters(today: string): Period[] {
  const month = Number(today.slice(5, 7))
  const first = addMonths(monthOf(today), -((month - 1) % 3))
  return Array.from({ length: 5 }, (_, n) => addMonths(first, -3 * n)).map((from) => {
    const to = addMonths(from, 2)
    return { value: `T${from}`, label: `${monthText(from).split(' ')[0]} à ${monthText(to)}`, from, to }
  })
}

/** Périodes proposées : la CNSS se déclare au mois ou au trimestre, l'impôt au mois. */
export function periodsFor(kind: StatementKind, today: string): Period[] {
  if (kind === 'YEAR') {
    const year = Number(today.slice(0, 4))
    return [year, year - 1, year - 2].map((y) => ({ value: String(y), label: `année ${y}`, from: `${y}-01-01`, to: `${y}-12-01` }))
  }
  return kind === 'TAX' ? months(today) : [...months(today), ...quarters(today)]
}

/** Au départ : le dernier mois fini ; pour l'année, celle d'avant jusqu'à son dépôt, le 30 avril. */
export function defaultPeriod(kind: StatementKind, today: string): Period {
  return periodsFor(kind, today)[kind === 'YEAR' && today.slice(5) > '04-30' ? 0 : 1]
}

export const cnssTotal = (a: StatementAmounts) => a.cnss + a.cnss_employer + a.cnss_family + a.cnss_accident
export const taxTotal = (a: StatementAmounts) => a.tax + a.tv_fee + a.vps

const KEYS = ['gross', 'social_base', 'cnss', 'cnss_employer', 'cnss_family', 'cnss_accident', 'tax_base', 'tax', 'tv_fee', 'vps'] as const
export function sumRows(rows: StatementRow[]): StatementAmounts {
  return Object.fromEntries(KEYS.map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0)])) as unknown as StatementAmounts
}

/** Salaire soumis à la CNSS d'un mois ; zéro si la personne n'avait pas de bulletin. */
export const monthBase = (r: StatementRow, month: string) => r.by_month.find((m) => m.month === month)?.social_base ?? 0

/** Ce qui manque pour déclarer, dit avant l'impression. */
export function statementGaps(s: PayrollStatement, kind: StatementKind, today: string): string[] {
  const list = (names: string[]) => (names.length > 5 ? `${names.slice(0, 5).join(', ')} et ${names.length - 5} autres` : names.join(', '))
  const missing = s.months.filter((m) => !m.is_validated && m.month <= today).map((m) => monthText(m.month))
  const noCnss = s.rows.filter((r) => !r.cnss_number && r.social_base > 0).map((r) => r.name)
  const noTaxId = s.rows.filter((r) => !r.tax_id).map((r) => r.name)
  return [
    ...(missing.length > 0 ? [`Aucune paie validée dans SIGAP pour : ${missing.join(', ')}. L’état ne les compte pas.`] : []),
    ...(kind === 'CNSS' && !s.employer.cnss_number ? ['Le numéro d’employeur de la clinique à la CNSS n’est pas noté.'] : []),
    ...(kind !== 'CNSS' && !s.employer.tax_id ? ['Le numéro IFU de la clinique n’est pas noté. Notez-le ci-dessous.'] : []),
    ...(kind === 'CNSS' && noCnss.length > 0 ? [`Sans numéro CNSS : ${list(noCnss)}. Les ressources humaines le notent dans le dossier.`] : []),
    ...(kind !== 'CNSS' && noTaxId.length > 0 ? [`Sans numéro IFU : ${list(noTaxId)}. Les ressources humaines le notent dans le dossier.`] : []),
  ]
}

// ------------------------------------------------------------------ prestataires

const billed = (m: ProviderMonth) => m.invoices.filter((i) => i.status !== 'REFUSED').reduce((sum, i) => sum + i.sessions, 0)

/** Où en est un mois : [couleur, texte]. */
export function providerState(m: ProviderMonth): ['amber' | 'green' | 'red' | 'slate', string] {
  const count = billed(m)
  if (count === 0) return m.sessions > 0 ? ['amber', 'Facture attendue'] : ['slate', 'Rien de pointé']
  if (count > m.sessions) return ['red', `${count} facturées pour ${m.sessions} pointées`]
  if (count < m.sessions) return ['amber', `${m.sessions - count} pas encore facturée${m.sessions - count > 1 ? 's' : ''}`]
  return ['green', 'Tout est facturé']
}

export const INVOICE_STATES = { TO_APPROVE: 'attend le bon à payer', APPROVED: 'bon à payer donné', REFUSED: 'refusée' } as const
export function invoiceState(i: ProviderMonth['invoices'][number]): string {
  if (i.status !== 'APPROVED' || i.paid === 0) return INVOICE_STATES[i.status]
  return i.paid >= i.total ? 'payée' : `payée en partie, ${formatFcfa(i.paid)}`
}

export interface ProviderDraft { sessions: string; reference: string; invoiceDate: string; dueDate: string; total: string; aib: string; same: '' | 'YES' | 'NO' }

/** Premier problème de la facture d'un prestataire, ou null (mêmes règles que la base). */
export function checkProviderInvoice(d: ProviderDraft, m: ProviderMonth, today: string): string | null {
  const [sessions, total, aib] = [parseWhole(d.sessions), parseWhole(d.total), d.aib.trim() === '' ? 0 : parseWhole(d.aib)]
  if (!/[A-Za-z0-9]/.test(d.reference)) return 'Recopiez le numéro écrit sur la facture.'
  if (!d.invoiceDate || d.invoiceDate > today || d.invoiceDate < m.month) return 'La date de la facture va du premier jour du mois des vacations à aujourd’hui.'
  if (!d.dueDate || d.dueDate < d.invoiceDate) return 'Indiquez la date limite de paiement, à partir de la date de la facture.'
  if (!sessions || sessions > 200) return 'Indiquez le nombre de vacations facturées, de 1 à 200.'
  if (!total) return 'Indiquez le total de la facture en FCFA, sans virgule.'
  if (aib === null || aib >= total) return 'L’AIB est une petite partie du total : vérifiez-le.'
  return !m.has_supplier && m.same_name && d.same === '' ? 'Dites si le fournisseur du même nom est cette personne.' : null
}
