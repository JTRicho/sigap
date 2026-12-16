import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CATALOG_CATEGORIES } from '@/modules/finance/types'
import type { CardDraft, InsurerOption } from '../types'
import { ratesToDraft } from './cardDraft'
import type { CardField } from './validateCard'

interface CardFieldsProps {
  draft: CardDraft
  onChange: (draft: CardDraft) => void
  insurers: InsurerOption[]
  /** Correction : l'assureur ne change pas (sinon, saisir une nouvelle carte). */
  lockInsurer?: boolean
  invalidField?: CardField | null
  errorId?: string
}

/** Champs d'une carte d'assurance : assureur, n° de carte, police, souscripteur, dates, taux. */
export function CardFields({ draft, onChange, insurers, lockInsurer = false, invalidField = null, errorId }: CardFieldsProps) {
  const choices = insurers.filter((i) => i.is_active || i.id === draft.insurerId)

  function field(name: CardField) {
    const invalid = invalidField === name
    return { name: `card.${name}`, 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? errorId : undefined }
  }

  function chooseInsurer(id: string) {
    const insurer = insurers.find((i) => i.id === id)
    // Les taux habituels de l'assureur sont proposés ; l'accueil les ajuste selon la carte.
    onChange({ ...draft, insurerId: id, rates: ratesToDraft(insurer?.rates ?? {}) })
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SelectField
          label="Compagnie d’assurance *"
          {...field('insurerId')}
          value={draft.insurerId}
          disabled={lockInsurer}
          onChange={(e) => chooseInsurer(e.target.value)}
          options={choices.map((i) => ({ value: i.id, label: `${i.name} (${i.code})${i.is_active ? '' : ' — suspendu'}` }))}
          placeholder="— choisir —"
        />
        <TextField label="N° de carte *" {...field('cardNumber')} value={draft.cardNumber} autoComplete="off"
          onChange={(e) => onChange({ ...draft, cardNumber: e.target.value })} />
        <TextField label="N° de police" value={draft.policyNumber} autoComplete="off"
          onChange={(e) => onChange({ ...draft, policyNumber: e.target.value })} />
        <TextField label="Entité souscriptrice" value={draft.subscriberName} placeholder="Employeur, mutuelle…"
          onChange={(e) => onChange({ ...draft, subscriberName: e.target.value })} />
        <TextField label="Date d’effet *" type="date" {...field('validFrom')} value={draft.validFrom}
          onChange={(e) => onChange({ ...draft, validFrom: e.target.value })} />
        <TextField label="Fin de validité *" type="date" {...field('validTo')} value={draft.validTo}
          onChange={(e) => onChange({ ...draft, validTo: e.target.value })} />
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-(--mod)">Taux de prise en charge (%) *</legend>
        <p className="text-xs text-slate-600">Laisser vide une catégorie non couverte : le patient paie alors cet acte en entier.</p>
        <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {CATALOG_CATEGORIES.map((c) => (
            <TextField
              key={c.value}
              label={c.label}
              {...field(`rate.${c.value}`)}
              inputMode="decimal"
              value={draft.rates[c.value] ?? ''}
              onChange={(e) => onChange({ ...draft, rates: { ...draft.rates, [c.value]: e.target.value } })}
            />
          ))}
        </div>
      </fieldset>
    </div>
  )
}
