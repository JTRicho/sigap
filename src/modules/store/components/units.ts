import { formatQty, pluralUnit } from '@/modules/pharmacy/components/pharmacyDisplay'
import { fold, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import type { Counted, ItemUnit, UnitRow } from '../types'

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

export const countedOf = (units: Counted[], unit: string): Counted | null => (unit ? units.find((u) => sameUnit(u.unit, unit)) ?? null : null)

/** Choix de l'unité dans laquelle on compte ; la valeur vide est l'unité de l'article. */
export function countOptions(units: Counted[], stockUnit: string) {
  return [{ value: '', label: pluralUnit(stockUnit, 2) }, ...units.map((u) => ({ value: u.unit, label: `${pluralUnit(u.unit, 2)} (${formatQty(u.units, stockUnit)})` }))]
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
/** Ligne en cours de saisie : `quantity` unités `inside` (vide : l'unité de stock) dans une unité `unit`. */
export interface UnitDraft { key: string; unit: string; quantity: string; inside: string; smaller: boolean }

/** Contenu de la ligne en unités de stock ; null si illisible. */
export function draftUnits(d: UnitDraft, all: UnitDraft[], depth = 0): number | null {
  const n = parseWhole(d.quantity)
  if (!n || depth > all.length) return null
  if (d.smaller || !d.inside) return n
  const inner = all.find((x) => !x.smaller && sameUnit(x.unit, d.inside))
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

/** Équivalences en service changées ou retirées : elles se confirment et se justifient. */
export function changedUnits(before: ItemUnit[], after: ItemUnit[]): { before: ItemUnit; after: ItemUnit | null }[] {
  return before.flatMap((b) => {
    const a = after.find((x) => sameUnit(x.unit, b.unit))
    return a && a.units === b.units && a.smaller === b.smaller ? [] : [{ before: b, after: a ?? null }]
  })
}
