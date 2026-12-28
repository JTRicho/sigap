import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import type { AssignmentDraft, ContractDraft, Employee, IdentityDraft, PositionCategory, QualificationDraft, StaffRow, Term, TermDraft } from '../types'

/** SMIG par mois, pour 40 heures par semaine (depuis janvier 2023). */
export const MINIMUM_WAGE = 52000

export const EMPTY_IDENTITY: IdentityDraft = {
  pay_profile: '', last_name: '', first_name: '', sex: '', birth_date: '', birth_place: '', nationality: 'Béninoise', marital_status: '', dependent_children: '0', work_phone: '', work_email: '',
  personal_phone: '', personal_email: '', address: '', national_id: '', cnss_number: '', tax_id: '', emergency_contact_name: '', emergency_contact_phone: '', emergency_contact_relation: '',
}

export function identityOf(e: Employee): IdentityDraft {
  return Object.fromEntries(Object.keys(EMPTY_IDENTITY).map((k) => [k, String(e[k as keyof IdentityDraft] ?? '')])) as unknown as IdentityDraft
}

/** Ce que la base attend : les champs vides partent à null. */
export function values(draft: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]))
}

export function identityValues(d: IdentityDraft): Record<string, unknown> {
  return { ...values(d), dependent_children: parseWhole(d.dependent_children) ?? 0 }
}

export function checkIdentity(d: IdentityDraft): string | null {
  if (!d.last_name.trim() || !d.first_name.trim()) return 'Le nom et le prénom sont obligatoires.'
  if (!d.pay_profile) return 'Indiquez le profil : salarié ou prestataire.'
  if (!d.sex) return 'Indiquez le sexe.'
  if (!d.birth_date) return 'Indiquez la date de naissance.'
  if (d.dependent_children.trim() && (parseWhole(d.dependent_children) ?? 99) > 30) return 'Nombre d’enfants à charge : 30 au plus.'
  return null
}

export function checkAssignment(d: AssignmentDraft): string | null {
  return d.position_id ? null : 'Choisissez un poste dans la liste.'
}

export const EMPTY_TERM: TermDraft = { base_salary: '', weekly_hours: '40', allowances: [] }

export function termOf(t: Term): TermDraft {
  return {
    base_salary: String(t.base_salary), weekly_hours: t.weekly_hours === null ? '40' : String(t.weekly_hours).replace('.', ','),
    allowances: t.allowances.map((a) => ({ key: a.allowance_type_id, allowance_type_id: a.allowance_type_id, amount: String(a.amount) })),
  }
}

/** Heures par semaine tapées « 37,5 », ou null. */
export function parseHours(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d{1,2}(\.\d)?$/.test(t)) return null
  const hours = Number(t)
  return hours >= 1 && hours <= 60 ? hours : null
}

export function checkTerm(type: string, d: TermDraft): string | null {
  const salary = parseWhole(d.base_salary)
  if (salary === null || (salary === 0 && type !== 'INTERNSHIP')) return type === 'SESSIONAL' ? 'Indiquez le montant d’une vacation.' : 'Indiquez le salaire de base.'
  if (type === 'SESSIONAL') return null
  if (parseHours(d.weekly_hours) === null) return 'Heures par semaine : entre 1 et 60.'
  if (d.allowances.some((a) => !a.allowance_type_id || !parseWhole(a.amount))) return 'Chaque prime a un nom et un montant.'
  if (new Set(d.allowances.map((a) => a.allowance_type_id)).size < d.allowances.length) return 'La même prime est notée deux fois.'
  return null
}

export function termValues(type: string, d: TermDraft): Record<string, unknown> {
  const sessional = type === 'SESSIONAL'
  return {
    base_salary: parseWhole(d.base_salary), weekly_hours: sessional ? null : String(parseHours(d.weekly_hours)),
    allowances: sessional ? [] : d.allowances.map((a) => ({ allowance_type_id: a.allowance_type_id, amount: parseWhole(a.amount) })),
  }
}

/** Le SMIG se réduit avec un temps partiel. */
export function isBelowMinimum(type: string, d: TermDraft): boolean {
  const salary = parseWhole(d.base_salary)
  const hours = parseHours(d.weekly_hours)
  return (type === 'PERMANENT' || type === 'FIXED_TERM') && salary !== null && hours !== null && salary < Math.round((MINIMUM_WAGE * Math.min(hours, 40)) / 40)
}

/** Un salaire du mois n'est pas le prix d'une vacation : le montant n'est repris que si l'unité reste la même. */
export function keepTerm(from: string, to: string, d: TermDraft): TermDraft {
  return (from === 'SESSIONAL') === (to === 'SESSIONAL') ? { base_salary: d.base_salary, weekly_hours: d.weekly_hours, allowances: d.allowances } : EMPTY_TERM
}

export function monthlyTotal(d: TermDraft): number {
  return (parseWhole(d.base_salary) ?? 0) + d.allowances.reduce((sum, a) => sum + (parseWhole(a.amount) ?? 0), 0)
}

export function checkContract(d: ContractDraft): string | null {
  if (!d.contract_type) return 'Choisissez le type de contrat.'
  if (!d.start_date) return 'Indiquez le début du contrat.'
  if ((d.contract_type === 'FIXED_TERM' || d.contract_type === 'INTERNSHIP') && !d.end_date) return 'Indiquez la date de fin.'
  if (d.contract_type !== 'PERMANENT' && d.end_date && d.end_date < d.start_date) return 'La fin du contrat vient avant son début.'
  return checkTerm(d.contract_type, d)
}

export function contractValues(d: ContractDraft): Record<string, unknown> {
  return {
    contract_type: d.contract_type, start_date: d.start_date, end_date: d.contract_type === 'PERMANENT' ? null : d.end_date || null, trial_end_date: d.contract_type === 'INTERNSHIP' ? null : d.trial_end_date || null,
    ...termValues(d.contract_type, d),
  }
}

/** Premiers jours de mois possibles pour un changement de salaire, du plus lointain (six mois) au plus ancien : après la dernière condition acceptée, avant la fin du contrat. */
export function effectiveMonths(today: string, after: string, end: string | null): string[] {
  const [y, m] = today.split('-').map(Number)
  const months: string[] = []
  for (let i = 6; ; i -= 1) {
    const day = new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 10)
    if (day <= after) return months
    if (!end || day <= end) months.push(day)
  }
}

/** Essai plus long que l'usage : un mois pour un agent d'exécution, trois pour les autres (convention collective générale). */
export function isLongTrial(category: PositionCategory, start: string, trialEnd: string): boolean {
  if (!start || !trialEnd) return false
  const [y, m, d] = start.split('-').map(Number)
  return trialEnd >= new Date(Date.UTC(y, m - 1 + (category === 'WORKER' ? 1 : 3), d)).toISOString().slice(0, 10)
}

export const EMPTY_QUALIFICATION: QualificationDraft = { kind: '', title: '', reference: '', issuer: '', issued_on: '', expires_on: '', is_active: true }

export function checkQualification(d: QualificationDraft): string | null {
  if (!d.kind || !d.title.trim()) return 'Indiquez la nature et l’intitulé.'
  if (d.issued_on && d.expires_on && d.expires_on < d.issued_on) return 'La fin de validité vient avant la date d’obtention.'
  return null
}

export type StaffView = 'PRESENT' | 'GONE' | 'ALL'

export function inView(row: StaffRow, view: StaffView): boolean {
  return view === 'ALL' || row.is_gone === (view === 'GONE')
}
