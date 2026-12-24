import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, LinkButton, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { canDecideAsset, lifeMonths } from '../components/assetChecks'
import { CONDITION_LABELS, DISPOSAL_LABELS, DISPOSAL_STATUS, FUNDING_LABELS, METHOD_LABELS, placeText, planText, planTitle } from '../components/assetDisplay'
import { DisposalDone, DisposalForm, DisposalRequest } from '../components/Disposals'
import { MoveForm } from '../components/MoveForm'
import { AssetsPage, AssetStatusBadge, CancelledPurchases, Fact, Section } from '../components/Parts'
import { PlanRequest } from '../components/PlanRequest'
import { Schedule } from '../components/Schedule'
import { useAsset, useAssetDisposals, useCancelAsset, useDecideAssets, useMovements, usePlans, useRegister, useRegisterRow, useRequestInService, useRequestRevision } from '../hooks/useAssets'
import type { Asset, AssetPlan, Disposal, DisposalType, RegisterRow } from '../types'

const FORM = 'max-w-xl space-y-2 rounded-sm border border-slate-300 p-3'

function InServiceForm({ asset: a, onDone }: { asset: Asset; onDone: () => void }) {
  const [date, setDate] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const request = useRequestInService()
  const message = error ?? request.error?.message
  return (
    <form noValidate aria-label="Mise en service" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      if (request.isPending) return
      if (!date || date < a.acquisition_date || date > todayIso()) return setError(`La mise en service est entre l’achat (${formatDate(a.acquisition_date)}) et aujourd’hui.`)
      setError(null)
      request.mutate({ id: a.id, date }, { onSuccess: onDone })
    }}>
      <p className="text-sm">{a.method === 'NONE' ? 'Ce bien ne s’amortit pas : la date est notée tout de suite.' : a.method === 'DECLINING' ? 'En dégressif, l’amortissement commence le premier jour de ce mois. Le directeur financier valide la date.' : 'L’amortissement commence ce jour-là. Le directeur financier valide la date.'}</p>
      <TextField label="Mis en service le" type="date" className="w-52" min={a.acquisition_date} max={todayIso()} value={date} disabled={request.isPending} onChange={(e) => setDate(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={request.isPending}>{request.isPending ? 'Envoi…' : a.method === 'NONE' ? 'Noter la mise en service' : 'Demander la mise en service'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function RevisionForm({ asset: a, row, current, onDone }: { asset: Asset; row: RegisterRow; current: AssetPlan; onDone: () => void }) {
  // On part de l'amortissement en vigueur : ce qu'on ne touche pas ne change pas.
  const [method, setMethod] = useState<string>(current.method)
  const [life, setLife] = useState({ years: '', months: '' })
  const [residual, setResidual] = useState(current.residual_value > 0 ? String(current.residual_value) : '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const request = useRequestRevision()
  const inFlight = useRef(false)
  const message = error ?? request.error?.message
  const months = lifeMonths(life)
  const rest = residual.trim() === '' ? 0 : parseWhole(residual)
  return (
    <form noValidate aria-label="Révision de l’amortissement" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!method) return setError('Choisissez le mode d’amortissement.')
      if (!months || months > 1200) return setError('Indiquez combien de temps il reste à amortir.')
      if (method === 'DECLINING' && months < 36) return setError('Le mode dégressif demande une durée d’au moins 3 ans.')
      if (rest == null || rest > row.net_value) return setError(`La valeur en fin de vie est entre zéro et la valeur nette (${formatFcfa(row.net_value)}).`)
      if (!reason.trim()) return setError('Indiquez pourquoi l’amortissement change.')
      setError(null)
      inFlight.current = true
      request.mutateAsync({ id: a.id, method, remainingMonths: months, residualValue: rest, reason }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">Le bien durera plus ou moins longtemps que prévu ? Indiquez le temps qui reste, à partir du premier mois pas encore amorti quand le directeur financier validera. Les mois déjà passés ne changent pas. Valeur nette{row.booked_to && ` au ${formatDate(row.booked_to)}`} : {formatFcfa(row.net_value)}.</p>
      <SelectField label="Mode" className="w-52" placeholder="Choisir" value={method} options={(['LINEAR', 'DECLINING'] as const).map((value) => ({ value, label: METHOD_LABELS[value] }))} onChange={(e) => setMethod(e.target.value)} />
      <div className="flex gap-2">
        <TextField label="Il reste (ans)" className="w-36" inputMode="numeric" value={life.years} onChange={(e) => setLife({ ...life, years: numberInput(e.target.value) })} />
        <TextField label="et mois" className="w-28" inputMode="numeric" value={life.months} onChange={(e) => setLife({ ...life, months: numberInput(e.target.value) })} />
        <TextField label="Valeur en fin de vie (FCFA)" className="w-56" inputMode="numeric" placeholder="0" value={residual} onChange={(e) => setResidual(numberInput(e.target.value))} />
      </div>
      <TextField label="Pourquoi ?" maxLength={300} placeholder="ex. il servira 3 ans de plus que prévu" value={reason} onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={request.isPending}>{request.isPending ? 'Envoi…' : 'Demander la révision'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Amortissement en vigueur : le dernier plan validé. */
const currentPlan = (plans: AssetPlan[]) => plans.filter((p) => p.status === 'ACTIVE').at(-1)

function Actions({ asset: a, row, plans }: { asset: Asset; row: RegisterRow; plans: AssetPlan[] }) {
  const { user } = useAuth()
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  // L'inventaire ouvre la fiche d'un bien pas trouvé sur sa demande de sortie.
  const [params, setParams] = useSearchParams()
  const asked = params.get('sortie')
  const [form, setForm] = useState<'refuse' | 'cancel' | 'service' | 'revision' | 'move' | 'dispose' | null>(asked !== null && a.status === 'ACTIVE' && canRecord ? 'dispose' : null)
  const register = useRegister(a.facility_id)
  const decide = useDecideAssets()
  const cancel = useCancelAsset()
  const close = () => {
    setForm(null)
    if (asked !== null) setParams({}, { replace: true })
  }
  const parts = register.data?.filter((r) => r.parent_asset_number === a.asset_number && (r.status === 'ACTIVE' || r.status === 'TO_VALIDATE')).length ?? 0
  const decides = canValidate && canDecideAsset(a, user?.userId)
  const editor = user !== null && a.editors.includes(user.userId)
  const pending = row.has_pending_plan || row.has_pending_disposal
  const active = a.status === 'ACTIVE'
  const current = currentPlan(plans)
  const before = a.status === 'TO_VALIDATE' || a.status === 'REFUSED'
  const canCancel = !pending && (before ? canRecord : active && canValidate && !editor)
  if (form === 'refuse') {
    return (
      <ReasonForm title="Refuser la fiche" label="Motif du refus" placeholder="ex. la durée est de 5 ans" submitLabel="Refuser" missing="Indiquez le motif du refus." warning="Le comptable verra ce motif et pourra corriger la fiche." onDone={close}
        action={{ mutateAsync: (reason) => decide.mutateAsync({ assets: [a], decision: 'REFUSED', reason }), isPending: decide.isPending, error: decide.error }} />
    )
  }
  if (form === 'cancel') {
    return (
      <ReasonForm title="Annuler la fiche" label="Pourquoi l’annuler ?" placeholder="ex. bien inscrit deux fois" submitLabel="Annuler la fiche" missing="Indiquez pourquoi vous annulez cette fiche." onDone={close}
        warning={active ? 'Ses amortissements seront repris en comptabilité, et son achat reviendra dans « À inscrire ». Pour un bien vendu, perdu ou jeté, n’annulez pas la fiche : c’est une sortie.' : 'Son achat reviendra dans « À inscrire ».'}
        action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: a.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
    )
  }
  if (form === 'move') return <MoveForm asset={a} onDone={close} />
  if (form === 'dispose' && active && !pending && parts === 0) {
    return <DisposalForm asset={a} type={asked !== null && asked in DISPOSAL_LABELS ? asked as DisposalType : ''} reason={params.get('motif') ?? ''} date={params.get('date') ?? undefined} onDone={close} />
  }
  if (form === 'service') return <InServiceForm asset={a} onDone={close} />
  if (form === 'revision' && current) return <RevisionForm asset={a} row={row} current={current} onDone={close} />
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {decides && (
          <>
            <Button variant="module" disabled={decide.isPending} onClick={() => decide.mutate({ assets: [a], decision: 'ACTIVE', reason: '' })}>{decide.isPending ? 'Validation…' : 'Valider la fiche'}</Button>
            <Button variant="outline" disabled={decide.isPending} onClick={() => setForm('refuse')}>Refuser</Button>
          </>
        )}
        {canRecord && (before || active) && !row.has_pending_disposal && <LinkButton to={`/immobilisations/biens/${a.id}/modifier`}>{active ? 'Modifier la description' : 'Corriger la fiche'}</LinkButton>}
        {canRecord && active && !pending && a.in_service_date === null && <Button variant="outline" onClick={() => setForm('service')}>{a.method === 'NONE' ? 'Mettre en service' : 'Demander la mise en service'}</Button>}
        {canRecord && active && !pending && current && <Button variant="outline" onClick={() => setForm('revision')}>Changer la durée ou le mode</Button>}
        {canRecord && active && <Button variant="outline" onClick={() => setForm('move')}>Déplacer ou changer l’état</Button>}
        {canRecord && active && !pending && parts === 0 && <Button variant="outline" onClick={() => setForm('dispose')}>Sortir du registre</Button>}
        {canCancel && <Button variant="outline" onClick={() => setForm('cancel')}>Annuler la fiche</Button>}
      </div>
      {a.status === 'TO_VALIDATE' && !decides && <p className="text-sm text-slate-700">{canValidate && editor ? 'Vous avez rempli ou corrigé cette fiche : un autre responsable doit la valider.' : 'Elle attend le directeur financier.'}</p>}
      {canRecord && active && parts > 0 && <p className="text-sm text-slate-700">Ce bien a des parties au registre : pour le sortir, sortez-les d’abord.</p>}
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}

const PLAN_STATUS: Record<string, string> = { TO_VALIDATE: 'à valider', ACTIVE: 'validée', REFUSED: 'refusée', CANCELLED: 'retirée' }

function Plans({ plans }: { plans: AssetPlan[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {plans.map((p) => (
        <li key={p.id}>
          <span className="font-medium">{planTitle(p)}</span>{p.reason !== null && ` (${PLAN_STATUS[p.status]})`} : {planText(p.method, p.life_months)}{p.from_date && `, à partir du ${formatDate(p.from_date)}`}
          {p.status === 'ACTIVE' && p.depreciable_amount !== null && `, ${formatFcfa(p.depreciable_amount)} à amortir`}.
          <span className="text-xs text-slate-600">
            {' '}{p.plan_number > 1 && p.reason !== 'Mise en service' && `« ${p.reason} » `}{p.recorded_by_name}{p.decided_by_name && `, puis ${p.decided_by_name}`}{p.decision_note && ` : « ${p.decision_note} »`}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Movements({ assetId }: { assetId: string }) {
  const movements = useMovements(assetId)
  return (
    <Loaded query={movements}>
      {(rows) => (
        <ul className="space-y-1 text-sm">
          {rows.map((m) => (
            <li key={m.id}>
              <span className="font-medium">{formatDate(m.moved_on)}</span> : {[placeText(m.service_name, m.location), m.custodian && `responsable ${m.custodian}`, CONDITION_LABELS[m.condition].toLowerCase()].filter(Boolean).join(', ')}
              <span className="text-xs text-slate-600">{m.note && ` « ${m.note} »`}{m.created_by_name && ` (${m.created_by_name})`}</span>
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  )
}

/** Équipement principal et ses parties amorties à part. */
function Family({ asset: a }: { asset: Asset }) {
  const register = useRegister(a.facility_id)
  const parts = register.data?.filter((r) => r.parent_asset_number === a.asset_number) ?? []
  if (a.parent_asset_id) {
    const parent = register.data?.find((r) => r.asset_id === a.parent_asset_id)
    return <p className="text-sm">Partie de <Link className="text-(--mod) underline" to={`/immobilisations/biens/${a.parent_asset_id}`}>{parent ? `${parent.asset_number} ${parent.name}` : 'l’équipement principal'}</Link>.</p>
  }
  if (parts.length === 0) return null
  return (
    <Section id="parties" title="Ses parties">
      <ul className="space-y-1 text-sm">
        {parts.map((p) => <li key={p.asset_id}><Link className="text-(--mod) underline" to={`/immobilisations/biens/${p.asset_id}`}>{p.asset_number} {p.name}</Link>, {formatFcfa(p.cost)} <AssetStatusBadge status={p.status} /></li>)}
      </ul>
    </Section>
  )
}

/** Demandes de sortie refusées, retirées ou annulées. */
function PastDisposals({ rows }: { rows: Disposal[] }) {
  if (rows.length === 0) return null
  return (
    <Section id="sorties" title="Sorties abandonnées">
      <ul className="space-y-1 text-sm">
        {rows.map((d) => (
          <li key={d.id}>{d.disposal_number} : {DISPOSAL_LABELS[d.disposal_type].toLowerCase()} du {formatDate(d.disposal_date)}, {DISPOSAL_STATUS[d.status].toLowerCase()} par {d.ended_by_name} : « {d.end_reason} »</li>
        ))}
      </ul>
    </Section>
  )
}

function Card({ asset: a, row, plans, disposals }: { asset: Asset; row: RegisterRow; plans: AssetPlan[]; disposals: Disposal[] }) {
  const pending = plans.find((p) => p.status === 'TO_VALIDATE')
  const current = currentPlan(plans)
  const revised = current !== undefined && planTitle(current) === 'Révision'
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-lg font-semibold">{a.name}</h2>
          <span className="text-sm">{a.asset_number}</span>
          <AssetStatusBadge status={a.status} />
          {a.condition !== 'WORKING' && <Badge tone="red">{CONDITION_LABELS[a.condition]}</Badge>}
        </div>
        {a.status === 'REFUSED' && a.decision_note && <Hint><p>Refusée par {a.decided_by_name} : « {a.decision_note} »</p></Hint>}
        {a.status === 'CANCELLED' && <Hint><p>Annulée par {a.cancelled_by_name}{a.cancelled_at && ` le ${formatFullDayTime(a.cancelled_at)}`} : « {a.cancel_reason} »</p></Hint>}
        <CancelledPurchases assetId={a.id} />
        {disposals.map((d) => (d.status === 'TO_VALIDATE' ? <DisposalRequest key={d.id} disposal={d} /> : d.status === 'CONFIRMED' ? <DisposalDone key={d.id} disposal={d} /> : null))}
        {pending && <PlanRequest key={pending.id} plan={pending} />}
        {/* Pas la version dans la clé : après un refus de la base, le message et le motif saisi restent. */}
        <Actions key={`${a.status}-${pending?.id}-${row.has_pending_disposal}`} asset={a} row={row} plans={plans} />
      </div>
      <dl className="grid max-w-4xl grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Fact label="Valeur d’achat">{formatFcfa(a.cost)}</Fact>
        <Fact label={row.booked_to ? `Amorti au ${formatDate(row.booked_to)}` : 'Amorti'}>{formatFcfa(row.accumulated)}</Fact>
        <Fact label="Valeur nette">{a.status === 'DISPOSED' ? 'Bien sorti' : formatFcfa(row.net_value)}</Fact>
        <Fact label={revised ? `Amortissement depuis le ${formatDate(current.from_date)}` : 'Amortissement'}>{revised ? planText(current.method, current.life_months) : planText(a.method, a.life_months)}</Fact>
        <Fact label="Date d’achat">{formatDate(a.acquisition_date)}</Fact>
        <Fact label="Mise en service">{a.in_service_date ? formatDate(a.in_service_date) : 'Pas encore'}</Fact>
        <Fact label="Valeur en fin de vie">{formatFcfa(current?.residual_value ?? a.residual_value)}</Fact>
        <Fact label="Financement">{FUNDING_LABELS[a.funding]}</Fact>
        <Fact label="Famille">{a.category_name}</Fact>
        <Fact label="Compte">{a.account_number} {a.account_name}</Fact>
        <Fact label="Fournisseur">{a.supplier_name}</Fact>
        <Fact label="Garantie jusqu’au">{formatDate(a.warranty_end)}</Fact>
        <Fact label="Marque et modèle">{[a.brand, a.model].filter(Boolean).join(' ')}</Fact>
        <Fact label="Numéro de série">{a.serial_number}</Fact>
        <Fact label="Code collé sur le bien">{a.tag}</Fact>
        <Fact label="État">{CONDITION_LABELS[a.condition]}</Fact>
        <Fact label="Service">{a.service_name}</Fact>
        <Fact label="Emplacement">{a.location}</Fact>
        <Fact label="Responsable">{a.custodian}</Fact>
        <Fact label="Fiche remplie par">{a.recorded_by_name} le {formatFullDayTime(a.recorded_at)}</Fact>
        {a.decided_at && a.status !== 'REFUSED' && <Fact label="Validée par">{a.decided_by_name} le {formatFullDayTime(a.decided_at)}</Fact>}
      </dl>
      {a.status === 'ACTIVE' && a.parent_asset_id === null && <p className="max-w-4xl text-sm text-slate-700">Un frais ou une rénovation de ce bien arrive après sa validation ? Faites une fiche pour cet achat, et choisissez ce bien dans « Partie d’un autre bien ? ».</p>}
      {a.notes && <p className="max-w-4xl text-sm">Remarques : {a.notes}</p>}
      <Family asset={a} />
      <Section id="amortissement" title="Tableau d’amortissement"><Schedule asset={a} booked={row.accumulated} /></Section>
      {plans.length > 1 && <Section id="plans" title="Changements de l’amortissement"><Plans plans={plans} /></Section>}
      <Section id="achats" title={a.sources.length > 1 ? 'Achats' : 'Achat'}>
        <ul className="space-y-1 text-sm">
          {a.sources.map((s) => (
            <li key={s.entry_line_id}><Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${s.entry_id}`}>{s.document_reference}</Link> du {formatDate(s.document_date)}, {s.description} : {formatFcfa(s.amount)}{s.amount !== s.line_amount && ` sur ${formatFcfa(s.line_amount)}`}{s.is_opening && ' (soldes de départ)'}</li>
          ))}
        </ul>
      </Section>
      <PastDisposals rows={disposals.filter((d) => d.status === 'REFUSED' || d.status === 'CANCELLED')} />
      <Section id="mouvements" title="Emplacements successifs"><Movements assetId={a.id} /></Section>
    </div>
  )
}

/** Fiche d'un bien : valeur, amortissement, emplacement, et ce que chacun peut en faire. */
export function AssetPage() {
  const { assetId = '' } = useParams()
  const asset = useAsset(assetId)
  const row = useRegisterRow(asset.data?.facility_id ?? '', assetId)
  const plans = usePlans(assetId)
  const disposals = useAssetDisposals(assetId)
  const failed = [asset, row, plans, disposals].find((q) => q.isError)
  const query = { data: asset.data && row.data && plans.data && disposals.data ? { asset: asset.data, row: row.data, plans: plans.data, disposals: disposals.data } : undefined, isError: failed !== undefined, error: failed?.error ?? null }
  return <AssetsPage title="fiche d’un bien"><Loaded query={query}>{(data) => <Card key={data.asset.id} {...data} />}</Loaded></AssetsPage>
}
