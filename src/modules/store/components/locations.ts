import { fold } from '@/modules/purchasing/components/purchasingChecks'
import type { LocationRow, PlaceRow, StockRow } from '../types'

/** Niveaux d'un emplacement, du plus grand au plus petit. */
export const LEVELS: Record<number, string> = { 1: 'Magasin', 2: 'Zone', 3: 'Rayonnage', 4: 'Étagère', 5: 'Casier ou bac', 6: 'Emplacement' }

/** Niveaux possibles dans un emplacement : toujours plus petits que lui, l'un peut être sauté. */
export function levelsInside(parent: LocationRow | null): number[] {
  return Object.keys(LEVELS).map(Number).filter((n) => (parent ? n > parent.level : n === 1))
}

const byCode = (a: LocationRow, b: LocationRow) => a.full_code.localeCompare(b.full_code, 'fr', { numeric: true })

export interface TreeNode {
  location: LocationRow
  depth: number
  hasChildren: boolean
}

/** L'arbre à plat, chaque emplacement suivi de ce qu'il contient ; ce qui est dans un emplacement replié est absent. */
export function flattenTree(locations: LocationRow[], folded: Set<string>): TreeNode[] {
  const children = new Map<string | null, LocationRow[]>()
  for (const l of [...locations].sort(byCode)) children.set(l.parent_id, [...(children.get(l.parent_id) ?? []), l])
  const nodes: TreeNode[] = []
  const visit = (parent: string | null, depth: number) => {
    for (const location of children.get(parent) ?? []) {
      const hasChildren = children.has(location.id)
      nodes.push({ location, depth, hasChildren })
      if (hasChildren && !folded.has(location.id)) visit(location.id, depth + 1)
    }
  }
  visit(null, 0)
  return nodes
}

/** Emplacements trouvés, avec ceux qui les contiennent pour garder l'arbre. */
export function searchLocations(locations: LocationRow[], search: string, withInactive: boolean): LocationRow[] {
  const q = fold(search.trim())
  const byId = new Map(locations.map((l) => [l.id, l]))
  const kept = new Set<string>()
  for (const l of locations) {
    if ((!withInactive && !l.is_active) || (q && !fold(`${l.full_code} ${l.name} ${l.description ?? ''}`).includes(q))) continue
    for (let x: LocationRow | undefined = l; x && !kept.has(x.id); x = x.parent_id ? byId.get(x.parent_id) : undefined) kept.add(x.id)
  }
  return locations.filter((l) => kept.has(l.id))
}

/** Cet emplacement et tout ce qu'il contient. */
export function branch(locations: LocationRow[], id: string): LocationRow[] {
  const kept = new Set([id])
  // Un parent est toujours d'un niveau plus grand que son contenu.
  for (const l of [...locations].sort((a, b) => a.level - b.level)) if (l.parent_id && kept.has(l.parent_id)) kept.add(l.id)
  return locations.filter((l) => kept.has(l.id))
}

export const locationLabel = (l: Pick<LocationRow, 'full_code' | 'name'>) => `${l.full_code} · ${l.name}`

/** Où ranger un article : son emplacement principal, sinon celui de sa catégorie, s'il est encore en service. */
export function homePlace(itemId: string | null, stock: Pick<StockRow, 'item_id' | 'home_location_id'>[] | undefined, locations: LocationRow[] | undefined): string {
  const id = stock?.find((s) => s.item_id === itemId)?.home_location_id
  return (id && locations?.find((l) => l.id === id && l.is_active)?.id) || ''
}

/** Où prendre une quantité, dans l'ordre où la base fera sortir les lots. */
export function pickPlan(places: PlaceRow[], itemId: string | null, quantity: number): { key: string; code: string | null; batch: string | null; quantity: number }[] {
  const plan: ReturnType<typeof pickPlan> = []
  let left = quantity
  for (const p of places) {
    if (left <= 0) break
    if (p.item_id !== itemId || !p.usable) continue
    const taken = Math.min(left, p.quantity)
    const same = plan.find((x) => x.code === p.location_code && x.batch === p.batch_number)
    if (same) same.quantity += taken
    else plan.push({ key: `${p.lot_id}:${p.location_id}`, code: p.location_code, batch: p.batch_number, quantity: taken })
    left -= taken
  }
  return plan
}

/** Clé d'un endroit dans une liste de choix ; « none » : pas encore rangé. */
export const placeKey = (p: PlaceRow) => p.location_id ?? 'none'
/** L'endroit choisi ; absent s'il a été vidé depuis : on ne prend jamais ailleurs sans le dire. */
export const placeOf = (places: PlaceRow[], key: string) => places.find((p) => placeKey(p) === key)
export const PLACE_GONE = 'Il n’y a plus rien à l’endroit choisi. Vérifiez les derniers mouvements avant de recommencer.'

/** Magasin (premier niveau) où se trouve un emplacement. */
export function rootOf(locations: LocationRow[], id: string): string {
  const l = locations.find((x) => x.id === id)
  return l?.parent_id ? rootOf(locations, l.parent_id) : id
}
