import { formatDate } from '@/core/format/dates'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { categoryLabel } from '@/modules/finance/types'
import type { AuxiliaryType, PeriodCheck, PeriodRow, ToPost, Usage } from '../types'

export const AUXILIARY_LABELS: Record<AuxiliaryType, string> = {
  PATIENT: 'Patients',
  INSURER: 'Assureurs',
  SUPPLIER: 'Fournisseurs',
  STAFF: 'Personnel',
  OTHER: 'Débiteurs et créditeurs divers',
}

export const AUXILIARY_ONE: Record<AuxiliaryType, string> = {
  PATIENT: 'Patient',
  INSURER: 'Assureur',
  SUPPLIER: 'Fournisseur',
  STAFF: 'Membre du personnel',
  OTHER: 'Débiteur ou créditeur',
}

export const ENTRY_STATUS_LABELS: Record<string, string> = {
  TO_VALIDATE: 'À valider',
  POSTED: 'Validée',
  REFUSED: 'Refusée',
  CANCELLED: 'Retirée',
}

export const CLASS_LABELS: Record<number, string> = {
  1: 'Classe 1 : ressources durables',
  2: 'Classe 2 : immobilisations',
  3: 'Classe 3 : stocks',
  4: 'Classe 4 : tiers',
  5: 'Classe 5 : trésorerie',
  6: 'Classe 6 : charges',
  7: 'Classe 7 : produits',
  8: 'Classe 8 : autres charges et produits',
}

const SOURCES: Record<string, [string, string]> = {
  INVOICE: ['Facture de patient', 'Annulation d’une facture de patient'],
  PAYMENT: ['Encaissement', 'Annulation d’un encaissement'],
  REFUND: ['Remboursement d’un patient', 'Annulation d’un remboursement'],
  WAIVER: ['Dispense de paiement', 'Annulation d’une dispense'],
  CASH_SESSION: ['Écart de caisse', 'Annulation d’un écart de caisse'],
  SUPPLIER_INVOICE: ['Facture de fournisseur', 'Annulation d’une facture de fournisseur'],
  SUPPLIER_PAYMENT: ['Paiement d’un fournisseur', 'Annulation d’un paiement de fournisseur'],
  INSURER_SETTLEMENT: ['Règlement d’un assureur', 'Annulation d’un règlement d’assureur'],
  YEAR_RESULT: ['Clôture de l’année', 'Annulation de la clôture de l’année'],
  DEPRECIATION: ['Amortissements', 'Annulation d’amortissements'],
  ASSET_DISPOSAL: ['Sortie d’une immobilisation', 'Annulation d’une sortie d’immobilisation'],
  PAYROLL: ['Paie du mois', 'Annulation d’une paie'],
  STAFF_PAYMENT: ['Paiement du personnel, de la CNSS ou des impôts', 'Annulation d’un paiement du personnel'],
  STAFF_RETURN: ['Argent d’un agent revenu sur le compte', 'Annulation d’un retour'],
  FUNDS_TRANSFER: ['Mouvement entre banque et caisse', 'Annulation d’un mouvement entre banque et caisse'],
}

export function sourceLabel(s: { source_type: string | null; source_event: string | null }): string {
  const pair = SOURCES[s.source_type ?? '']
  return pair ? pair[s.source_event === 'CANCEL' ? 1 : 0] : 'Saisie à la main'
}

/** Écran du document, pour qui a le droit de l'ouvrir. */
export function sourceLink(s: { source_type: string | null; source_id: string | null }, sees: { invoices: boolean; treasury: boolean }): string | null {
  if (s.source_type === 'SUPPLIER_INVOICE' && sees.invoices) return `/achats/factures/${s.source_id}`
  if (!sees.treasury) return null
  return s.source_type === 'SUPPLIER_PAYMENT' ? `/tresorerie/paiements/${s.source_id}` : s.source_type === 'INSURER_SETTLEMENT' ? '/tresorerie/assureurs'
    : s.source_type === 'FUNDS_TRANSFER' ? '/tresorerie/mouvements' : null
}

/** Même document : même clé. */
export function toPostKey(d: Pick<ToPost, 'source_type' | 'source_id' | 'source_event'>): string {
  return `${d.source_type}/${d.source_id}/${d.source_event}`
}

const USAGES: Record<string, string> = {
  PATIENTS: 'Ce que doivent les patients',
  INSURERS: 'Ce que doivent les assureurs',
  SUPPLIERS: 'Ce que la clinique doit aux fournisseurs',
  CASH: 'Espèces en caisse',
  MOBILE_MONEY: 'Mobile money',
  CARD: 'Paiements par carte',
  TRANSFER: 'Virements reçus',
  CHEQUE: 'Chèques reçus',
  CASH_SURPLUS: 'Excédent de caisse',
  CASH_SHORTAGE: 'Manque de caisse supporté par la clinique',
  CASHIER_SHORTAGE: 'Manque de caisse dû par le caissier',
  HEALTH_PURCHASES: 'Achats de produits de santé',
  VAT_COLLECTED: 'TVA facturée aux patients',
  VAT_DEDUCTIBLE: 'TVA récupérable des fournisseurs',
  AIB: 'AIB payé aux fournisseurs',
  BANK_FEES: 'Frais de banque et de mobile money',
  INSURER_LOSS: 'Sommes refusées par les assureurs et abandonnées',
  ASSET_SUPPLIERS: 'Ce que la clinique doit aux fournisseurs d’équipements',
  VAT_ASSETS: 'TVA récupérable sur les équipements',
  DEPRECIATION: 'Dotations aux amortissements',
  DISPOSAL_VALUE: 'Valeur des biens sortis (vendus, au rebut, perdus)',
  DISPOSAL_PROCEEDS: 'Prix de vente des biens',
  DISPOSAL_RECEIVABLE: 'Ce que doivent les acheteurs de biens',
  SALARIES: 'Salaires bruts',
  SALARIES_DUE: 'Salaires à payer, en un seul montant',
  SALARY_ADVANCES: 'Avances sur salaire',
  SALARY_DEDUCTIONS: 'Retenues sur salaire (manque de caisse, prêt)',
  BENEFITS_IN_KIND: 'Avantages en nature des agents',
  EXPENSE_REFUNDS: 'Frais remboursés aux agents',
  SOCIAL_CHARGES: 'CNSS, part de la clinique',
  PAYROLL_TAX: 'Versement patronal sur salaires (VPS)',
  CNSS_FAMILY: 'CNSS à payer : prestations familiales',
  CNSS_ACCIDENT: 'CNSS à payer : accidents du travail',
  CNSS_RETIREMENT: 'CNSS à payer : retraite',
  SALARY_TAX_DUE: 'Impôt retenu sur les salaires, à payer',
  PAYROLL_TAX_DUE: 'VPS à payer',
}

export function usageLabel(u: Pick<Usage, 'code' | 'method_name'>): string {
  if (u.method_name) return `Encaissements par ${u.method_name}`
  if (u.code.startsWith('REVENUE_')) {
    return `Recettes : ${categoryLabel(u.code.slice('REVENUE_'.length)).toLowerCase()}`
  }
  return USAGES[u.code] ?? u.code
}

/** « décembre 2026 ». */
export function monthLabel(startDate: string): string {
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${startDate}T00:00:00Z`))
}

export function checkText(c: PeriodCheck): string {
  const n = c.items
  const many = n > 1
  const example = c.detail ? `, dont ${c.detail}` : ''
  switch (c.code) {
    case 'CASH_SESSIONS': return many ? `${n} sessions de caisse ne sont pas encore validées par le directeur financier.` : 'Une session de caisse n’est pas encore validée par le directeur financier.'
    case 'TO_POST': return many ? `${n} documents attendent d’être comptabilisés${example}.` : `Un document attend d’être comptabilisé${c.detail ? ` : ${c.detail}` : ''}.`
    case 'TO_VALIDATE': return many ? `${n} écritures attendent d’être validées${example}.` : 'Une écriture attend d’être validée.'
    case 'SUPPLIER_INVOICES': return many ? `${n} factures de fournisseurs n’ont pas encore leur bon à payer : elles iront dans un mois suivant. Si la dépense est de ce mois, passez-la par une écriture au compte 408 (factures non parvenues), à annuler ensuite.` : `La facture de fournisseur ${c.detail ?? ''} n’a pas encore son bon à payer : elle ira dans un mois suivant. Si la dépense est de ce mois, passez-la par une écriture au compte 408 (factures non parvenues), à annuler ensuite.`
    case 'NEGATIVE_CASH': return `Le compte ${c.detail ?? ''} est au crédit en fin de mois. Une caisse ou un compte mobile money ne peut pas contenir moins que rien : cherchez une sortie en double ou une recette oubliée.`
    case 'TREASURY_TO_CONFIRM': return many ? `${n} règlements d’assureurs ou mouvements de fonds attendent le directeur financier${example} : sans sa confirmation, ils n’entrent pas en comptabilité.` : `${c.detail ?? 'Un document de trésorerie'} attend la confirmation du directeur financier : sans elle, il n’entre pas en comptabilité.`
    case 'PAYMENTS_TO_COMPLETE': return many ? `${n} paiements signés ne sont pas notés comme partis${example}. S’ils sont partis ce mois-ci, le comptable note leur date dans « Trésorerie ».` : `Le paiement ${c.detail ?? ''} est signé mais pas noté comme parti. S’il est parti ce mois-ci, le comptable note sa date dans « Trésorerie ».`
    case 'PAYROLL_MISSING': return `La paie de ce mois n’est pas validée${c.detail ? ` (${c.detail})` : ''} : les salaires iront dans un mois suivant. Attendez-la pour que la charge soit au bon mois.`
    case 'STAFF_PAYMENTS_TO_COMPLETE': return many ? `${n} paiements du personnel sont signés mais pas notés comme partis${example}. S’ils sont partis ce mois-ci, le comptable note leur date dans « Personnel », « Paiements ».` : `Le paiement du personnel ${c.detail ?? ''} est signé mais pas noté comme parti. S’il est parti ce mois-ci, le comptable note sa date dans « Personnel », « Paiements ».`
    case 'NEGATIVE_CHEQUES': return `Le compte ${c.detail ?? ''} (chèques à encaisser) est au crédit : les remises en banque dépassent les chèques enregistrés. Cherchez un chèque non saisi, une caisse pas encore validée, une remise saisie deux fois, ou un chèque rejeté dont la remise n’a pas été corrigée.`
    case 'FIRST_POSTING': return 'Le premier passage en comptabilité n’est pas fait : le comptable le lance dans « À comptabiliser », après avoir vérifié la date de départ et les comptes.'
    case 'READY': return many ? `${n} documents ne sont pas encore passés${example} : la clôture les passera d’abord. Si l’un d’eux est en erreur, elle s’arrêtera et vous le dira.` : `Un document n’est pas encore passé${c.detail ? ` (${c.detail})` : ''} : la clôture le passera d’abord. S’il est en erreur, elle s’arrêtera et vous le dira.`
    case 'ASSETS_TO_REGISTER': return many ? `${n} achats d’équipements n’ont pas encore leur fiche au registre des immobilisations${example} : ils ne s’amortissent pas.` : `L’achat d’équipement ${c.detail ?? ''} n’a pas encore sa fiche au registre des immobilisations : il ne s’amortit pas.`
    case 'ASSETS_TO_VALIDATE': return many ? `${n} fiches d’immobilisations attendent le directeur financier${example} : sans sa validation, ces biens ne s’amortissent pas.` : `La fiche ${c.detail ?? 'd’une immobilisation'} attend le directeur financier : sans sa validation, ce bien ne s’amortit pas.`
    case 'ASSET_CHANGES_TO_VALIDATE': return many ? `${n} mises en service, révisions ou sorties d’immobilisations attendent le directeur financier${example}.` : `La mise en service, la révision ou la sortie du bien ${c.detail ?? ''} attend le directeur financier.`
    case 'ASSET_ACCOUNT_GAP': return `${many ? `${n} comptes d’immobilisations, dont le ${c.detail ?? ''}, ne correspondent` : `Le compte ${c.detail ?? ''} ne correspond`} pas au registre des immobilisations : cherchez un achat laissé de côté sans être reclassé (petit matériel en 6056, par exemple) ou une écriture passée à la main.`
    case 'ASSET_INVENTORY_MISSING': return many ? `${n} biens du registre n’ont pas été comptés pour cette année${example}. La loi demande un inventaire chaque année (un comptage de janvier à mars vaut pour l’année d’avant) : lancez-le dans « Immobilisations, Inventaires ». Le registre montre lesquels, avec son filtre « Inventaire ».` : `Le bien ${c.detail ?? ''} n’a pas été compté pour cette année. La loi demande un inventaire chaque année : lancez-le dans « Immobilisations, Inventaires ».`
    case 'ASSET_NOT_FOUND': return many ? `${n} biens pas trouvés au dernier inventaire sont encore au registre${example} : demandez leur sortie, ou cherchez-les encore. Ils se voient dans « Immobilisations, Registre », filtre « Inventaire ».` : `Le bien ${c.detail ?? ''}, pas trouvé au dernier inventaire, est encore au registre : demandez sa sortie, ou cherchez-le encore.`
    case 'OPEN_TRANSFERS': return 'Le compte 585 (virements de fonds) n’est pas à zéro : un versement de la caisse à la banque n’a que sa sortie ou que son arrivée.'
    case 'PREVIOUS_YEAR': return `L’exercice ${c.detail ?? 'précédent'} n’est pas encore clos : commencez par lui.`
    case 'MONTHS_OPEN': return many ? `${n} mois de cet exercice sont encore ouverts. Clôturez-les un par un, dans l’ordre.` : 'Un mois de cet exercice est encore ouvert : clôturez-le.'
    case 'NO_DEPRECIATION': return 'La clinique a du matériel ou des bâtiments, mais aucun amortissement n’est passé cette année (compte 681).'
    case 'NO_STOCK_CHANGE': return 'Des achats de médicaments ou de fournitures sont enregistrés, mais aucune variation de stock (compte 603). Comptez ce qui reste au 31 décembre.'
    case 'NO_INCOME_TAX': return 'Aucun impôt sur le résultat n’est passé (compte 89).'
    case 'PRIOR_RESULT': return 'Le résultat d’une année précédente n’est pas encore réparti (comptes 131 et 139). Trois modèles d’écriture sont prêts pour cela.'
    case 'LATE_DOCUMENTS': return many ? `${n} pièces datées de cette année sont arrivées après la clôture de leur mois${example} : elles compteront l’année suivante.` : `La pièce ${c.detail ?? ''} est datée de cette année mais arrivée après la clôture de son mois : elle comptera l’année suivante.`
    default: return c.code
  }
}

/** Mois dans lequel une pièce entrerait : le sien, ou le premier jour ouvert ensuite s'il est clos. Null : aucun mois ouvert. */
export function openDate(periods: Pick<PeriodRow, 'start_date' | 'end_date' | 'status'>[], date: string): string | null {
  const open = periods.filter((p) => p.status === 'OPEN' && p.end_date >= date).sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  if (!open) return null
  return open.start_date > date ? open.start_date : date
}

/** Exercice (dates de début et de fin) qui contient cette date. */
export function yearBounds(periods: Pick<PeriodRow, 'fiscal_year_id' | 'start_date' | 'end_date'>[], date: string): { from: string; to: string } | null {
  const year = periods.find((p) => p.start_date <= date && date <= p.end_date)?.fiscal_year_id
  if (!year) return null
  const months = periods.filter((p) => p.fiscal_year_id === year)
  return { from: months.map((p) => p.start_date).sort()[0], to: months.map((p) => p.end_date).sort().at(-1) as string }
}

/** Aujourd'hui, ou le dernier jour ouvert en comptabilité quand l'exercice d'aujourd'hui n'existe pas encore. */
export function lastDay(periods: Pick<PeriodRow, 'end_date'>[], today: string): string {
  const end = periods.map((p) => p.end_date).sort().at(-1)
  return end && end < today ? end : today
}

/** Un solde : « 5 000 » et son côté. */
export function sideText(balance: number): string {
  return balance > 0 ? 'débiteur' : balance < 0 ? 'créditeur' : 'soldé'
}

export function periodText(from: string, to: string): string {
  return `du ${formatDate(from)} au ${formatDate(to)}`
}

/** Montant d'une colonne débit ou crédit : rien pour zéro, le signe moins pour une annulation. */
export function amountText(value: number): string {
  return value === 0 ? '' : formatNumber(value)
}

/** Ce qui empêche de lire cette période, ou null. */
export function periodProblem(from: string, to: string): string | null {
  if (!from || !to) return 'Indiquez les deux dates.'
  return from > to ? 'La première date doit précéder la seconde.' : null
}

export interface Quarter {
  number: number
  label: string
  end: string
  /** Fin du trimestre suivant : dernier jour pour l'arrêter (AUDCIF, article 22). */
  deadline: string
  /** LOCKED arrêté ; READY à arrêter ; WAITING mois encore ouverts ; PREVIOUS_YEAR année d'avant pas close ; WITH_YEAR s'arrête avec l'année. */
  state: 'LOCKED' | 'READY' | 'WAITING' | 'PREVIOUS_YEAR' | 'WITH_YEAR'
}

/** Trimestres terminés d'un exercice, avec ce qui reste à faire. */
export function endedQuarters(periods: PeriodRow[], yearId: string, today: string, previousYearOpen = false): Quarter[] {
  const months = periods.filter((p) => p.fiscal_year_id === yearId)
  return [1, 2, 3, 4].flatMap((number) => {
    const last = months.find((p) => Number(p.start_date.slice(5, 7)) === number * 3)
    if (!last || last.end_date >= today) return []
    const year = Number(last.end_date.slice(0, 4))
    const deadline = ['', `${year}-06-30`, `${year}-09-30`, `${year}-12-31`, `${year + 1}-03-31`][number]
    const open = periods.some((p) => p.end_date <= last.end_date && p.status === 'OPEN')
    const state: Quarter['state'] = last.locked_at ? 'LOCKED' : number === 4 ? 'WITH_YEAR' : open ? 'WAITING' : previousYearOpen ? 'PREVIOUS_YEAR' : 'READY'
    return [{ number, label: `${number === 1 ? '1er' : `${number}e`} trimestre ${year}`, end: last.end_date, deadline, state }]
  })
}

/** Lignes d'un état à montrer : un poste vide se cache, un total reste. */
export function shownRows<T extends { code: string; is_total: boolean }>(rows: T[], amounts: (row: T) => (number | null)[], all: boolean): T[] {
  // Ce poste n'est pas dans le modèle officiel : vide, il ne se montre jamais.
  return rows.filter((r) => amounts(r).some((a) => a) || (r.code !== 'PRIOR' && (all || r.is_total)))
}
