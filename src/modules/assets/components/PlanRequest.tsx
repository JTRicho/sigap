import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useDecidePlan, usePlans, useRegisterRow } from '../hooks/useAssets'
import type { AssetPlan, RegisterRow } from '../types'
import { catchUp, remainingMonths } from './assetChecks'
import { lifeText, METHOD_LABELS, planText, planTitle } from './assetDisplay'

/** Amortissement d'une année, en linéaire. */
const yearly = (base: number, months: number) => (months < 12 ? `${formatFcfa(base)} à amortir en tout` : `environ ${formatFcfa(Math.round((base * 12) / months))} par an`)

/** Ce qui change : l'amortissement en vigueur, puis celui qui est demandé. */
function Compared({ plan: p, row }: { plan: AssetPlan; row: RegisterRow }) {
  const plans = usePlans(p.asset_id)
  const now = plans.data?.filter((x) => x.status === 'ACTIVE').at(-1)
  const left = now && remainingMonths(now, row.booked_to)
  return (
    <>
      {now && (
        <p>
          <span className="font-medium">Avant</span> : {METHOD_LABELS[now.method].toLowerCase()}{left ? `, encore ${lifeText(left)}` : left === 0 ? ', durée finie' : ''}
          {left !== 0 && now.method === 'LINEAR' && now.depreciable_amount !== null && now.duration_days !== null && `, ${yearly(now.depreciable_amount, now.duration_days / 30)}`}, valeur en fin de vie {formatFcfa(now.residual_value)}.
        </p>
      )}
      <p>
        <span className="font-medium">Après</span> : {METHOD_LABELS[p.method].toLowerCase()}, encore {lifeText(p.life_months)}{p.method === 'LINEAR' && `, ${yearly(row.net_value - p.residual_value, p.life_months)}`}, valeur en fin de vie {formatFcfa(p.residual_value)}.
      </p>
      <p>Valeur nette{row.booked_to && ` au ${formatDate(row.booked_to)}`} : {formatFcfa(row.net_value)}. Le changement part du premier mois pas encore amorti ; les mois déjà passés ne changent pas.</p>
    </>
  )
}

/** Demande de mise en service ou de révision : le directeur financier décide, celui qui l'a faite la retire. */
export function PlanRequest({ plan: p }: { plan: AssetPlan }) {
  const { user } = useAuth()
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  const [form, setForm] = useState<'REFUSED' | 'CANCELLED' | null>(null)
  const decide = useDecidePlan()
  const row = useRegisterRow(p.facility_id, p.asset_id)
  const mine = p.recorded_by === user?.userId
  const inService = p.asset_in_service_date === null
  // Un bien d'avant SIGAP ne s'amortit qu'après la date de reprise.
  const resumes = p.asset_opening_date !== null && p.from_date !== null && p.asset_opening_date >= p.from_date ? addDays(p.asset_opening_date, 1) : null
  const late = inService && row.data
    ? catchUp({ method: p.method, life_months: p.life_months, in_service_date: p.from_date, cost: row.data.cost, residual_value: p.residual_value, opening_date: p.asset_opening_date, opening_accumulated: p.asset_opening_accumulated }, todayIso())
    : null
  const title = `${planTitle(p)} de ${p.asset_name}`
  if (form) {
    const refuse = form === 'REFUSED'
    return (
      <ReasonForm title={`${refuse ? 'Refuser' : 'Retirer'} : ${title}`} label={refuse ? 'Motif du refus' : 'Pourquoi la retirer ?'} placeholder={refuse ? 'ex. garder la durée de 5 ans' : 'ex. date erronée'}
        submitLabel={refuse ? 'Refuser' : 'Retirer'} missing="Indiquez le motif." warning="Rien ne change pour ce bien. Une nouvelle demande reste possible." onDone={() => setForm(null)}
        action={{ mutateAsync: (reason) => decide.mutateAsync({ id: p.id, decision: form, reason }), isPending: decide.isPending, error: decide.error }} />
    )
  }
  return (
    <div role="group" aria-label={title} className="max-w-4xl space-y-1.5 rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
      {inService
        ? (
          <>
            <p><strong>Mise en service demandée</strong> au {formatDate(p.from_date)} : l’amortissement commencera {resumes ? `le ${formatDate(resumes)}, après ce qui est déjà repris` : p.method === 'DECLINING' ? 'le premier jour de ce mois' : 'ce jour-là'} ({planText(p.method, p.life_months)}).</p>
            {late && late.amount > 0 && <p>À la validation, SIGAP passera environ {formatFcfa(late.amount)} d’amortissements pour les mois finis, jusqu’au {formatDate(late.to)}.</p>}
          </>
        )
        : (
          <>
            <p><strong>Révision demandée</strong>. Motif : « {p.reason} »</p>
            {row.data && <Compared plan={p} row={row.data} />}
          </>
        )}
      <p className="text-xs text-slate-700">Demandée par {p.recorded_by_name ?? 'un collègue'} le {formatFullDayTime(p.created_at)}. {!canValidate && 'Elle attend le directeur financier.'}</p>
      <div className="flex flex-wrap gap-2">
        {canValidate && !mine && (
          <>
            <Button variant="module" disabled={decide.isPending} aria-label={`Valider : ${title}`} onClick={() => decide.mutate({ id: p.id, decision: 'ACTIVE', reason: '' })}>{decide.isPending ? 'Envoi…' : 'Valider'}</Button>
            <Button variant="outline" disabled={decide.isPending} aria-label={`Refuser : ${title}`} onClick={() => setForm('REFUSED')}>Refuser</Button>
          </>
        )}
        {canRecord && <Button variant="outline" disabled={decide.isPending} aria-label={`Retirer : ${title}`} onClick={() => setForm('CANCELLED')}>Retirer la demande</Button>}
      </div>
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}
