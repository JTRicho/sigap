import type { CatalogItem } from '@/modules/cash/types'
import type { ServiceFamily } from '../../types'

/** Quelles prestations montrer : toutes, ou un seul état. */
export type CatalogFilter = 'all' | 'offered' | 'to_price' | 'off'

export interface FamilyNode {
  /** « 01-03 », ou vide pour les prestations sans famille. */
  code: string
  name: string
  items: CatalogItem[]
}

export interface GroupNode {
  /** « 01 », ou vide pour les prestations à ranger. */
  code: string
  name: string
  families: FamilyNode[]
}

export interface CatalogCounts {
  all: number
  offered: number
  to_price: number
  off: number
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, ' ').toLowerCase()

export function matchesFilter(item: CatalogItem, filter: CatalogFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'off') return !item.is_active
  if (filter === 'to_price') return item.is_active && item.price_to_set
  return item.is_active && !item.price_to_set
}

export function countStates(items: CatalogItem[]): CatalogCounts {
  const count = (f: CatalogFilter) => items.filter((i) => matchesFilter(i, f)).length
  return { all: items.length, offered: count('offered'), to_price: count('to_price'), off: count('off') }
}

/** Range les prestations par catégorie puis par famille ; celles sans famille viennent en premier, à ranger. */
export function buildTree(items: CatalogItem[], families: ServiceFamily[]): GroupNode[] {
  const byFamily = new Map<string, CatalogItem[]>()
  const known = new Set(families.map((f) => f.code))
  for (const item of items) {
    const code = item.family_code && known.has(item.family_code) ? item.family_code : ''
    byFamily.set(code, [...(byFamily.get(code) ?? []), item])
  }
  const groups = new Map<string, GroupNode>()
  const loose = byFamily.get('')
  if (loose) groups.set('', { code: '', name: 'À ranger dans une famille', families: [{ code: '', name: 'Sans famille', items: loose }] })
  for (const family of families) {
    const found = byFamily.get(family.code)
    if (!found) continue
    const group = groups.get(family.group_code) ?? { code: family.group_code, name: family.group_name, families: [] }
    group.families.push({ code: family.code, name: family.name, items: found })
    groups.set(family.group_code, group)
  }
  return [...groups.values()]
}

/** Recherche sans accents, tous les mots, dans le code, le libellé et la famille. */
export function searchItems(items: CatalogItem[], families: ServiceFamily[], query: string, filter: CatalogFilter): CatalogItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const familyText = new Map(families.map((f) => [f.code, `${f.name} ${f.group_name}`]))
  return items.filter((item) => {
    if (!matchesFilter(item, filter)) return false
    if (words.length === 0) return true
    const text = fold(`${item.code} ${item.name} ${familyText.get(item.family_code ?? '') ?? ''}`)
    return words.every((w) => text.includes(w))
  })
}
