import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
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
import { CONDITION_LABELS, FUNDING_LABELS, METHOD_LABELS, planText, planTitle } from '../components/assetDisplay'
import { AssetsPage, AssetStatusBadge, Fact, Section } from '../components/Parts'
import { PlanRequest } from '../components/PlanRequest'
import { Schedule } from '../components/Schedule'
import { useAsset, useCancelAsset, useDecideAssets, useMovements, usePlans, useRegister, useRegisterRow, useRequestInService, useRequestRevision } from '../hooks/useAssets'
import type { Asset, AssetPlan, RegisterRow } from '../types'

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
      <p className="text-sm">{a.method === 'NONE' ? 'Ce bien ne s’amortit pas : la date est notée tout de suite.' : 'L’amortissement commence ce jour-là. Le directeur financier valide la date.'}</p>
      <TextField label="Mis en service le" type="date" className="w-52" min={a.acquisition_date} max={todayIso()} value={date} disabled={request.isPending} onChange={(e) => setDate(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={request.isPending}>{request.isPending ? 'Envoi…' : a.method === 'NONE' ? 'Noter la mise en service' : 'Demander la mise en service'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function RevisionForm({ asset: a, row, onDone }: { asset: Asset; row: RegisterRow; onDone: () => void }) {
  const [method, setMethod] = useState('LINEAR')
  const [life, setLife] = useState({ years: '', months: '' })
  const [residual, setResidual] = useState('')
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
      <p className="text-sm">Le bien durera plus ou moins longtemps que prévu ? Indiquez le temps qui reste, à partir d’aujourd’hui. Les mois déjà passés ne changent pas. Valeur nette : {formatFcfa(row.net_value)}.</p>
      <SelectField label="Mode" className="w-52" placeholder="Choisir" value={method} options={(['LINEAR', 'DECLINING'] as const).map((value) => ({ value, label: METHOD_LABELS[value] }))} onChange={(e) => setMethod(e.target.value)} />
      <div className="flex gap-2">
        <TextField label="Il reste (ans)" className="w-36" inputMode="numeric" value={life.years} onChange={(e) => setLife({ ...life, years: numberInput(e.target.value) })} />
        <TextField label="et mois" className="w-28" inputMode="numeric" value={life.months} onChange={(e) => setLife({ ...life, months: numberInput(e.target.value) })} />
        <TextField label="Valeur en fin de vie (FCFA)" className="w-56" inputMode="numeric" placeholder="0" value={residual} onChange={(e) => setResidual(numberInput(e.target.value))} />
      </div>
      <TextField label="Pourquoi ?" maxLength={300} placeholder="ex. appareil rénové, il servira 3 ans de plus" value={reason} onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={request.isPending}>{request.isPending ? 'Envoi…' : 'Demander la révision'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function Actions({ asset: a, row, plans }: { asset: Asset; row: RegisterRow; plans: AssetPlan[] }) {
  const { user } = useAuth()
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  const [form, setForm] = useState<'refuse' | 'cancel' | 'service' | 'revision' | null>(null)
  const decide = useDecideAssets()
  const cancel = useCancelAsset()
  const close = () => setForm(null)
  const decides = canValidate && canDecideAsset(a, user?.userId)
  const editor = user !== null && a.editors.includes(user.userId)
  const pending = row.has_pending_plan || row.has_pending_disposal
  const active = a.status === 'ACTIVE'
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
  if (form === 'service') return <InServiceForm asset={a} onDone={close} />
  if (form === 'revision') return <RevisionForm asset={a} row={row} onDone={close} />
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
        {canRecord && active && !pending && plans.some((p) => p.status === 'ACTIVE') && <Button variant="outline" onClick={() => setForm('revision')}>Changer la durée ou le mode</Button>}
        {canCancel && <Button variant="outline" onClick={() => setForm('cancel')}>Annuler la fiche</Button>}
      </div>
      {a.status === 'TO_VALIDATE' && !decides && <p className="text-sm text-slate-700">{canValidate && editor ? 'Vous avez rempli ou corrigé cette fiche : un autre responsable doit la valider.' : 'Elle attend le directeur financier.'}</p>}
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}

const PLAN_STATUS: Record<string, string> = { TO_VALIDATE: 'à valider', ACTIVE: 'validé', REFUSED: 'refusé', CANCELLED: 'retiré' }

function Plans({ plans }: { plans: AssetPlan[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {plans.map((p) => (
        <li key={p.id}>
          <span className="font-medium">{planTitle(p)}</span> ({PLAN_STATUS[p.status]}) : {planText(p.method, p.life_months)}{p.from_date && `, à partir du ${formatDate(p.from_date)}`}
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
              <span className="font-medium">{formatDate(m.moved_on)}</span> : {[m.service_name ?? 'service non précisé', m.location, m.custodian && `responsable ${m.custodian}`, CONDITION_LABELS[m.condition].toLowerCase()].filter(Boolean).join(', ')}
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

function Card({ asset: a, row, plans }: { asset: Asset; row: RegisterRow; plans: AssetPlan[] }) {
  const pending = plans.find((p) => p.status === 'TO_VALIDATE')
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
        {row.has_pending_disposal && <Hint><p>La sortie de ce bien attend le directeur financier.</p></Hint>}
        {pending && <PlanRequest key={pending.id} plan={pending} />}
        <Actions key={`${a.status}-${a.updated_at}-${pending?.id}`} asset={a} row={row} plans={plans} />
      </div>
      <dl className="grid max-w-4xl grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Fact label="Valeur d’achat">{formatFcfa(a.cost)}</Fact>
        <Fact label={row.booked_to ? `Amorti au ${formatDate(row.booked_to)}` : 'Amorti'}>{formatFcfa(row.accumulated)}</Fact>
        <Fact label="Valeur nette">{a.status === 'DISPOSED' ? 'Bien sorti' : formatFcfa(row.net_value)}</Fact>
        <Fact label="Amortissement de départ">{planText(a.method, a.life_months)}</Fact>
        <Fact label="Date d’achat">{formatDate(a.acquisition_date)}</Fact>
        <Fact label="Mise en service">{a.in_service_date ? formatDate(a.in_service_date) : 'Pas encore'}</Fact>
        <Fact label="Valeur en fin de vie">{formatFcfa(a.residual_value)}</Fact>
        <Fact label="Payé par">{FUNDING_LABELS[a.funding]}</Fact>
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
      {a.notes && <p className="max-w-4xl text-sm">Remarques : {a.notes}</p>}
      <Family asset={a} />
      <Section id="amortissement" title="Tableau d’amortissement"><Schedule asset={a} /></Section>
      {plans.length > 1 && <Section id="plans" title="Changements de l’amortissement"><Plans plans={plans} /></Section>}
      <Section id="achats" title={a.sources.length > 1 ? 'Achats' : 'Achat'}>
        <ul className="space-y-1 text-sm">
          {a.sources.map((s) => (
            <li key={s.entry_line_id}><Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${s.entry_id}`}>{s.document_reference}</Link> du {formatDate(s.document_date)}, {s.description} : {formatFcfa(s.amount)}{s.amount !== s.line_amount && ` sur ${formatFcfa(s.line_amount)}`}{s.is_opening && ' (soldes de départ)'}</li>
          ))}
        </ul>
      </Section>
      <Section id="mouvements" title="Où il a été"><Movements assetId={a.id} /></Section>
    </div>
  )
}

/** Fiche d'un bien : valeur, amortissement, emplacement, et ce que chacun peut en faire. */
export function AssetPage() {
  const { assetId = '' } = useParams()
  const { user } = useAuth()
  const asset = useAsset(assetId)
  const row = useRegisterRow(user?.facilityId ?? '', assetId)
  const plans = usePlans(assetId)
  const failed = [asset, row, plans].find((q) => q.isError)
  const query = { data: asset.data && row.data && plans.data ? { asset: asset.data, row: row.data, plans: plans.data } : undefined, isError: failed !== undefined, error: failed?.error ?? null }
  return <AssetsPage title="fiche d’un bien"><Loaded query={query}>{(data) => <Card {...data} />}</Loaded></AssetsPage>
}
