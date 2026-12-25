import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { PayInputKind, PayIssue, PayIssueCode, PayLine, PayrollRates, PayrollRun, PayrollStatus } from '../types'
import type { RateValues } from '../services/payrollService'

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** « décembre 2026 ». */
export const monthText = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
}
export const monthOf = (day: string) => `${day.slice(0, 7)}-01`

/** Mois qu'on peut ouvrir : la suite de la dernière paie, ou pour la première un des trois derniers mois. */
export function openableMonths(runs: PayrollRun[], today: string): string[] {
  const current = monthOf(today)
  if (runs.some((r) => r.status !== 'VALIDATED')) return []
  if (runs.length === 0) return [current, addMonths(current, -1), addMonths(current, -2)]
  const next = addMonths(runs.map((r) => r.month).sort().at(-1) as string, 1)
  return next <= current ? [next] : []
}

export const PAYROLL_STATUS: Record<PayrollStatus, string> = { DRAFT: 'En préparation', SUBMITTED: 'Attend la validation', VALIDATED: 'Validée' }
export const PAYROLL_TONES = { DRAFT: 'slate', SUBMITTED: 'amber', VALIDATED: 'green' } as const

export const INPUT_LABELS: Record<PayInputKind, string> = {
  BONUS: 'Prime du mois', ADJUSTMENT: 'Régularisation, en plus ou en moins', BENEFIT: 'Avantage en nature', REIMBURSEMENT: 'Remboursement de frais', DEDUCTION: 'Retenue sur le net',
}
export const INPUT_HELP: Record<PayInputKind, string> = {
  BONUS: 'Entre dans le brut : CNSS et impôt compris. Pour un 13e mois ou une indemnité de départ, demandez d’abord à votre expert-comptable comment les imposer.',
  ADJUSTMENT: 'Entre dans le brut. Mettez un signe moins pour retirer.',
  BENEFIT: 'Logement ou repas fourni, par exemple : compte dans le brut pour la CNSS et l’impôt, mais n’est pas versé.',
  REIMBURSEMENT: 'S’ajoute au net, sans CNSS ni impôt.',
  DEDUCTION: 'Se retire du net : un prêt, par exemple. Il faut un texte ou un accord écrit de la personne, et la loi limite ce qu’on peut retenir chaque mois.',
}

const ISSUES: Record<PayIssueCode, (detail: string) => string> = {
  NEGATIVE: (d) => `Il manque ${formatFcfa(Number(d))} pour ne pas descendre sous zéro. Réduisez les retenues, ou ajoutez une régularisation d’au moins ce montant ; ce que la personne doit encore se réclame à part.`,
  DEDUCTIONS: (d) => `Retenues : ${d} % du net. Vérifiez qu’elles respectent la limite légale.`,
  OVERTIME_CHANGED: (d) => `Des pointages ont changé après l’accord sur les heures supplémentaires (semaine du ${d}) : répondez de nouveau dans « Heures sup. ».`,
  OVERTIME_PENDING: (d) => `Heures supplémentaires sans réponse (semaine du ${d}) : elles ne sont pas payées.`,
  SHIFTS_MISSING: (d) => `${d} horaire${Number(d) > 1 ? 's' : ''} du planning sans pointage : payé${Number(d) > 1 ? 's' : ''} quand même. Notez une absence si la personne n’est pas venue.`,
  DEPARTURE_MISSING: (d) => `${d} départ${Number(d) > 1 ? 's' : ''} jamais pointé${Number(d) > 1 ? 's' : ''} : à corriger dans « Présences ».`,
  LEAVE_PENDING: () => 'Une demande de congé attend encore une réponse.',
  PROOF_MISSING: () => 'Le justificatif d’une absence n’est pas arrivé.',
  WORKED_ON_LEAVE: (d) => `${d} jour${Number(d) > 1 ? 's' : ''} pointé${Number(d) > 1 ? 's' : ''} pendant une absence acceptée : raccourcissez l’absence si la personne a travaillé.`,
  CNSS_NUMBER_MISSING: () => 'Pas de numéro CNSS au dossier.',
  BELOW_MINIMUM_WAGE: () => 'Salaire de base sous le minimum légal (SMIG).',
  ADVANCE_LEFT: (d) => `Le net ne suffit pas pour retenir toute l’avance : il manque ${formatFcfa(Number(d))}. Si la personne reste, la paie suivante reprendra ce reste ; si elle part, il se réclame à part.`,
  ADVANCE_ENDING: (d) => `Le contrat finit avec cette paie et il reste ${formatFcfa(Number(d))} d’avance à retenir. Notez le départ pour tout retenir maintenant, ou enregistrez la suite du contrat.`,
  LEAVING: (d) => (d === '' ? 'Départ : le congé non pris reste à calculer, puis à ajouter en prime.' : `Départ, solde de congé : ${d.replace('.', ',')} jour${Math.abs(Number(d)) >= 2 ? 's' : ''}. S’il en reste, ajoutez l’indemnité en prime.`),
}
export const issueText = (i: PayIssue) => ISSUES[i.code](i.detail ?? '')

const decimal = (n: number) => String(n).replace('.', ',')

/** Nombre d'heures, de jours ou de vacations d'une ligne. */
export function quantityText(l: PayLine): string {
  if (l.quantity === undefined) return ''
  if (l.code === 'OVERTIME') return `${decimal(l.quantity)} h`
  if (l.code === 'SESSIONS') return `${l.quantity} vacation${l.quantity > 1 ? 's' : ''}`
  return `${l.quantity} jour${l.quantity > 1 ? 's' : ''}`
}
export const rateText = (l: PayLine) => (l.rate === undefined || l.code === 'OVERTIME' ? '' : `${decimal(l.rate)} %`)

/** Nombre entier de francs, négatif compris ; vide si illisible. */
export function parseSigned(text: string): number | null {
  const clean = text.replace(/[\s\u00a0\u202f]/g, '').replace('−', '-')
  return /^-?\d{1,9}$/.test(clean) && Number(clean) !== 0 ? Number(clean) : null
}
export function parseRate(text: string): number | null {
  const clean = text.trim().replace(',', '.')
  return /^\d{1,3}(\.\d{1,2})?$/.test(clean) && Number(clean) <= 100 ? Number(clean) : null
}

export function checkPayInput(d: { employeeId: string; kind: string; label: string; amount: string }): string | null {
  if (!d.employeeId) return 'Choisissez la personne.'
  if (!d.kind) return 'Choisissez le type.'
  if (!d.label.trim()) return 'Donnez un libellé, tel qu’il paraîtra sur le bulletin.'
  const amount = parseSigned(d.amount)
  if (amount === null) return 'Indiquez un montant en francs entiers : ni virgule, ni point.'
  if (amount < 0 && d.kind !== 'ADJUSTMENT') return 'Seule une régularisation peut être négative.'
  return null
}

export interface RatesDraft {
  cnss_employee: string
  cnss_employer: string
  cnss_family: string
  vps: string
  tv_fee_march: string
  tv_fee_june: string
  tv_fee_above: string
  brackets: { up_to: string; rate: string }[]
}
const PERCENTS = ['cnss_employee', 'cnss_employer', 'cnss_family', 'vps'] as const
const AMOUNTS = ['tv_fee_march', 'tv_fee_june', 'tv_fee_above'] as const

export function ratesDraft(r: PayrollRates): RatesDraft {
  return {
    cnss_employee: decimal(r.cnss_employee), cnss_employer: decimal(r.cnss_employer), cnss_family: decimal(r.cnss_family), vps: decimal(r.vps),
    tv_fee_march: String(r.tv_fee_march), tv_fee_june: String(r.tv_fee_june), tv_fee_above: String(r.tv_fee_above),
    brackets: r.its_brackets.map((b) => ({ up_to: b.up_to === null ? '' : String(b.up_to), rate: decimal(b.rate) })),
  }
}

/** Taux en vigueur un mois donné ; les lignes vont de la plus récente à la plus ancienne. */
export const ratesAt = (rows: PayrollRates[], month: string): PayrollRates | undefined => rows.find((r) => r.effective_month <= month) ?? rows.at(-1)

/** Taux prêts à envoyer, ou le premier problème trouvé. */
export function ratesValues(d: RatesDraft): RateValues | string {
  const whole = (text: string) => (/^\d+$/.test(text.replace(/[\s\u00a0\u202f]/g, '')) ? Number(text.replace(/[\s\u00a0\u202f]/g, '')) : null)
  const percents = PERCENTS.map((k) => parseRate(d[k]))
  if (percents.some((n) => n !== null && n > 50)) return 'Un taux dépasse 50 %.'
  if (percents.includes(null)) return 'Un taux est vide ou illisible : écrivez par exemple 3,6.'
  const amounts = AMOUNTS.map((k) => whole(d[k]))
  if (amounts.includes(null)) return 'Un montant de la redevance est vide ou illisible.'
  if (amounts[0] as number > 100000 || amounts[1] as number > 100000) return 'La redevance ne dépasse pas 100 000 francs.'
  const brackets = d.brackets.map((b, i) => ({ up_to: i === d.brackets.length - 1 ? null : whole(b.up_to), rate: parseRate(b.rate) }))
  if (brackets.some((b, i) => b.rate === null || (b.up_to === null && i < brackets.length - 1))) return 'Une tranche de l’impôt est vide ou illisible.'
  if (brackets.some((b, i) => i > 0 && b.up_to !== null && b.up_to <= (brackets[i - 1].up_to ?? 0))) return 'Les tranches de l’impôt vont de la plus basse à la plus haute.'
  return {
    ...(Object.fromEntries([...PERCENTS.map((k, i) => [k, percents[i]]), ...AMOUNTS.map((k, i) => [k, amounts[i]])]) as Omit<RateValues, 'its_brackets'>),
    its_brackets: brackets as RateValues['its_brackets'],
  }
}
