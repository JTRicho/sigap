import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import type { CatalogItem } from '@/modules/cash/types'
import { useSaveCatalogItem } from '../../hooks/useFinance'
import { CATALOG_CATEGORIES, type ServiceFamily } from '../../types'

/** Taux de taxe saisi : « 0 », « 18 » ou « 18,5 ». */
function parseRate(text: string): number | null {
  const cleaned = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return value <= 100 ? value : null
}

/** Valeurs affichées dans le formulaire. */
function textsOf(item: CatalogItem | null) {
  const priced = item !== null && !item.price_to_set
  return {
    code: item?.code ?? '',
    name: item?.name ?? '',
    category: item?.category ?? 'CONSULTATION',
    familyCode: item?.family_code ?? '',
    price: priced ? String(item.unit_price) : '',
    insured: priced ? String(item.insured_price) : '',
    rate: item ? String(item.tax_rate).replace('.', ',') : '0',
  }
}
type Texts = ReturnType<typeof textsOf>

const LABELS: Partial<Record<keyof Texts, string>> = { code: 'code', name: 'libellé', category: 'type d’acte', familyCode: 'famille', rate: 'taxe' }

/** Ajout ou modification d'une prestation. L'activer ou la désactiver se fait depuis la liste. */
export function CatalogForm({ item, families, onDone, onCancel, onDirty }: {
  item: CatalogItem | null
  families: ServiceFamily[]
  onDone: (text: string) => void
  onCancel: () => void
  /** Vrai dès qu'il y a une saisie à ne pas perdre. */
  onDirty: (dirty: boolean) => void
}) {
  const save = useSaveCatalogItem()
  // Version de départ : une relecture en arrière-plan ne la change pas, la base signale alors le changement (40001).
  const [base, setBase] = useState(item)
  // Seuls les champs touchés ; les autres suivent la version de départ.
  const [touched, setTouched] = useState<Partial<Texts>>({})
  const [conflict, setConflict] = useState(false)
  // Refus 40001 : on repart de la version relue, sans écraser les champs que la personne n'a pas touchés.
  if (conflict && item && item.updated_at !== base?.updated_at) setBase(item)
  const original = textsOf(base)
  const texts: Texts = { ...original, ...touched }
  const { code, name, category, familyCode, price: priceText, insured: insuredText, rate: rateText } = texts
  const set = (part: Partial<Texts>) => setTouched((t) => ({ ...t, ...part }))
  const dirty = Object.keys(touched).length > 0
  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])
  const [localError, setLocalError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Le formulaire s'ouvre en haut de la liste : on l'amène à l'écran.
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  function submit(e: FormEvent) {
    e.preventDefault()
    const stillToPrice = base !== null && base.price_to_set && priceText.trim() === '' && insuredText.trim() === ''
    const unitPrice = stillToPrice ? null : parseAmount(priceText)
    const taxRate = parseRate(rateText)
    if (!code.trim()) return setLocalError('Indiquez le code de l’acte (ex. CO-GEN).')
    if (!name.trim()) return setLocalError('Indiquez le libellé de l’acte.')
    if (families.length > 0 && !familyCode) return setLocalError('Choisissez la famille.')
    if (!category) return setLocalError('Choisissez le type d’acte.')
    if (unitPrice === null && !stillToPrice) return setLocalError('Indiquez le prix non assuré en FCFA (chiffres seulement).')
    // Tarif assuré vide : le même que le tarif non assuré.
    const insuredPrice = insuredText.trim() === '' ? unitPrice : parseAmount(insuredText)
    if (insuredPrice === null && !stillToPrice) return setLocalError('Indiquez le prix assuré en FCFA (chiffres seulement), ou laissez-le vide.')
    if (taxRate === null) return setLocalError('Indiquez le taux de taxe en % (0 s’il n’y en a pas).')
    setLocalError(null)
    setConflict(false)
    save
      .mutateAsync({
        id: item?.id,
        code,
        name,
        category,
        familyCode: familyCode || undefined,
        unitPrice,
        insuredPrice,
        taxRate,
        isActive: base?.is_active ?? true,
        expectedUpdatedAt: base?.updated_at,
      })
      .then((saved) =>
        onDone(
          `${item ? `« ${saved.name} » enregistré.` : `« ${saved.name} » ajouté au catalogue.`}` +
            (saved.price_to_set ? ' Son prix reste à fixer.' : saved.unit_price === 0 ? ' Attention : son prix est 0 FCFA (acte gratuit).' : ''),
        ),
      )
      .catch((e: unknown) => setConflict(e instanceof ServiceError && e.code === '40001')) // le refus s'affiche sous le formulaire
  }

  // Modifié par quelqu'un d'autre : sa version est relue, la saisie est gardée et ce qu'elle remplacerait est dit.
  const replaced = (Object.keys(LABELS) as (keyof Texts)[]).filter((k) => touched[k] !== undefined && touched[k] !== original[k]).map((k) => LABELS[k])
  const serverError = conflict && item
    ? `Cet acte vient d’être modifié par quelqu’un d’autre (${item.price_to_set ? 'prix à fixer' : `prix actuels : non assuré ${formatFcfa(item.unit_price)}, assuré ${formatFcfa(item.insured_price)}`}, ${item.is_active ? 'actif' : 'désactivé'}). Les champs que vous n’avez pas touchés ont été mis à jour.${replaced.length > 0 ? ` Votre saisie remplacera aussi : ${replaced.join(', ')}.` : ''} Vérifiez, puis cliquez à nouveau sur « Enregistrer ».`
    : save.error?.message

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-3 rounded-sm border border-slate-200 p-4" noValidate>
      <h2 className="font-semibold text-(--mod)">{item ? `Modifier « ${item.name} »` : 'Nouvel acte'}</h2>
      <div className="grid gap-3 md:grid-cols-[10rem_1fr]">
        <TextField label="Code" autoFocus value={code} maxLength={30} autoComplete="off" onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
        <TextField label="Libellé" value={name} maxLength={150} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_16rem]">
        <SelectField label="Famille" value={familyCode} onChange={(e) => set({ familyCode: e.target.value })} placeholder="— choisir —"
          options={families.map((f) => ({ value: f.code, label: `${f.group_name} : ${f.name}` }))} />
        <SelectField label="Type d’acte (assurances)" value={category} onChange={(e) => set({ category: e.target.value })} options={CATALOG_CATEGORIES} placeholder="— choisir —" />
      </div>
      <div className="grid gap-3 md:grid-cols-[12rem_12rem_8rem] md:items-end">
        <TextField label="Prix non assuré (FCFA)" inputMode="numeric" autoComplete="off" placeholder={base?.price_to_set ? 'à fixer' : undefined} value={priceText} onChange={(e) => set({ price: e.target.value })} />
        <TextField label="Prix assuré (FCFA)" inputMode="numeric" autoComplete="off" placeholder="= non assuré" value={insuredText} onChange={(e) => set({ insured: e.target.value })} />
        <TextField label="Taxe (%)" inputMode="decimal" autoComplete="off" value={rateText} onChange={(e) => set({ rate: e.target.value })} />
      </div>
      <p className="text-xs text-slate-600">
        Le prix assuré s’applique aux patients dont la carte est valide le jour de la facture. Le type d’acte sert au taux de prise en charge des assureurs.{' '}
        {item ? 'Le nouveau prix s’applique aux prochaines factures. Les factures déjà émises gardent leur prix. ' : ''}
        Chaque modification est enregistrée (date, heure, auteur) : bouton « Historique ».
        Un prix de 0 FCFA rend l’acte gratuit.
      </p>
      {(localError ?? serverError) && (
        <p role="alert" className="text-sm text-red-800">{localError ?? serverError}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
        <Button variant="outline" onClick={onCancel}>Fermer sans enregistrer</Button>
      </div>
    </form>
  )
}
