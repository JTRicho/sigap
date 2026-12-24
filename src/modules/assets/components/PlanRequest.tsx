import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useDecidePlan, useRegisterRow } from '../hooks/useAssets'
import type { AssetPlan } from '../types'
import { planText, planTitle } from './assetDisplay'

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
        ? <p><strong>Mise en service demandée</strong> au {formatDate(p.from_date)} : l’amortissement commencera ce jour-là ({planText(p.method, p.life_months)}).</p>
        : (
          <>
            <p><strong>Révision demandée</strong> : nouvel amortissement de ce qui reste : {planText(p.method, p.life_months).toLowerCase()}{p.residual_value > 0 && `, avec ${formatFcfa(p.residual_value)} en fin de vie`}. Motif : « {p.reason} »</p>
            {row.data && (
              <p>
                Valeur nette aujourd’hui : {formatFcfa(row.data.net_value)}
                {p.method === 'LINEAR' && `, soit environ ${formatFcfa(Math.round(((row.data.net_value - p.residual_value) * 12) / Math.max(p.life_months, 12)))} ${p.life_months < 12 ? 'à amortir en tout' : 'par an ensuite'}`}. Les mois déjà passés ne changent pas.
              </p>
            )}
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
