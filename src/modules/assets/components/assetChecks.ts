import { addDays, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatDate } from '@/core/format/dates'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { Asset, AssetValues, Category, Method, PurchaseLine } from '../types'
import { decliningFactor } from './assetDisplay'

/** En dessous, un matériel passe d'habitude en charge (seuil provisoire, à confirmer par l'expert-comptable). */
export const SMALL_EQUIPMENT_LIMIT = 250_000
export const MAX_COPIES = 200

/** Fiche telle que saisie (textes bruts). Les montants sont ceux de tous les biens réunis. */
export interface AssetDraft {
  name: string
  brand: string
  model: string
  categoryId: string
  parentId: string
  supplierId: string
  cost: string
  acquisitionDate: string
  inServiceDate: string
  method: Method | ''
  years: string
  months: string
  residual: string
  hasOpening: boolean
  openingAccumulated: string
  openingDate: string
  funding: string
  serviceId: string
  location: string
  custodian: string
  condition: string
  warrantyEnd: string
  notes: string
  /** Autres achats compris dans la valeur : part prise sur chacun, par ligne d'écriture. */
  others: Record<string, string>
  /** Un code et un numéro de série par bien. */
  units: { tag: string; serial: string }[]
}

export const EMPTY_UNIT = { tag: '', serial: '' }

/** Partage en parts entières : les premiers francs restants vont aux premières parts. */
export function share(total: number, count: number): number[] {
  const base = Math.floor(total / count)
  return Array.from({ length: count }, (_, i) => base + (i < total - base * count ? 1 : 0))
}

/** Durée en mois, ou null si elle est vide ou illisible. */
export function lifeMonths(d: Pick<AssetDraft, 'years' | 'months'>): number | null {
  const years = d.years.trim() === '' ? 0 : parseWhole(d.years)
  const months = d.months.trim() === '' ? 0 : parseWhole(d.months)
  return years == null || months == null || years * 12 + months === 0 ? null : years * 12 + months
}

export function lifeFields(months: number | null): Pick<AssetDraft, 'years' | 'months'> {
  return { years: months && months >= 12 ? String(Math.floor(months / 12)) : '', months: months && months % 12 ? String(months % 12) : '' }
}

const amount = (text: string) => (text.trim() === '' ? 0 : parseWhole(text))

export function othersTotal(d: Pick<AssetDraft, 'others'>): number {
  return Object.values(d.others).reduce((sum, text) => sum + (parseWhole(text) ?? 0), 0)
}

// ------------------------------------------------------------------ calcul, comme la base le fait (mois de 30 jours)

function dayRank(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return y * 360 + m * 30 + (d === last ? 30 : d)
}

/**
 * Amorti du premier jour à `to` compris. Sert à proposer ou à annoncer un montant : la base refait le calcul.
 * `days` : jours qui restent à amortir, quand une partie l'est déjà.
 */
export function theoretical(v: { base: number; method: Method; lifeMonths: number; from: string; to: string; days?: number }): number {
  if (v.method === 'NONE') return 0
  let from = v.method === 'DECLINING' ? `${v.from.slice(0, 7)}-01` : v.from
  if (v.to < from) return 0
  const duration = v.days ?? v.lifeMonths * 30
  let days = Math.min(dayRank(v.to) - dayRank(from) + 1, duration)
  if (days >= duration) return v.base
  if (v.method === 'LINEAR') return Math.round((v.base * days) / duration)
  const rate = decliningFactor(v.lifeMonths) / (v.lifeMonths * 30)
  let rest = v.base
  let left = duration
  while (days > 0) {
    const year = from.slice(0, 4)
    const step = Math.min(dayRank(`${year}-12-31`) - dayRank(from) + 1, days)
    rest -= rest * Math.max(rate, 1 / left) * step
    left -= step
    days -= step
    from = `${Number(year) + 1}-01-01`
  }
  return Math.round(v.base - rest)
}

/** Amortissement que le bien aurait déjà à la date de reprise, ou null si la fiche ne permet pas de le dire. */
export function suggestedOpening(d: AssetDraft): number | null {
  const months = lifeMonths(d)
  const cost = parseWhole(d.cost)
  const residual = amount(d.residual)
  if (!d.hasOpening || !d.openingDate || !d.inServiceDate || !months || !d.method || d.method === 'NONE' || !cost || residual == null || residual > cost) return null
  return theoretical({ base: cost - residual, method: d.method, lifeMonths: months, from: d.inServiceDate, to: d.openingDate })
}

type Depreciable = Pick<Asset, 'method' | 'life_months' | 'in_service_date' | 'cost' | 'residual_value' | 'opening_date' | 'opening_accumulated'>

/** Ce que la validation d'une fiche fait passer aussitôt : les mois finis depuis la mise en service, puis le montant par mois (linéaire). */
export function catchUp(a: Depreciable, today: string): { to: string; amount: number; monthly: number | null } | null {
  if (a.method === 'NONE' || a.life_months === null || a.in_service_date === null) return null
  const to = previousMonthEnd(today)
  let from = a.method === 'DECLINING' ? `${a.in_service_date.slice(0, 7)}-01` : a.in_service_date
  let days = a.life_months * 30
  if (a.opening_date !== null && a.opening_date >= from) {
    days -= dayRank(a.opening_date) - dayRank(from) + 1
    from = addDays(a.opening_date, 1)
  }
  if (days <= 0) return null
  const base = a.cost - a.residual_value - a.opening_accumulated
  const amount = theoretical({ base, method: a.method, lifeMonths: a.life_months, from, to, days })
  const rest = base - amount
  return { to, amount, monthly: a.method === 'LINEAR' && rest > 0 ? Math.min(Math.round((base * 30) / days), rest) : null }
}

/** Amortissement qu'un bien repris aurait déjà d'après sa durée, quand la fiche en dit un autre. */
export function openingGap(a: Depreciable): number | null {
  if (a.opening_date === null || a.in_service_date === null || a.life_months === null || a.method === 'NONE') return null
  const expected = theoretical({ base: a.cost - a.residual_value, method: a.method, lifeMonths: a.life_months, from: a.in_service_date, to: a.opening_date })
  // Un arrondi ou un prorata compté autrement n'est pas une erreur.
  return Math.abs(expected - a.opening_accumulated) > a.cost / 100 ? expected : null
}

/** Mois qu'un plan a encore devant lui, une fois passé ce qui l'est (`to`). */
export function remainingMonths(p: { from_date: string | null; duration_days: number | null }, to: string | null): number | null {
  if (p.from_date === null || p.duration_days === null) return null
  const used = to === null || to < p.from_date ? 0 : dayRank(to) - dayRank(p.from_date) + 1
  return Math.max(Math.round((p.duration_days - used) / 30), 0)
}

/** Dernier jour du mois précédent. */
export function previousMonthEnd(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10)
}

// ------------------------------------------------------------------ saisie

/** Durée et mode proposés par la famille. */
export function categoryFields(c: Category): Pick<AssetDraft, 'categoryId' | 'method' | 'years' | 'months'> {
  return { categoryId: c.id, method: c.default_method, ...lifeFields(c.default_life_months) }
}

/** Fiche proposée depuis un achat : ce que dit la facture est déjà rempli. */
export function newDraft(line: PurchaseLine, categories: Category[]): AssetDraft {
  const usable = categories.filter((c) => c.is_active && c.asset_account_id === line.account_id)
  const item = line.items?.length === 1 ? line.items[0] : null
  const count = item && line.registered_amount === 0 && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= MAX_COPIES ? item.quantity : 1
  return {
    name: (item?.description ?? '').slice(0, 150), brand: '', model: '', categoryId: '', parentId: '', supplierId: line.supplier_id ?? '',
    // Un solde de départ réunit souvent plusieurs biens : on ne propose pas sa valeur entière.
    cost: line.is_opening ? '' : String(line.remaining_amount),
    acquisitionDate: line.is_opening ? '' : line.document_date, inServiceDate: '', method: '', years: '', months: '', residual: '', hasOpening: line.is_opening,
    openingAccumulated: '', openingDate: line.is_opening ? addDays(line.document_date, -1) : '', funding: 'OWN', serviceId: '', location: '', custodian: '', condition: 'WORKING', warrantyEnd: '', notes: '',
    others: {}, units: Array.from({ length: count }, () => EMPTY_UNIT), ...(usable.length === 1 ? categoryFields(usable[0]) : {}),
  }
}

export function draftOf(a: Asset): AssetDraft {
  const main = a.sources.find((s) => s.entry_line_id === a.source_line_id)
  // Des soldes de départ : l'amortissement déjà passé se demande toujours.
  const openingDate = a.opening_date ?? (main?.is_opening ? addDays(main.document_date, -1) : null)
  return {
    name: a.name, brand: a.brand ?? '', model: a.model ?? '', categoryId: a.category_id, parentId: a.parent_asset_id ?? '', supplierId: a.supplier_id ?? '', cost: String(a.cost),
    acquisitionDate: a.acquisition_date, inServiceDate: a.in_service_date ?? '', method: a.method, ...lifeFields(a.life_months), residual: a.residual_value ? String(a.residual_value) : '',
    hasOpening: openingDate !== null, openingAccumulated: a.opening_accumulated ? String(a.opening_accumulated) : '', openingDate: openingDate ?? '', funding: a.funding,
    serviceId: a.service_id ?? '', location: a.location ?? '', custodian: a.custodian ?? '', condition: a.condition, warrantyEnd: a.warranty_end ?? '', notes: a.notes ?? '',
    others: Object.fromEntries(a.sources.filter((s) => s.entry_line_id !== a.source_line_id).map((s) => [s.entry_line_id, String(s.amount)])),
    units: [{ tag: a.tag ?? '', serial: a.serial_number ?? '' }],
  }
}

export interface DraftContext {
  categories: Category[]
  /** Reste à inscrire sur l'achat principal. */
  available: number
  /** Autres achats du même compte, et ce qu'il en reste. */
  others: { id: string; reference: string; available: number }[]
  today: string
}

/** Ce que la base refuserait, dit avant l'envoi. Renvoie le premier problème, ou null. */
export function checkDraft(d: AssetDraft, ctx: DraftContext): string | null {
  const count = d.units.length
  if (!d.name.trim()) return 'Donnez un nom à ce bien.'
  const tags = d.units.map((u) => u.tag.trim().toUpperCase()).filter(Boolean)
  const twice = tags.find((t, i) => tags.indexOf(t) !== i)
  if (twice) return `Le code « ${twice} » est donné deux fois : chaque bien a le sien.`
  const category = ctx.categories.find((c) => c.id === d.categoryId)
  if (!category) return 'Choisissez la famille du bien.'
  const cost = parseWhole(d.cost)
  if (!cost) return 'Indiquez la valeur, en FCFA entiers (sans virgule ni point).'
  for (const [id, text] of Object.entries(d.others)) {
    const other = ctx.others.find((o) => o.id === id)
    if (!other) return 'Un des autres achats n’est plus à inscrire : décochez-le.'
    const part = parseWhole(text)
    if (!part) return `Indiquez la part prise sur l’achat ${other.reference}, en FCFA entiers.`
    if (part > other.available) return `Il ne reste que ${formatFcfa(other.available)} à inscrire sur l’achat ${other.reference}.`
    if (part < count) return `La part prise sur l’achat ${other.reference} est trop petite pour ${count} biens.`
  }
  const main = cost - othersTotal(d)
  if (main < count) return 'La valeur comprend tous les achats du bien : elle doit dépasser la somme des autres achats.'
  const costs = share(cost, count)
  const parts = Object.values(d.others).map((text) => share(parseWhole(text) ?? 0, count))
  if (costs.some((c, i) => c <= parts.reduce((sum, p) => sum + p[i], 0))) return 'La part de l’achat principal est trop petite pour être partagée entre ces biens.'
  if (main > ctx.available) {
    return `La valeur dépasse ce qui reste à inscrire sur cet achat (${formatFcfa(ctx.available)}). Si le transport ou la douane sont sur une autre écriture, cochez-la plus bas.`
  }
  if (!d.acquisitionDate) return 'Indiquez la date d’achat.'
  if (d.acquisitionDate > ctx.today || d.acquisitionDate < '1950-01-01') return 'La date d’achat est au plus tard aujourd’hui, et après 1950.'
  if (d.inServiceDate && (d.inServiceDate > ctx.today || d.inServiceDate < d.acquisitionDate)) {
    return 'La mise en service est entre l’achat et aujourd’hui. Laissez-la vide si le bien n’est pas encore en service.'
  }
  if (!d.method) return 'Choisissez le mode d’amortissement.'
  if (d.method === 'NONE') return null
  if (!category.depreciation_account_id) return `La famille « ${category.name} » ne s’amortit pas : choisissez « Ne s’amortit pas ».`
  const months = lifeMonths(d)
  if (!months || months > 1200) return 'Indiquez la durée d’amortissement, de 1 mois à 100 ans.'
  if (d.method === 'DECLINING' && months < 36) return 'Le mode dégressif demande une durée d’au moins 3 ans.'
  const residual = amount(d.residual)
  if (residual == null) return 'La valeur en fin de vie est un nombre entier de FCFA (ou laissez vide).'
  const opening = d.hasOpening ? amount(d.openingAccumulated) : 0
  if (opening == null) return 'L’amortissement déjà passé est un nombre entier de FCFA (ou laissez vide).'
  if (residual + opening > cost) return 'La valeur en fin de vie et l’amortissement déjà passé dépassent la valeur du bien.'
  if (d.hasOpening) {
    if (!d.openingDate || d.openingDate >= ctx.today || !/-01$/.test(addDays(d.openingDate, 1))) return 'L’amortissement déjà passé s’arrête à une fin de mois déjà finie.'
    if (opening > 0 && (!d.inServiceDate || d.inServiceDate > d.openingDate)) return `Un bien déjà amorti a été mis en service au plus tard le ${formatDate(d.openingDate)}.`
  }
  return null
}

/** Description seule : ce qui se corrige encore une fois la fiche validée. */
export function descriptionValues(d: AssetDraft): AssetValues {
  return {
    name: d.name.trim(), brand: d.brand.trim(), model: d.model.trim(), tag: d.units[0].tag.trim(), serial_number: d.units[0].serial.trim(),
    funding: d.funding, warranty_end: d.warrantyEnd, notes: d.notes.trim(),
  }
}

/** Une fiche par bien, les montants partagés entre elles. À appeler une fois la saisie contrôlée. */
export function draftValues(d: AssetDraft): AssetValues[] {
  const count = d.units.length
  const amortised = d.method !== 'NONE'
  const residual = amortised ? amount(d.residual) ?? 0 : 0
  const opening = amortised && d.hasOpening ? amount(d.openingAccumulated) ?? 0 : 0
  // Partagés ensemble : sur aucun bien, l'arrondi ne fait dépasser la valeur.
  const taken = share(residual + opening, count)
  const residuals = share(residual, count)
  const others = Object.entries(d.others).map(([id, text]) => ({ id, parts: share(parseWhole(text) ?? 0, count) }))
  const costs = share(parseWhole(d.cost) ?? 0, count)
  return d.units.map((unit, i) => ({
    ...descriptionValues({ ...d, units: [unit] }),
    category_id: d.categoryId, parent_asset_id: d.parentId || null, supplier_id: d.supplierId || null,
    cost: costs[i], acquisition_date: d.acquisitionDate, in_service_date: d.inServiceDate || null,
    method: d.method, life_months: amortised ? lifeMonths(d) : null, residual_value: residuals[i],
    opening_accumulated: taken[i] - residuals[i], opening_date: amortised && d.hasOpening ? d.openingDate : null,
    service_id: d.serviceId || null, location: d.location.trim(), custodian: d.custodian.trim(), condition: d.condition,
    other_sources: others.map((o) => ({ entry_line_id: o.id, amount: o.parts[i] })),
  }))
}

/** Un matériel de faible valeur passe d'habitude en charge. */
export function isSmallEquipment(accountNumber: string, unitCost: number): boolean {
  return accountNumber.startsWith('24') && unitCost > 0 && unitCost < SMALL_EQUIPMENT_LIMIT
}

/** Peut-on décider sur cette fiche ? Confort d'affichage : la base refait le contrôle. */
export function canDecideAsset(a: Pick<Asset, 'status' | 'editors'>, userId: string | undefined): boolean {
  return a.status === 'TO_VALIDATE' && userId !== undefined && !a.editors.includes(userId)
}
