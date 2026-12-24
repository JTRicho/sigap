import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { useHasAutomaticEntries } from '@/modules/accounting/hooks/useAccounting'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { canDecideAsset, catchUp, isSmallEquipment, openingGap } from '../components/assetChecks'
import { FUNDING_LABELS, lifeText, planText, SMALL_EQUIPMENT_NOTE } from '../components/assetDisplay'
import { DisposalRequest } from '../components/Disposals'
import { AssetsPage, CancelledPurchases, Section } from '../components/Parts'
import { PlanRequest } from '../components/PlanRequest'
import { useAssetsToValidate, useCategories, useDecideAssets, useDecideRequests, useDisposalsToValidate, usePlansToValidate } from '../hooks/useAssets'
import { BATCH_LIMIT, DECISION_LIMIT } from '../services/assetService'
import type { Asset, AssetPlan, Category, Disposal } from '../types'

function Fiche({ asset: a, category, checked, onCheck }: { asset: Asset; category: Category | undefined; checked: boolean; onCheck: ((on: boolean) => void) | null }) {
  const late = catchUp(a, todayIso())
  const expected = openingGap(a)
  const usual = category?.default_life_months ?? null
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
        <p>Compte {a.account_number} {a.account_name}. Financement : {FUNDING_LABELS[a.funding].toLowerCase()}. {[a.service_name, a.location].filter(Boolean).join(', ') || 'Service non précisé'}.</p>
        {late && (late.amount > 0 || late.monthly !== null) && (
          <p>
            {late.amount > 0 && <>À la validation, SIGAP passera <strong className="font-semibold">{formatFcfa(late.amount)}</strong> d’amortissements pour les mois finis, jusqu’au {formatDate(late.to)}. </>}
            {late.monthly !== null && late.monthly > 0 && `${late.amount > 0 ? 'Ensuite' : 'Amortissement'} : environ ${formatFcfa(late.monthly)} par mois.`}
          </p>
        )}
        {expected !== null && (
          <p className="text-amber-900">Déjà amorti sur la fiche : {formatFcfa(a.opening_accumulated)}. D’après la mise en service et la durée, ce serait {formatFcfa(expected)} : vérifiez les anciens comptes.</p>
        )}
        {a.method !== 'NONE' && usual !== null && usual !== a.life_months && <p className="text-amber-900">Durée habituelle de cette famille : {lifeText(usual)}.</p>}
        {isSmallEquipment(a.account_number, a.cost) && <p className="text-amber-900">{SMALL_EQUIPMENT_NOTE}</p>}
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
  const [refusing, setRefusing] = useState(false)
  const decide = useDecideAssets()
  const categories = useCategories()
  const mine = rows.filter((a) => canValidate && canDecideAsset(a, user?.userId))
  const picked = mine.filter((a) => chosen[a.id] === a.updated_at)
  if (rows.length === 0) return <p className="text-slate-600">Aucune fiche n’attend de validation.</p>
  return (
    <>
      {refusing && picked.length > 0 && (
        <ReasonForm title="Refuser les fiches choisies" label="Motif du refus" placeholder="ex. la durée est de 5 ans" submitLabel={picked.length > 1 ? `Refuser les ${picked.length} fiches` : 'Refuser la fiche'} missing="Indiquez le motif du refus."
          warning="Le comptable verra ce motif sur chaque fiche et pourra la corriger." onDone={() => setRefusing(false)}
          action={{ mutateAsync: (reason) => decide.mutateAsync({ assets: picked, decision: 'REFUSED', reason }), isPending: decide.isPending, error: decide.error }} />
      )}
      {mine.length > 0 && !(refusing && picked.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={picked.length === mine.length} onChange={(e) => setChosen(e.target.checked ? Object.fromEntries(mine.map((a) => [a.id, a.updated_at])) : {})} /> Tout choisir
          </label>
          <Button variant="module" disabled={picked.length === 0 || decide.isPending} onClick={() => decide.mutate({ assets: picked, decision: 'ACTIVE', reason: '' })}>
            {decide.isPending ? 'Validation…' : picked.length > 1 ? `Valider les ${picked.length} fiches choisies` : 'Valider la fiche choisie'}
          </Button>
          <Button variant="outline" disabled={picked.length === 0 || decide.isPending} onClick={() => setRefusing(true)}>Refuser</Button>
          {picked.length > 0 && <span className="text-sm">{formatFcfa(picked.reduce((sum, a) => sum + a.cost, 0))} en tout</span>}
        </div>
      )}
      {decide.isError && !refusing && <ErrorText>{decide.error.message}</ErrorText>}
      <ul aria-label="Fiches à valider">
        {rows.map((a) => (
          <Fiche key={a.id} asset={a} category={categories.data?.find((c) => c.id === a.category_id)} checked={chosen[a.id] === a.updated_at}
            onCheck={mine.includes(a) ? (on) => setChosen((all) => ({ ...all, [a.id]: on ? a.updated_at : '' })) : null} />
        ))}
      </ul>
      {rows.length >= DECISION_LIMIT && <p className="text-xs text-slate-600">Seules {DECISION_LIMIT} fiches sont affichées : les suivantes viendront ensuite.</p>}
    </>
  )
}

/** Mises en service, révisions et sorties : une par une, ou plusieurs à la fois. */
function Requests({ plans, disposals }: { plans: AssetPlan[]; disposals: Disposal[] }) {
  const { user } = useAuth()
  const canValidate = useCan('asset.validate')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [refusing, setRefusing] = useState(false)
  const decide = useDecideRequests()
  const rows = [
    ...plans.map((p) => ({ id: p.id, assetId: p.asset_id, label: `${p.asset_number} ${p.asset_name}`, by: p.recorded_by, plan: true, body: <PlanRequest plan={p} /> })),
    ...disposals.map((d) => ({ id: d.id, assetId: d.asset_id, label: `${d.asset_number} ${d.asset_name}`, by: d.recorded_by, plan: false, body: <DisposalRequest disposal={d} /> })),
  ]
  const mine = rows.filter((r) => canValidate && r.by !== user?.userId)
  const picked = mine.filter((r) => chosen.has(r.id))
  const input = { planIds: picked.filter((r) => r.plan).map((r) => r.id), disposalIds: picked.filter((r) => !r.plan).map((r) => r.id) }
  if (rows.length === 0) return <p className="text-slate-600">Aucune demande n’attend de validation.</p>
  return (
    <>
      {refusing && picked.length > 0 && (
        <ReasonForm title="Refuser les demandes choisies" label="Motif du refus" placeholder="ex. date à revoir" submitLabel={`Refuser (${picked.length})`} missing="Indiquez le motif du refus." warning="Rien ne change pour ces biens. De nouvelles demandes restent possibles."
          onDone={() => setRefusing(false)} action={{ mutateAsync: (reason) => decide.mutateAsync({ ...input, accept: false, reason }), isPending: decide.isPending, error: decide.error }} />
      )}
      {mine.length > 1 && !(refusing && picked.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={picked.length === Math.min(mine.length, BATCH_LIMIT)} onChange={(e) => setChosen(new Set(e.target.checked ? mine.slice(0, BATCH_LIMIT).map((r) => r.id) : []))} /> {mine.length > BATCH_LIMIT ? `Choisir les ${BATCH_LIMIT} premières demandes` : 'Choisir toutes les demandes'}
          </label>
          <Button variant="module" disabled={picked.length === 0 || decide.isPending} onClick={() => decide.mutate({ ...input, accept: true, reason: '' })}>{decide.isPending ? 'Validation…' : `Valider les demandes choisies (${picked.length})`}</Button>
          <Button variant="outline" disabled={picked.length === 0 || decide.isPending} onClick={() => setRefusing(true)}>Refuser les demandes choisies</Button>
        </div>
      )}
      {decide.isError && !refusing && <ErrorText>{decide.error.message}</ErrorText>}
      <ul aria-label="Demandes à valider" className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="space-y-1">
            <div className="flex items-center gap-2">
              {mine.length > 1 && mine.includes(r) && (
                <input type="checkbox" className="size-4" aria-label={`Choisir la demande sur ${r.label}`} checked={chosen.has(r.id)} onChange={(e) => setChosen((all) => {
                  const next = new Set(all)
                  if (e.target.checked) next.add(r.id)
                  else next.delete(r.id)
                  return next
                })} />
              )}
              <Link className="text-sm font-semibold text-(--mod) underline" to={`/immobilisations/biens/${r.assetId}`}>{r.label}</Link>
            </div>
            {r.body}
          </li>
        ))}
      </ul>
    </>
  )
}

/** Ce qui attend le directeur financier : fiches, mises en service, révisions et sorties. */
export function ToValidatePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const assets = useAssetsToValidate(facilityId)
  const plans = usePlansToValidate(facilityId)
  const disposals = useDisposalsToValidate(facilityId)
  const started = useHasAutomaticEntries()
  return (
    <AssetsPage title="à valider">
      <div className="space-y-6">
        <Hint><p>Une fiche validée entre au registre et s’amortit toute seule, {started.data === false ? 'dès que le comptable aura lancé le premier passage (Comptabilité, « À comptabiliser »)' : 'dans le quart d’heure'}, puis chaque mois. Les mois finis depuis la mise en service passent aussitôt, chacun à sa date ; ceux des mois clôturés s’ajoutent au premier mois encore ouvert (si une année est déjà close, voyez d’abord votre expert-comptable). Vérifiez surtout la valeur, la date de mise en service et la durée : elles décident de l’amortissement. Celui qui a rempli une fiche ne la valide pas.</p></Hint>
        <CancelledPurchases />
        <Section id="fiches" title="Fiches"><Loaded query={assets}>{(rows) => <Fiches rows={rows} />}</Loaded></Section>
        <Section id="demandes" title="Mises en service, révisions et sorties">
          <Loaded query={{ data: plans.data && disposals.data ? { plans: plans.data, disposals: disposals.data } : undefined, isError: plans.isError || disposals.isError, error: plans.error ?? disposals.error }}>
            {(data) => <Requests {...data} />}
          </Loaded>
        </Section>
      </div>
    </AssetsPage>
  )
}
