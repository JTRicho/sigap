import { useRef, useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useMaternityStaff } from '../hooks/useMaternity'
import type { PregnancyInput } from '../services/maternityService'
import type { Pregnancy, RiskLevel } from '../types'
import { parseOptionalInt } from './maternityDisplay'
import { Notice, TextAreaField } from './Parts'

interface Props {
  /** Grossesse à modifier ; absente pour une nouvelle grossesse. */
  initial?: Pregnancy
  submitLabel: string
  pending: boolean
  serverError: string | null
  onSubmit: (input: PregnancyInput) => Promise<unknown>
  onCancel?: () => void
}

/** Saisie des dates, de la gestité/parité et du risque d'une grossesse. */
export function PregnancyForm({ initial, submitLabel, pending, serverError, onSubmit, onCancel }: Props) {
  const { user } = useAuth()
  const staff = useMaternityStaff(user?.facilityId ?? '', 'maternity.follow_pregnancy')
  const inFlight = useRef(false)
  const [lmp, setLmp] = useState(initial?.lmp_date ?? '')
  const [edd, setEdd] = useState(initial?.due_date_is_estimated ? '' : (initial?.expected_due_date ?? ''))
  const [estimated, setEstimated] = useState('')
  const [gravida, setGravida] = useState(initial?.gravida?.toString() ?? '')
  const [parity, setParity] = useState(initial?.parity?.toString() ?? '')
  const [risk, setRisk] = useState<RiskLevel>((initial?.risk_level as RiskLevel | undefined) ?? 'LOW')
  const [riskFactors, setRiskFactors] = useState(initial?.risk_factors ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [referent, setReferent] = useState(initial?.referent_id ?? user?.userId ?? '')
  const [elsewhere, setElsewhere] = useState(initial?.prior_visits_elsewhere?.toString() ?? '0')
  const [formError, setFormError] = useState<string | null>(null)
  // Terme déjà estimé (sans DDR ni terme connus) : on le garde tel quel si rien n'est ressaisi.
  const keptEstimate = initial?.due_date_is_estimated && lmp === '' && edd === '' && estimated === ''

  function submit() {
    if (inFlight.current) return
    const g = parseOptionalInt(gravida)
    const p = parseOptionalInt(parity)
    const weeks = parseOptionalInt(estimated)
    const prior = parseOptionalInt(elsewhere) ?? 0
    if (Number.isNaN(g) || Number.isNaN(p) || Number.isNaN(weeks) || Number.isNaN(prior)) {
      return setFormError('Les nombres doivent être des entiers (sans virgule).')
    }
    if (lmp === '' && edd === '' && weeks === null && !keptEstimate) {
      return setFormError('Indiquez la date des dernières règles, le terme prévu, ou à défaut l’âge gestationnel estimé.')
    }
    if (weeks !== null && (lmp !== '' || edd !== '')) {
      return setFormError('L’âge gestationnel estimé ne sert que si la date des dernières règles et le terme sont inconnus.')
    }
    if (g === null || p === null) return setFormError('Indiquez la gestité et la parité.')
    if (risk === 'HIGH' && riskFactors.trim() === '') return setFormError('Grossesse à risque : précisez les facteurs de risque.')
    setFormError(null)
    inFlight.current = true
    onSubmit({
      lmpDate: lmp || null,
      expectedDueDate: edd || (keptEstimate ? initial?.expected_due_date ?? null : null),
      estimatedWeeks: weeks,
      gravida: g,
      parity: p,
      riskLevel: risk,
      riskFactors,
      notes,
      referentId: referent || null,
      priorVisitsElsewhere: prior,
    }).catch(() => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={pending} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Dernières règles (DDR)" type="date" value={lmp} onChange={(e) => setLmp(e.target.value)} />
          <TextField label="Terme prévu (si connu)" type="date" value={edd} onChange={(e) => setEdd(e.target.value)} />
          <TextField label="Sinon, âge estimé (semaines)" inputMode="numeric" value={estimated}
            onChange={(e) => setEstimated(e.target.value)} />
        </div>
        {keptEstimate && (
          <p className="text-sm text-slate-600">Le terme actuel a été estimé ({initial?.expected_due_date}) : il est conservé.</p>
        )}
        <p className="text-xs text-slate-600">
          Si seule la DDR est saisie, le terme prévu est calculé (DDR + 280 jours).
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Gestité (grossesses, celle-ci comprise)" inputMode="numeric" value={gravida}
            onChange={(e) => setGravida(e.target.value)} />
          <TextField label="Parité (accouchements avant)" inputMode="numeric" value={parity}
            onChange={(e) => setParity(e.target.value)} />
          <TextField label="CPN déjà faites ailleurs" inputMode="numeric" value={elsewhere}
            onChange={(e) => setElsewhere(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Niveau de risque" placeholder="— choisir —" value={risk}
            options={[{ value: 'LOW', label: 'Normal' }, { value: 'HIGH', label: 'Grossesse à risque' }]}
            onChange={(e) => setRisk((e.target.value || 'LOW') as RiskLevel)} />
          <SelectField label="Sage-femme ou gynécologue référent" placeholder="— choisir —" value={referent}
            options={(staff.data ?? []).map((s) => ({ value: s.user_id, label: s.display_name }))}
            onChange={(e) => setReferent(e.target.value)} />
        </div>
        <TextAreaField label="Facteurs de risque" maxLength={1000} value={riskFactors} onChange={(e) => setRiskFactors(e.target.value)} />
        <TextAreaField label="Remarques" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </fieldset>
      {(formError || serverError) && <Notice tone="error">{formError ?? serverError}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="module" disabled={pending}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
