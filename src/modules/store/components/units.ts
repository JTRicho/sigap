import { formatQty, pluralUnit } from '@/modules/pharmacy/components/pharmacyDisplay'
import { fold, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import type { AvailabilityRow, Counted, ItemUnit, UnitRow } from '../types'

/** Les noms d'unités se comparent comme en base : sans accents ni majuscules. */
export const sameUnit = (a: string | null | undefined, b: string | null | undefined) => fold((a ?? '').trim()) === fold((b ?? '').trim())

/** Conditionnements dans lesquels on peut compter l'article. */
export const countable = (units: ItemUnit[] | undefined): Counted[] => (units ?? []).filter((u) => !u.smaller && u.units > 1)

/** « 1 carton = 1 000 gants », ou « 1 flacon = 500 millilitres ». */
export function unitText(u: ItemUnit, stockUnit: string): string {
  return u.smaller ? `1 ${stockUnit} = ${formatQty(u.units, u.unit)}` : `1 ${u.unit} = ${formatQty(u.units, stockUnit)}`
}

/** Équivalence écrite par la base (« 1 carton = 20 boîte »), accordée et avec ses espaces. */
export function equivalenceText(text: string): string {
  const [, left, n, unit] = /^(1 .+ = )(\d+) (.+)$/.exec(text) ?? []
  return unit ? `${left}${formatQty(Number(n), unit)}` : text
}

/** Unité de distribution de l'article, s'il se remet autrement qu'à l'unité. */
export const issueUnits = (i: AvailabilityRow | undefined): Counted[] => (i?.issue_unit && i.units_per_issue_unit > 1 ? [{ unit: i.issue_unit, units: i.units_per_issue_unit }] : [])

export const sameCount = (a: Counted | null, b: Counted | null) => a === b || (!!a && !!b && sameUnit(a.unit, b.unit) && a.units === b.units)

/** L'unité choisie est gardée avec son contenu : retirée ou changée pendant la saisie, « 3 cartons » ne devient jamais 3 pièces. */
export function unitIssue(counted: Counted | null, units: Counted[]): string | null {
  return counted && !units.some((u) => sameCount(u, counted))
    ? `« ${counted.unit} » a changé pour cet article pendant votre saisie. Choisissez à nouveau l’unité, puis vérifiez la quantité.` : null
}

/** Choix de l'unité dans laquelle on compte ; la valeur vide est l'unité de l'article. */
export function countOptions(units: Counted[], stockUnit: string) {
  // Deux contenus sous le même nom (« boîte » de 100, puis de 50) restent deux choix.
  const twice = (u: Counted) => units.filter((x) => sameUnit(x.unit, u.unit)).length > 1
  return [{ counted: null, value: '', label: pluralUnit(stockUnit, 2) }, ...units.map((u) => ({ counted: u, value: twice(u) ? `${u.unit} ${u.units}` : u.unit, label: `${pluralUnit(u.unit, 2)} (${formatQty(u.units, stockUnit)})` }))]
}

/** « 200 pièces (2 boîtes) » : une quantité et l'unité dans laquelle elle avait été comptée. */
export function countedText(quantity: number, stockUnit: string, unit: string | null | undefined, factor: number | null | undefined): string {
  const total = formatQty(quantity, stockUnit)
  return unit && factor && factor > 1 && quantity > 0 && quantity % factor === 0 ? `${total} (${formatQty(quantity / factor, unit)})` : total
}

/** Unités en service, et celle déjà choisie même si elle a été désactivée depuis. */
export function unitOptions(units: UnitRow[], current: string) {
  const active = units.filter((u) => u.is_active)
  return [...(current && !active.some((u) => u.name === current) ? [current] : []), ...active.map((u) => u.name)].map((value) => ({ value, label: value }))
}

// ---------------------------------------------------------------- réglage des unités d'un article
/** Ligne en cours de saisie : `quantity` unités de la ligne `inside` (sa clé ; vide : l'unité de stock) dans une unité `unit`. */
export interface UnitDraft { key: string; unit: string; quantity: string; inside: string; smaller: boolean }

/** Contenu de la ligne en unités de stock ; null si illisible. */
export function draftUnits(d: UnitDraft, all: UnitDraft[], depth = 0): number | null {
  const n = parseWhole(d.quantity)
  if (!n || depth > all.length) return null
  if (d.smaller || !d.inside) return n
  const inner = all.find((x) => !x.smaller && x.key === d.inside)
  const content = inner && inner.key !== d.key ? draftUnits(inner, all, depth + 1) : null
  return content && n * content
}

export function checkUnits(all: UnitDraft[], stockUnit: string): string | null {
  if (!stockUnit) return 'Choisissez l’unité dans laquelle le stock se compte.'
  for (const d of all) {
    if (!d.unit) return 'Choisissez l’unité de chaque ligne, ou retirez la ligne.'
    if (sameUnit(d.unit, stockUnit)) return `« ${d.unit} » est déjà l’unité de stock.`
    if (all.some((x) => x.key !== d.key && sameUnit(x.unit, d.unit))) return `« ${d.unit} » figure deux fois.`
    const units = draftUnits(d, all)
    if (!units) return `Indiquez ce que contient « ${d.unit} » : un nombre entier.`
    if (units > 100_000) return `« ${d.unit} » : 100 000 ${pluralUnit(stockUnit, 2)} au plus.`
  }
  return null
}

/** Retire une ligne ; celles qui se comptaient dedans gardent leur contenu, écrit en unités de stock. */
export function withoutDraft(all: UnitDraft[], key: string): UnitDraft[] {
  return all.filter((d) => d.key !== key).map((d) => (d.inside === key ? { ...d, inside: '', quantity: String(draftUnits(d, all) ?? '') } : d))
}

/** Emballages plus grands qui, au départ, contenaient l'unité changée un nombre rond de fois, et qui restent tels quels. */
export function leftBehind(changes: { before: ItemUnit; after: ItemUnit | null }[], next: ItemUnit[]): ItemUnit[] {
  return next.filter((u) => !u.smaller && !changes.some((c) => sameUnit(c.before.unit, u.unit))
    && changes.some((c) => c.after && !c.after.smaller && !c.before.smaller && c.before.units > 1 && u.units > c.before.units && u.units % c.before.units === 0))
}

/** Équivalences en service changées ou retirées : elles se confirment et se justifient. */
export function changedUnits(before: ItemUnit[], after: ItemUnit[]): { before: ItemUnit; after: ItemUnit | null }[] {
  return before.flatMap((b) => {
    const a = after.find((x) => sameUnit(x.unit, b.unit))
    return a && a.units === b.units && a.smaller === b.smaller ? [] : [{ before: b, after: a ?? null }]
  })
}
