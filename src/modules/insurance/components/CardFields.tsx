import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CATALOG_CATEGORIES } from '@/modules/finance/types'
import { policyKey, usePolicyRates } from '../hooks/useInsurance'
import type { CardDraft, InsurerOption, Rates } from '../types'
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

function ratesLine(rates: Rates): string {
  const parts = CATALOG_CATEGORIES.filter((c) => rates[c.value]).map((c) => `${c.label} ${String(rates[c.value]).replace('.', ',')} %`)
  return parts.length ? parts.join(' · ') : 'aucun taux'
}

function sameRates(draft: Record<string, string>, rates: Rates): boolean {
  return CATALOG_CATEGORIES.every((c) => {
    const raw = (draft[c.value] ?? '').trim().replace(',', '.')
    const typed = raw === '' ? 0 : Number(raw)
    return typed === (rates[c.value] ?? 0)
  })
}

/** Champs d'une carte d'assurance : assureur, n° de carte, police, souscripteur, dates, taux. */
export function CardFields({ draft, onChange, insurers, lockInsurer = false, invalidField = null, errorId }: CardFieldsProps) {
  const choices = insurers.filter((i) => i.is_active || i.id === draft.insurerId)
  // Police lue quand on quitte le champ : les taux dépendent de la police de chaque souscripteur.
  // Pas en correction : la carte corrigée serait elle-même la « police connue ».
  const [checkedPolicy, setCheckedPolicy] = useState('')
  const policy = usePolicyRates(lockInsurer ? '' : draft.insurerId, checkedPolicy)
  const known =
    policy.data && Object.keys(policy.data.rates).length > 0 && policyKey(checkedPolicy) !== ''
    && policyKey(checkedPolicy) === policyKey(draft.policyNumber)
      ? policy.data
      : null
  const same = known !== null && sameRates(draft.rates, known.rates)

  function takePolicyRates() {
    if (!known) return
    onChange({
      ...draft,
      rates: ratesToDraft(known.rates),
      subscriberName: draft.subscriberName.trim() ? draft.subscriberName : (known.subscriberName ?? ''),
    })
    // Le bouton devient inactif : le curseur passe aux taux, pour les vérifier.
    const first = CATALOG_CATEGORIES[0]?.value
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[name="card.rate.${first}"]`)?.focus())
  }

  function field(name: CardField) {
    const invalid = invalidField === name
    return { name: `card.${name}`, 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? errorId : undefined }
  }

  function chooseInsurer(id: string) {
    const insurer = insurers.find((i) => i.id === id)
    // Les taux habituels de l'assureur sont proposés ; l'accueil les ajuste selon la police.
    onChange({ ...draft, insurerId: id, rates: ratesToDraft(insurer?.rates ?? {}) })
    setCheckedPolicy(draft.policyNumber)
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
        <TextField label="N° de police *" {...field('policyNumber')} value={draft.policyNumber} autoComplete="off"
          onChange={(e) => onChange({ ...draft, policyNumber: e.target.value })}
          onBlur={() => setCheckedPolicy(draft.policyNumber)} />
        <TextField label="Entité souscriptrice *" {...field('subscriberName')} value={draft.subscriberName} placeholder="Employeur, mutuelle…"
          onChange={(e) => onChange({ ...draft, subscriberName: e.target.value })} />
        <TextField label="Date d’effet *" type="date" {...field('validFrom')} value={draft.validFrom}
          onChange={(e) => onChange({ ...draft, validFrom: e.target.value })} />
        <TextField label="Fin de validité *" type="date" {...field('validTo')} value={draft.validTo}
          onChange={(e) => onChange({ ...draft, validTo: e.target.value })} />
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-(--mod)">Taux de prise en charge (%) *</legend>
        <p className="text-xs text-slate-600">
          Les taux dépendent de la police du souscripteur : vérifiez-les sur la carte ou l’attestation.
          Laisser vide une catégorie non couverte : le patient paie alors cet acte en entier.
        </p>
        <div role="status" aria-live="polite">
          {known && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-slate-800">
              <span>
                Police déjà connue ({known.patientCount} {known.patientCount > 1 ? 'patients couverts' : 'patient couvert'}) :
                {' '}{ratesLine(known.rates)}.
                {same && ' Les taux saisis sont les mêmes.'}
              </span>
              <Button variant="outline" onClick={takePolicyRates} disabled={same}>
                {same ? 'Taux repris' : 'Reprendre les taux de cette police'}
              </Button>
            </div>
          )}
        </div>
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
