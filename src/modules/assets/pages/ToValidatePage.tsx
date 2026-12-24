import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { canDecideAsset, isSmallEquipment } from '../components/assetChecks'
import { planText } from '../components/assetDisplay'
import { AssetsPage, Section } from '../components/Parts'
import { PlanRequest } from '../components/PlanRequest'
import { useAssetsToValidate, useDecideAssets, usePlansToValidate } from '../hooks/useAssets'
import { DECISION_LIMIT } from '../services/assetService'
import type { Asset } from '../types'

function Fiche({ asset: a, checked, onCheck }: { asset: Asset; checked: boolean; onCheck: ((on: boolean) => void) | null }) {
  return (
    <li className="flex gap-3 border-b border-slate-200 py-3 text-sm">
      {onCheck && <input type="checkbox" className="mt-1 size-4" aria-label={`Choisir ${a.asset_number} ${a.name}`} checked={checked} onChange={(e) => onCheck(e.target.checked)} />}
      <div className="flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Link className="font-semibold text-(--mod) underline" to={`/immobilisations/biens/${a.id}`}>{a.name}</Link>
          <span>{a.asset_number}</span><span>{a.category_name}</span>
          <span className="ml-auto font-semibold whitespace-nowrap">{formatFcfa(a.cost)}</span>
        </div>
        <p>
          Acheté le {formatDate(a.acquisition_date)}, {a.in_service_date ? `en service le ${formatDate(a.in_service_date)}` : 'pas encore en service'}. {planText(a.method, a.life_months)}.
          {a.opening_accumulated > 0 && ` Déjà amorti : ${formatFcfa(a.opening_accumulated)} au ${formatDate(a.opening_date)}.`}
          {a.residual_value > 0 && ` Valeur en fin de vie : ${formatFcfa(a.residual_value)}.`}
        </p>
        {a.opening_date !== null && a.opening_accumulated === 0 && a.in_service_date !== null && a.in_service_date <= a.opening_date && (
          <p className="text-amber-900">Bien d’avant SIGAP, inscrit sans amortissement déjà passé : vérifiez vos anciens comptes.</p>
        )}
        {isSmallEquipment(a.account_number, a.cost) && <p className="text-amber-900">Moins de 250 000 FCFA : ce petit matériel va peut-être plutôt en charge (compte 6056).</p>}
        <p className="text-xs text-slate-600">
          Achat {a.sources.map((s) => s.document_reference).join(', ')}{a.supplier_name && `, ${a.supplier_name}`}. Remplie par {a.recorded_by_name ?? 'un collègue'} le {formatFullDayTime(a.recorded_at)}.
          {!onCheck && ' Elle attend un autre responsable.'}
        </p>
      </div>
    </li>
  )
}

function Fiches({ rows }: { rows: Asset[] }) {
  const { user } = useAuth()
  const canValidate = useCan('asset.validate')
  // On garde la version lue : une fiche corrigée entre-temps se décoche.
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const decide = useDecideAssets()
  const mine = rows.filter((a) => canValidate && canDecideAsset(a, user?.userId))
  const picked = mine.filter((a) => chosen[a.id] === a.updated_at)
  if (rows.length === 0) return <p className="text-slate-600">Aucune fiche n’attend de validation.</p>
  return (
    <>
      {mine.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={picked.length === mine.length} onChange={(e) => setChosen(e.target.checked ? Object.fromEntries(mine.map((a) => [a.id, a.updated_at])) : {})} /> Tout choisir
          </label>
          <Button variant="module" disabled={picked.length === 0 || decide.isPending} onClick={() => decide.mutate({ assets: picked, decision: 'ACTIVE', reason: '' })}>
            {decide.isPending ? 'Validation…' : picked.length > 1 ? `Valider les ${picked.length} fiches choisies` : 'Valider la fiche choisie'}
          </Button>
          {picked.length > 0 && <span className="text-sm">{formatFcfa(picked.reduce((sum, a) => sum + a.cost, 0))} en tout</span>}
          <span className="text-sm text-slate-700">Pour refuser, ouvrez la fiche.</span>
        </div>
      )}
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
      <ul aria-label="Fiches à valider">
        {rows.map((a) => (
          <Fiche key={a.id} asset={a} checked={chosen[a.id] === a.updated_at}
            onCheck={mine.includes(a) ? (on) => setChosen((all) => ({ ...all, [a.id]: on ? a.updated_at : '' })) : null} />
        ))}
      </ul>
      {rows.length >= DECISION_LIMIT && <p className="text-xs text-slate-600">Seules {DECISION_LIMIT} fiches sont affichées : les suivantes viendront ensuite.</p>}
    </>
  )
}

/** Ce qui attend le directeur financier : fiches, mises en service et révisions. */
export function ToValidatePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const assets = useAssetsToValidate(facilityId)
  const plans = usePlansToValidate(facilityId)
  return (
    <AssetsPage title="à valider">
      <div className="space-y-6">
        <Hint><p>Une fiche validée entre au registre et s’amortit toute seule, dans le quart d’heure puis chaque mois. Vérifiez surtout la valeur, la date de mise en service et la durée : elles décident de l’amortissement. Celui qui a rempli une fiche ne la valide pas.</p></Hint>
        <Section id="fiches" title="Fiches"><Loaded query={assets}>{(rows) => <Fiches rows={rows} />}</Loaded></Section>
        <Section id="demandes" title="Mises en service et révisions">
          <Loaded query={plans}>
            {(rows) => rows.length === 0 ? <p className="text-slate-600">Aucune demande n’attend de validation.</p> : (
              <ul className="space-y-3">
                {rows.map((p) => (
                  <li key={p.id} className="space-y-1"><Link className="text-sm font-semibold text-(--mod) underline" to={`/immobilisations/biens/${p.asset_id}`}>{p.asset_number} {p.asset_name}</Link><PlanRequest plan={p} /></li>
                ))}
              </ul>
            )}
          </Loaded>
        </Section>
      </div>
    </AssetsPage>
  )
}
