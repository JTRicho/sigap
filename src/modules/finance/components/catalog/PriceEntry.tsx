import { useEffect, useState, type FormEvent } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import type { CatalogItem } from '@/modules/cash/types'
import { useSaveServicePrices } from '../../hooks/useFinance'
import type { ServicePriceInput } from '../../services/financeService'

interface Draft { unit: string; insured: string }

const draftOf = (item: CatalogItem): Draft =>
  item.price_to_set ? { unit: '', insured: '' } : { unit: String(item.unit_price), insured: String(item.insured_price) }

const inputClass = 'w-28 rounded-sm border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-slate-900 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]'

/** Saisie des prix de toute une famille, enregistrée en une fois. Une ligne laissée vide reste « à fixer ». */
export function PriceEntry({ title, items, onDone, onCancel, onDirty }: {
  title: string
  items: CatalogItem[]
  onDone: (text: string) => void
  onCancel: () => void
  /** Vrai dès qu'il y a une saisie à ne pas perdre. */
  onDirty: (dirty: boolean) => void
}) {
  const save = useSaveServicePrices()
  // Seuls les champs que la personne a touchés ; les autres suivent la version de départ.
  const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({})
  // Version de départ : une relecture en arrière-plan ne la change pas, la base signale alors le changement (40001).
  const [base, setBase] = useState(() => new Map(items.map((i) => [i.id, i])))
  const [conflict, setConflict] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // Refus 40001 : on repart de la version relue. Les champs non touchés prennent la valeur de l'autre personne.
  const moved = items.filter((i) => base.has(i.id) && base.get(i.id)?.updated_at !== i.updated_at)
  const [movedIds, setMovedIds] = useState<ReadonlySet<string>>(new Set())
  if (conflict && moved.length > 0) {
    setBase(new Map(items.map((i) => [i.id, i])))
    setMovedIds(new Set([...movedIds, ...moved.map((i) => i.id)]))
  }
  const baseOf = (item: CatalogItem) => base.get(item.id) ?? item
  const valueOf = (item: CatalogItem): Draft => ({ ...draftOf(baseOf(item)), ...drafts[item.id] })
  const change = (item: CatalogItem, part: Partial<Draft>) => setDrafts((d) => ({ ...d, [item.id]: { ...d[item.id], ...part } }))
  const dirty = Object.keys(drafts).length > 0
  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])

  function submit(e: FormEvent) {
    e.preventDefault()
    const prices: ServicePriceInput[] = []
    for (const item of items) {
      const value = valueOf(item)
      const before = draftOf(baseOf(item))
      if (value.unit === before.unit && value.insured === before.insured) continue
      if (baseOf(item).price_to_set && !value.unit.trim() && !value.insured.trim()) continue
      const unitPrice = parseAmount(value.unit)
      // Prix assuré vide : le même que le prix non assuré.
      const insuredPrice = value.insured.trim() === '' ? unitPrice : parseAmount(value.insured)
      if (unitPrice === null || insuredPrice === null) return setProblem(`Prix de « ${item.name} » : écrivez des chiffres seulement, le prix non assuré est obligatoire.`)
      prices.push({ id: item.id, unitPrice, insuredPrice, expectedUpdatedAt: baseOf(item).updated_at })
    }
    if (prices.length === 0) return setProblem('Aucun prix n’a changé.')
    setProblem(null)
    setConflict(false)
    const free = prices.filter((p) => p.unitPrice === 0).length
    save
      .mutateAsync(prices)
      .then((n) => onDone(`${n === 1 ? '1 prix enregistré' : `${n} prix enregistrés`} dans « ${title} ».${free > 0 ? ` Attention : ${free === 1 ? '1 acte est gratuit' : `${free} actes sont gratuits`} (0 FCFA).` : ''}`))
      .catch((e: unknown) => setConflict(e instanceof ServiceError && e.code === '40001')) // le refus s'affiche sous la liste
  }

  return (
    <form onSubmit={submit} noValidate aria-label={`Prix de la famille ${title}`} className="space-y-3 rounded-sm bg-[color-mix(in_oklab,var(--mod)_6%,white)] p-3">
      <table className="w-full text-left text-sm">
        <thead className="text-slate-600">
          <tr>
            <th className="py-1 pr-3 font-medium">Prestation</th>
            <th className="py-1 pr-3 text-right font-medium">Non assuré (FCFA)</th>
            <th className="py-1 text-right font-medium">Assuré (FCFA)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const value = valueOf(item)
            return (
              <tr key={item.id}>
                <td className="py-1 pr-3">
                  {item.name} <span className="font-mono text-xs text-slate-600">{item.code}</span>
                  {!item.is_active && <span className="text-xs text-slate-600"> (désactivée)</span>}
                  {movedIds.has(item.id) && (
                    <span className="block text-xs font-semibold text-amber-900">
                      Modifiée entre-temps : {item.price_to_set ? 'prix à fixer' : `${formatFcfa(item.unit_price)}, assuré ${formatFcfa(item.insured_price)}`}
                    </span>
                  )}
                </td>
                <td className="py-1 pr-3 text-right">
                  <input aria-label={`Prix non assuré de ${item.name}`} autoFocus={i === 0} inputMode="numeric" autoComplete="off" placeholder="à fixer"
                    className={inputClass} value={value.unit} onChange={(e) => change(item, { unit: e.target.value })} />
                </td>
                <td className="py-1 text-right">
                  <input aria-label={`Prix assuré de ${item.name}`} inputMode="numeric" autoComplete="off" placeholder="idem"
                    className={inputClass} value={value.insured} onChange={(e) => change(item, { insured: e.target.value })} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-xs text-slate-600">Prix assuré vide : le même que le prix non assuré. Une ligne laissée vide reste « prix à fixer ». 0 rend l’acte gratuit.</p>
      {(problem ?? save.error) && (
        <p role="alert" className="text-sm text-red-800">
          {problem ?? (conflict ? `${save.error?.message} Rien n’a été enregistré, votre saisie est gardée : vérifiez, puis enregistrez de nouveau.` : save.error?.message)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer les prix</Button>
        <Button variant="outline" onClick={onCancel}>Fermer sans enregistrer</Button>
      </div>
    </form>
  )
}
