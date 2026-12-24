import { formatDate } from '@/core/format/dates'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { Alert, AlertCode, ContractStatus, ContractType, DepartureReason, HistoryEvent, MaritalStatus, PayProfile, PositionCategory, QualificationKind, TermStatus } from '../types'

export const CATEGORY_LABELS: Record<PositionCategory, string> = { WORKER: 'Agent d’exécution', SUPERVISOR: 'Agent de maîtrise', EXECUTIVE: 'Cadre' }
export const CONTRACT_LABELS: Record<ContractType, string> = { PERMANENT: 'CDI', FIXED_TERM: 'CDD', INTERNSHIP: 'Stage', SESSIONAL: 'Vacations' }
export const PROFILE_LABELS: Record<PayProfile, string> = { EMPLOYEE: 'Salarié', PROVIDER: 'Prestataire' }
export const CONTRACT_STATUS: Record<ContractStatus, string> = { TO_VALIDATE: 'Attend une réponse', ACTIVE: 'Accepté', ENDED: 'Terminé', REFUSED: 'Refusé', CANCELLED: 'Annulé' }
export const TERM_STATUS: Record<TermStatus, string> = { TO_VALIDATE: 'Attend une réponse', ACTIVE: 'Accepté', REFUSED: 'Refusé', CANCELLED: 'Retiré' }
export const MARITAL_LABELS: Record<MaritalStatus, string> = { SINGLE: 'Célibataire', MARRIED: 'Marié(e)', DIVORCED: 'Divorcé(e)', WIDOWED: 'Veuf ou veuve' }
export const DEPARTURE_LABELS: Record<DepartureReason, string> = {
  RESIGNATION: 'Démission', DISMISSAL: 'Licenciement', END_OF_CONTRACT: 'Fin de contrat', RETIREMENT: 'Retraite', MUTUAL: 'Accord entre les deux parties', DEATH: 'Décès', NO_SHOW: 'Jamais venu(e)', OTHER: 'Autre',
}
export const QUALIFICATION_LABELS: Record<QualificationKind, string> = { DIPLOMA: 'Diplôme', LICENSE: 'Inscription à l’ordre', CERTIFICATE: 'Certificat' }
export const EVENT_LABELS: Record<HistoryEvent, string> = {
  HIRED: 'Embauche', HIRE_DATE: 'Date d’embauche corrigée', ASSIGNMENT: 'Changement d’affectation', DEPARTURE: 'Départ', DEPARTURE_CANCELLED: 'Départ annulé', RETURN: 'Retour', ACCOUNT_LINKED: 'Compte relié', ACCOUNT_UNLINKED: 'Compte détaché',
}

export function options<K extends string>(labels: Record<K, string>): { value: K; label: string }[] {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }))
}

export function salaryText(type: ContractType, amount: number): string {
  return `${formatFcfa(amount)} ${type === 'SESSIONAL' ? 'par vacation' : 'par mois'}`
}

export function contractPeriod(start: string, end: string | null): string {
  return end ? `du ${formatDate(start)} au ${formatDate(end)}` : `depuis le ${formatDate(start)}`
}

/** « 3 ans et 2 mois » de présence. */
export function seniorityText(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const months = (ty - fy) * 12 + tm - fm - (td < fd ? 1 : 0)
  if (months < 1) return 'moins d’un mois'
  const years = Math.floor(months / 12)
  const rest = months % 12
  return [years > 0 && `${years} an${years > 1 ? 's' : ''}`, rest > 0 && `${rest} mois`].filter(Boolean).join(' et ')
}

const ALERTS: Record<AlertCode, (a: Alert) => { text: string; todo: string }> = {
  CONTRACT_EXPIRED: (a) => ({ text: `Son contrat ${a.detail} est fini depuis le ${formatDate(a.due_date)}`, todo: 'Proposez un nouveau contrat, ou notez son départ.' }),
  CONTRACT_ENDING: (a) => ({ text: `Son contrat ${a.detail} finit le ${formatDate(a.due_date)}`, todo: 'Préparez la suite : nouveau contrat ou départ.' }),
  TRIAL_ENDING: (a) => ({ text: `Sa période d’essai finit le ${formatDate(a.due_date)}`, todo: 'Décidez avant cette date de garder la personne ou non.' }),
  NO_CONTRACT: () => ({ text: 'Aucun contrat accepté', todo: 'Proposez son contrat : sans lui, pas de paie.' }),
  CONTRACT_PENDING: () => ({ text: 'Contrat proposé, pas encore accepté', todo: 'Le directeur ou le directeur financier doit répondre.' }),
  PROPOSAL_REFUSED: (a) => ({ text: `Proposition refusée : « ${a.detail} »`, todo: 'Proposez autre chose, si besoin.' }),
  QUALIFICATION_EXPIRED: (a) => ({ text: `« ${a.detail} » n’est plus valable depuis le ${formatDate(a.due_date)}`, todo: 'Demandez le document renouvelé, puis changez sa date.' }),
  QUALIFICATION_ENDING: (a) => ({ text: `« ${a.detail} » finit le ${formatDate(a.due_date)}`, todo: 'Demandez son renouvellement.' }),
  LICENSE_MISSING: (a) => ({ text: `Pas d’inscription à l’ordre au dossier (poste : ${a.detail})`, todo: 'Ajoutez-la dans les diplômes.' }),
  CNSS_MISSING: () => ({ text: 'Pas de numéro CNSS', todo: 'Complétez le dossier : la déclaration à la CNSS le demande.' }),
  TAX_ID_MISSING: () => ({ text: 'Pas de numéro IFU', todo: 'Complétez le dossier : ses factures doivent le porter.' }),
  BELOW_MINIMUM_WAGE: () => ({ text: 'Salaire sous le minimum légal (SMIG)', todo: 'Proposez un changement de salaire.' }),
  MANAGER_LEFT: (a) => ({ text: `${a.detail}, responsable direct, est parti(e)`, todo: 'Choisissez un autre responsable.' }),
  ACCOUNT_OPEN: (a) => ({ text: `Parti(e) le ${formatDate(a.due_date)}, mais son compte ${a.detail} est encore ouvert`, todo: 'Demandez à l’administrateur de le fermer.' }),
}
export const alertText = (a: Alert) => ALERTS[a.code](a)
/** Déjà en faute, et pas seulement à prévoir. */
export const isUrgent = (code: AlertCode) => ['CONTRACT_EXPIRED', 'NO_CONTRACT', 'CONTRACT_PENDING', 'QUALIFICATION_EXPIRED', 'BELOW_MINIMUM_WAGE', 'ACCOUNT_OPEN'].includes(code)
