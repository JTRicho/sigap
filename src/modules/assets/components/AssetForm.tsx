import { useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CellInput } from '@/modules/accounting/components/Fields'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { Category, Method, RegisterRow } from '../types'
import {
  categoryFields, checkDraft, EMPTY_UNIT, isSmallEquipment, lifeMonths, MAX_COPIES, previousMonthEnd, suggestedOpening, type AssetDraft,
} from './assetChecks'
import { CONDITION_LABELS, decliningFactor, FUNDING_LABELS, lifeText, METHOD_LABELS, options, rateText, SMALL_EQUIPMENT_NOTE } from './assetDisplay'

export interface OtherPurchase { id: string; reference: string; description: string; date: string; available: number }

export interface FormContext {
  categories: Category[]
  services: { id: string; name: string }[]
  suppliers: { id: string; name: string }[]
  /** Biens dont celui-ci peut être une partie. */
  parents: Pick<RegisterRow, 'asset_id' | 'asset_number' | 'name'>[]
  accountId: string
  accountNumber: string
  accountName: string
  isOpening: boolean
  available: number
  others: OtherPurchase[]
}

function Group({ title, children, hint }: { title: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <fieldset className="max-w-4xl space-y-3 rounded-sm border border-slate-200 px-4 pt-2 pb-4">
      <legend className="px-1 font-semibold text-(--mod)">{title}</legend>
      {hint && <p className="text-sm text-slate-700">{hint}</p>}
      {children}
    </fieldset>
  )
}

const GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4'

/** Combien de biens identiques, avec le code et le numéro de série de chacun. */
function Units({ draft: d, set }: { draft: AssetDraft; set: (over: Partial<AssetDraft>) => void }) {
  const count = d.units.length
  const [text, setText] = useState(String(count))
  // En passant de 3 à 12, on lit « 1 » un instant : les codes déjà saisis ne se perdent pas.
  const kept = useRef(d.units)
  const wrong = !(Number(text) >= 1 && Number(text) <= MAX_COPIES)
  return (
    <div className="space-y-2">
      <TextField label="Combien de biens identiques ?" className="w-64" inputMode="numeric" value={text} aria-invalid={wrong} onChange={(e) => {
        const t = e.target.value.replace(/\D/g, '')
        setText(t)
        const n = Number(t)
        if (!(n >= 1 && n <= MAX_COPIES)) return
        kept.current = [...d.units, ...kept.current.slice(count)]
        set({ units: Array.from({ length: n }, (_, i) => kept.current[i] ?? EMPTY_UNIT) })
      }}
        // Un nombre refusé ne reste pas affiché : on ne crée jamais un autre nombre de fiches que celui qu'on lit.
        onBlur={() => setText(String(count))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
      {wrong && <p className="text-sm text-red-800">De 1 à {MAX_COPIES} biens à la fois.</p>}
      {count > 1 && <p className="text-sm">SIGAP crée {count} fiches. Les montants plus bas sont ceux des {count} biens réunis : ils sont partagés à parts égales. Pas encore en service ? Chaque bien aura ensuite sa propre demande de mise en service.</p>}
      <div className="max-h-72 overflow-auto">
        <table aria-label="Codes et numéros de série" className="w-full max-w-2xl text-left text-sm">
          <thead><tr className="text-slate-600">{count > 1 && <th className="w-16 py-1 pr-3 font-medium">Bien</th>}<th className="py-1 pr-3 font-medium">Code collé sur le bien</th><th className="py-1 font-medium">Numéro de série</th></tr></thead>
          <tbody>
            {d.units.map((u, i) => {
              const of = count > 1 ? ` du bien ${i + 1}` : ''
              const change = (over: Partial<typeof u>) => set({ units: d.units.map((x, j) => (j === i ? { ...x, ...over } : x)) })
              return (
                <tr key={i}>
                  {count > 1 && <td className="py-1 pr-3">{i + 1}</td>}
                  <td className="py-1 pr-3"><CellInput label={`Code${of}`} value={u.tag} maxLength={40} placeholder="facultatif" onChange={(tag) => change({ tag })} /></td>
                  <td className="py-1"><CellInput label={`Numéro de série${of}`} value={u.serial} maxLength={100} placeholder="facultatif" onChange={(serial) => change({ serial })} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Transport, douane, installation, acompte : d'autres achats du même compte qui font partie du prix du bien. */
function Others({ draft: d, set, others }: { draft: AssetDraft; set: (over: Partial<AssetDraft>) => void; others: OtherPurchase[] }) {
  const change = (id: string, text: string | null) => {
    const next = { ...d.others }
    if (text === null) delete next[id]
    else next[id] = text
    // La valeur du bien suit les achats cochés.
    const before = parseWhole(d.others[id] ?? '') ?? 0
    const cost = parseWhole(d.cost)
    set({ others: next, ...(cost == null ? {} : { cost: String(Math.max(cost - before + (parseWhole(text ?? '') ?? 0), 0)) }) })
  }
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-(--mod)">D’autres achats font partie de ce bien ?</p>
      <p className="text-xs text-slate-600">Transport, douane ou installation passés sur le même compte. Cochez-les : leur montant s’ajoute à la valeur. Un acompte (compte 25) apparaît ici une fois reclassé sur le compte du bien.</p>
      <ul aria-label="Autres achats du même compte" className="max-h-56 overflow-auto text-sm">
        {others.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-3 py-1">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={o.id in d.others} onChange={(e) => change(o.id, e.target.checked ? String(o.available) : null)} />
              {o.reference}, {formatDate(o.date)}, {o.description} : {formatFcfa(o.available)}
            </label>
            {o.id in d.others && <div className="w-40"><CellInput label={`Part prise sur ${o.reference}`} numeric value={d.others[o.id]} onChange={(t) => change(o.id, numberInput(t))} /></div>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Fiche d'un bien. `descriptionOnly` : la fiche est validée, seule sa description change encore.
 * `single` : on corrige une fiche, on n'en crée pas plusieurs.
 */
export function AssetForm({ initial, context: ctx, descriptionOnly = false, single = false, submitLabel, action, onSubmit, backTo }: {
  initial: AssetDraft
  context: FormContext
  descriptionOnly?: boolean
  single?: boolean
  submitLabel: string
  action: { isPending: boolean; error: Error | null }
  onSubmit: (draft: AssetDraft) => Promise<unknown>
  backTo: string
}) {
  const [d, setDraft] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const openingId = useId()
  const canManage = useCan('asset.record')
  const today = todayIso()
  const set = (over: Partial<AssetDraft>) => { setDraft((x) => ({ ...x, ...over })); setError(null) }
  const field = (key: keyof AssetDraft) => ({ value: d[key] as string, onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }) })
  const money = (key: keyof AssetDraft) => ({ value: d[key] as string, inputMode: 'numeric' as const, onChange: (e: { target: { value: string } }) => set({ [key]: numberInput(e.target.value) }) })
  const categories = ctx.categories.filter((c) => c.asset_account_id === ctx.accountId && (c.is_active || c.id === initial.categoryId))
  const category = categories.find((c) => c.id === d.categoryId)
  const count = d.units.length
  const months = lifeMonths(d)
  const cost = parseWhole(d.cost)
  const suggested = suggestedOpening(d)
  const amortised = d.method !== 'NONE' && d.method !== ''
  const message = error ?? action.error?.message

  function submit() {
    if (inFlight.current) return
    const problem = descriptionOnly ? (d.name.trim() ? null : 'Donnez un nom à ce bien.') : checkDraft(d, { ...ctx, today })
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    onSubmit(d).catch(() => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label="Fiche du bien" className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <Group title="Le bien">
        <div className={GRID}>
          <TextField label="Nom du bien" className="sm:col-span-2" maxLength={150} placeholder="ex. Autoclave 23 litres" {...field('name')} />
          <TextField label="Marque" maxLength={100} {...field('brand')} />
          <TextField label="Modèle" maxLength={100} {...field('model')} />
        </div>
        {single || descriptionOnly ? (
          <div className={GRID}>
            <TextField label="Code collé sur le bien" maxLength={40} value={d.units[0].tag} onChange={(e) => set({ units: [{ ...d.units[0], tag: e.target.value }] })} />
            <TextField label="Numéro de série" maxLength={100} value={d.units[0].serial} onChange={(e) => set({ units: [{ ...d.units[0], serial: e.target.value }] })} />
          </div>
        ) : <Units draft={d} set={set} />}
        <div className={GRID}>
          <SelectField label="Financement" options={options(FUNDING_LABELS)} {...field('funding')} />
          <TextField label="Fin de garantie" type="date" {...field('warrantyEnd')} />
          <TextField label="Remarques" className="sm:col-span-2" maxLength={500} {...field('notes')} />
        </div>
        {(d.funding === 'GRANT' || d.funding === 'DONATION') && <p className="text-sm text-slate-700">SIGAP note ce financement, mais ne passe pas l’écriture qui reprend la subvention ou le don au fil des ans : voyez-la avec votre expert-comptable.</p>}
      </Group>

      {!descriptionOnly && (
        <>
          <Group title="Achat et valeur" hint={<>Compte {ctx.accountNumber} {ctx.accountName}. Reste à inscrire sur cet achat : <strong>{formatFcfa(ctx.available)}</strong>.</>}>
            {categories.length === 0 && (
              <p className="text-sm text-amber-900">Aucune famille n’est liée au compte {ctx.accountNumber}. {canManage && <Link to="/immobilisations/familles" className="underline">Ajoutez-en une dans « Familles et durées »</Link>}, ou reclassez l’achat sur un autre compte.</p>
            )}
            <div className={GRID}>
              <SelectField label="Famille" className="sm:col-span-2" placeholder="Choisir" value={d.categoryId} options={categories.map((c) => ({ value: c.id, label: c.name }))} onChange={(e) => {
                const c = categories.find((x) => x.id === e.target.value)
                set(c ? categoryFields(c) : { categoryId: '' })
              }} />
              <TextField label={count > 1 ? `Valeur des ${count} biens (FCFA)` : 'Valeur du bien (FCFA)'} {...money('cost')} />
              <TextField label="Date d’achat" type="date" max={today} {...field('acquisitionDate')} />
              <SelectField label="Fournisseur" className="sm:col-span-2" placeholder="Non précisé" options={ctx.suppliers.map((s) => ({ value: s.id, label: s.name }))} {...field('supplierId')} />
              <SelectField label="Partie d’un autre bien ?" className="sm:col-span-2" placeholder="Non" options={ctx.parents.map((p) => ({ value: p.asset_id, label: `${p.asset_number} ${p.name}` }))} {...field('parentId')} />
            </div>
            {ctx.isOpening && !single && <p className="text-sm">Ce solde réunit peut-être plusieurs biens. Faites une fiche par bien, d’après votre ancien tableau d’amortissement : ce qui reste demeure dans la liste.</p>}
            {count === 1 && !!cost && <p className="text-sm">Valeur : {formatFcfa(cost)}.</p>}
            {count > 1 && cost != null && <p className="text-sm">Soit environ {formatFcfa(Math.floor(cost / count))} par bien.</p>}
            {cost != null && isSmallEquipment(ctx.accountNumber, cost / count) && (
              <p className="text-sm text-amber-900">{SMALL_EQUIPMENT_NOTE} Vous pouvez quand même l’inscrire.</p>
            )}
            {ctx.others.length > 0 && <Others draft={d} set={set} others={ctx.others} />}
          </Group>

          <Group title="Amortissement" hint="L’amortissement répartit la valeur du bien sur sa durée d’usage. SIGAP le calcule et le comptabilise chaque mois, à partir de la mise en service.">
            <div className={GRID}>
              <TextField label="Mise en service" type="date" min={d.acquisitionDate || undefined} max={today} {...field('inServiceDate')} />
              <SelectField label="Mode" placeholder="Choisir" value={d.method} options={options(METHOD_LABELS)} onChange={(e) => set({ method: e.target.value as Method | '' })} />
              {d.method !== 'NONE' && (
                <>
                  <div className="flex gap-2">
                    <TextField label="Durée (ans)" {...money('years')} />
                    <TextField label="et mois" {...money('months')} />
                  </div>
                  <TextField label="Valeur en fin de vie (FCFA)" placeholder="0" {...money('residual')} />
                </>
              )}
            </div>
            {!d.inServiceDate && <p className="text-sm text-slate-700">Pas encore en service ? Laissez la date vide : le bien ne s’amortit pas. Vous demanderez sa mise en service depuis sa fiche.</p>}
            {amortised && months && (
              <p className="text-sm">
                Durée {lifeText(months)}, soit un taux de <strong>{rateText(d.method as Method, months)} par an</strong>
                {d.method === 'DECLINING' && ` (taux linéaire multiplié par ${String(decliningFactor(months)).replace('.', ',')}, sur ce qui reste)`}.
              </p>
            )}
            {d.method === 'DECLINING' && <p className="text-sm text-slate-700">En dégressif, l’amortissement commence le premier jour du mois de mise en service. Ce mode est réservé à certains biens : vérifiez avec votre expert-comptable.</p>}
            {category && amortised && category.default_life_months !== null && months !== null && months !== category.default_life_months && (
              <p className="text-sm text-slate-700">La durée habituelle de cette famille est de {lifeText(category.default_life_months)}.</p>
            )}
            {amortised && (
              <div className="space-y-2">
                {ctx.isOpening
                  ? <p className="text-sm">Ce bien vient des soldes de départ : indiquez l’amortissement déjà passé avant SIGAP, tel qu’il figure dans vos anciens comptes (compte 28).</p>
                  : (
                    <label htmlFor={openingId} className="flex items-center gap-2 text-sm">
                      <input id={openingId} type="checkbox" checked={d.hasOpening} onChange={(e) => set({ hasOpening: e.target.checked, openingDate: d.openingDate || previousMonthEnd(today) })} />
                      Des amortissements de ce bien ont déjà été passés à la main
                    </label>
                  )}
                {d.hasOpening && (
                  <div className={GRID}>
                    <TextField label="Amortissement déjà passé (FCFA)" placeholder="0" className="sm:col-span-2" {...money('openingAccumulated')} />
                    <TextField label="Passé jusqu’au (fin de mois)" type="date" className="sm:col-span-2" max={today} {...field('openingDate')} />
                  </div>
                )}
                {suggested !== null && suggested > 0 && (
                  <p className="text-sm">
                    D’après sa mise en service et sa durée, ce bien aurait déjà {formatFcfa(suggested)} d’amortissement au {formatDate(d.openingDate)}.{' '}
                    {(parseWhole(d.openingAccumulated) ?? 0) === 0 && <strong className="font-medium text-amber-900">Laissé à zéro, toute sa valeur s’amortira sur le temps qui lui reste. </strong>}
                    {parseWhole(d.openingAccumulated) !== suggested && <button type="button" className="text-(--mod) underline" onClick={() => set({ openingAccumulated: String(suggested) })}>Reprendre ce montant</button>}
                  </p>
                )}
              </div>
            )}
          </Group>

          <Group title="Où est-il ?">
            <div className={GRID}>
              <SelectField label="Service" placeholder="Non précisé" options={ctx.services.map((s) => ({ value: s.id, label: s.name }))} {...field('serviceId')} />
              <TextField label="Emplacement" maxLength={150} placeholder="ex. salle 2" {...field('location')} />
              <TextField label="Responsable" maxLength={150} {...field('custodian')} />
              <SelectField label="État" options={options(CONDITION_LABELS)} {...field('condition')} />
            </div>
          </Group>
        </>
      )}

      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="module" disabled={action.isPending}>{action.isPending ? 'Envoi…' : submitLabel}</Button>
        <Link to={backTo} className="text-sm text-(--mod) underline">Revenir sans enregistrer</Link>
      </div>
    </form>
  )
}
