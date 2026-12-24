import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { CONDITION_LABELS, lifeText, METHOD_LABELS, options, STATUS_LABELS } from '../components/assetDisplay'
import { MoveManyForm } from '../components/MoveForm'
import { AssetsPage, AssetStatusBadge } from '../components/Parts'
import { useLastCounts, useRegister, useRequestAllInService, useRevisions } from '../hooks/useAssets'
import { BATCH_LIMIT, LIST_LIMIT } from '../services/assetService'
import type { LastCounts, RegisterRow, Revision } from '../types'

const names = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => v !== null))].sort((a, b) => a.localeCompare(b, 'fr')).map((v) => ({ value: v, label: v }))
const total = (rows: RegisterRow[], key: 'cost' | 'accumulated' | 'net_value') => rows.reduce((sum, a) => sum + a[key], 0)

function exportRegister(rows: RegisterRow[], revised: Map<string, Revision>) {
  saveCsv(`immobilisations-${todayIso()}`, [
    ['Numéro', (a) => a.asset_number], ['Bien', (a) => a.name], ['Code', (a) => a.tag], ['Famille', (a) => a.category_name], ['Compte', (a) => a.account_number],
    ['Service', (a) => a.service_name], ['Emplacement', (a) => a.location], ['État du bien', (a) => CONDITION_LABELS[a.condition]], ['Fournisseur', (a) => a.supplier_name],
    ['Partie de', (a) => a.parent_asset_number], ['Achat', (a) => formatDate(a.acquisition_date)], ['Mise en service', (a) => formatDate(a.in_service_date)],
    ['Mode de départ', (a) => METHOD_LABELS[a.method]], ['Durée de départ (mois)', (a) => a.life_months],
    ['Révisé le', (a) => formatDate(revised.get(a.asset_id)?.from_date ?? null)], ['Nouveau mode', (a) => (revised.has(a.asset_id) ? METHOD_LABELS[revised.get(a.asset_id)!.method] : null)], ['Nouvelle durée (mois)', (a) => revised.get(a.asset_id)?.life_months], ['Valeur d’achat', (a) => a.cost], ['Amortissements', (a) => a.accumulated],
    ['Valeur nette', (a) => (a.status === 'DISPOSED' ? null : a.net_value)], ['Amorti jusqu’au', (a) => formatDate(a.booked_to)], ['Fiche', (a) => STATUS_LABELS[a.status]],
  ], rows)
}

function InServiceManyForm({ assets, onDone }: { assets: RegisterRow[]; onDone: () => void }) {
  const [date, setDate] = useState(todayIso())
  const request = useRequestAllInService()
  const bought = assets.reduce((last, a) => (a.acquisition_date > last ? a.acquisition_date : last), '')
  const valid = date >= bought && date <= todayIso()
  return (
    <form noValidate aria-label="Mise en service de plusieurs biens" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (valid && !request.isPending) request.mutate({ ids: assets.map((a) => a.asset_id), date }, { onSuccess: onDone })
    }}>
      <p className="text-sm">Ces {assets.length} biens commencent à servir le même jour ? Leur amortissement partira de cette date, après validation du directeur financier.</p>
      <TextField label="Mis en service le" type="date" className="w-52" min={bought} max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      {!valid && <ErrorText>La date est entre le dernier achat ({formatDate(bought)}) et aujourd’hui.</ErrorText>}
      {request.isError && <ErrorText>{request.error.message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={!valid || request.isPending}>{request.isPending ? 'Envoi…' : 'Demander la mise en service'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Ce qu'on peut faire de plusieurs biens cochés. */
function Selection({ chosen, facilityId, onDone }: { chosen: RegisterRow[]; facilityId: string; onDone: () => void }) {
  const navigate = useNavigate()
  const canRecord = useCan('asset.record')
  const [form, setForm] = useState<'move' | 'service' | null>(null)
  const waiting = chosen.every((a) => a.in_service_date === null && !a.has_pending_plan && !a.has_pending_disposal)
  const tooMany = chosen.length > BATCH_LIMIT
  if (form === 'move') return <MoveManyForm assets={chosen.map((a) => ({ id: a.asset_id, updated_at: a.updated_at }))} facilityId={facilityId} onDone={onDone} />
  if (form === 'service' && waiting) return <InServiceManyForm assets={chosen} onDone={onDone} />
  return (
    <div role="group" aria-label="Biens choisis" className="flex flex-wrap items-center gap-3 rounded-sm border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
      <strong>{chosen.length} {chosen.length > 1 ? 'biens choisis' : 'bien choisi'}</strong>
      {canRecord && !tooMany && <Button variant="outline" onClick={() => setForm('move')}>Déplacer</Button>}
      {canRecord && !tooMany && waiting && <Button variant="outline" onClick={() => setForm('service')}>Mettre en service</Button>}
      <Button variant="outline" onClick={() => void navigate('/immobilisations/etiquettes', { state: { ids: chosen.map((a) => a.asset_id) } })}>Imprimer les étiquettes</Button>
      <button type="button" className="text-(--mod) underline" onClick={onDone}>Ne rien choisir</button>
      {canRecord && tooMany && <span>Pour déplacer ou mettre en service, choisissez {BATCH_LIMIT} biens au plus : filtrez par service ou par famille.</span>}
    </div>
  )
}

/** Année à inventorier : un comptage de janvier à mars vaut pour l'année d'avant, comme à la clôture. */
function countYear(): number {
  const today = todayIso()
  return Number(today.slice(0, 4)) - (today.slice(5, 7) < '04' ? 1 : 0)
}

/** Un logiciel (21) ne se compte pas ; un bien sorti ou à valider non plus. */
function isCountCase(a: RegisterRow, last: LastCounts[string] | undefined, kind: string) {
  if (a.status !== 'ACTIVE' || a.account_number.startsWith('21')) return false
  if (kind === 'missing') return last?.result === 'MISSING'
  return !last || last.count_date < `${countYear()}-04-01`
}

function Register({ rows, revised, facilityId }: { rows: RegisterRow[]; revised: Map<string, Revision>; facilityId: string }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('etat') ?? 'ACTIVE'
  const [category, setCategory] = useState('')
  const [service, setService] = useState('')
  const [condition, setCondition] = useState('')
  const [search, setSearch] = useState('')
  const [count, setCount] = useState('')
  const counts = useLastCounts(facilityId).data
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const words = fold(search).split(/\s+/).filter(Boolean)
  const shown = rows.filter((a) => (status === 'ALL' || a.status === status) && (!category || a.category_name === category) && (!service || a.service_name === service)
    && (!condition || a.condition === condition)
    && (!count || !counts || isCountCase(a, counts[a.asset_id], count))
    && words.every((w) => fold([a.asset_number, a.name, a.tag, a.location, a.supplier_name].join(' ')).includes(w)))
  // Seuls les biens validés et présents comptent dans la valeur du registre.
  const counted = shown.filter((a) => a.status === 'ACTIVE')
  // Un bien caché par les filtres ne compte plus parmi les biens choisis.
  const chosen = counted.filter((a) => marked.has(a.asset_id))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Chercher" type="search" className="w-48" value={search} placeholder="nom, numéro, code…" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Fiches" className="w-36" value={status === 'ALL' ? '' : status} placeholder="Toutes" onChange={(e) => setParams({ etat: e.target.value || 'ALL' }, { replace: true })}
          options={options(STATUS_LABELS).filter((o) => o.value !== 'CANCELLED')} />
        <SelectField label="Famille" className="w-40" value={category} placeholder="Toutes" options={names(rows.map((a) => a.category_name))} onChange={(e) => setCategory(e.target.value)} />
        <SelectField label="Service" className="w-36" value={service} placeholder="Tous" options={names(rows.map((a) => a.service_name))} onChange={(e) => setService(e.target.value)} />
        <SelectField label="État du bien" className="w-36" value={condition} placeholder="Tous" options={options(CONDITION_LABELS)} onChange={(e) => setCondition(e.target.value)} />
        <SelectField label="Inventaire" className="w-52" value={count} placeholder="Tous" options={[{ value: 'late', label: `Pas comptés pour ${countYear()}` }, { value: 'missing', label: 'Pas trouvés' }]} onChange={(e) => setCount(e.target.value)} />
        <Button variant="outline" disabled={shown.length === 0} onClick={() => exportRegister(shown, revised)}>Télécharger pour Excel (CSV)</Button>
      </div>
      {shown.length === 0 ? (
        <p className="text-slate-600">{rows.length === 0 ? 'Le registre est vide. Les biens y entrent depuis « À inscrire », une fois leur achat en comptabilité.' : 'Aucun bien pour ce choix.'}</p>
      ) : (
        <>
        {chosen.length > 0 && <Selection chosen={chosen} facilityId={facilityId} onDone={() => setMarked(new Set())} />}
        <table aria-label="Registre" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="w-7 py-2">{counted.length > 0 && <input type="checkbox" className="size-4 align-middle" aria-label="Choisir tous les biens affichés" checked={chosen.length === counted.length} onChange={(e) => setMarked(new Set(e.target.checked ? counted.map((a) => a.asset_id) : []))} />}</th>
              <th className="py-2 pr-3 font-medium">Bien</th>
              <th className="py-2 pr-3 font-medium">Famille</th>
              <th className="py-2 pr-3 font-medium">Où</th>
              <th className="py-2 pr-3 font-medium">En service</th>
              <th className="py-2 pr-3 font-medium">Durée</th>
              <th className="py-2 pr-3 text-right font-medium">Valeur d’achat</th>
              <th className="py-2 pr-3 text-right font-medium">Amorti</th>
              <th className="py-2 pr-3 text-right font-medium">Valeur nette</th>
              <th className="py-2 font-medium">Fiche</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.asset_id} className="border-b border-slate-100 align-top">
                <td className="py-1.5">
                  {a.status === 'ACTIVE' && (
                    <input type="checkbox" className="size-4" aria-label={`Choisir ${a.asset_number} ${a.name}`} checked={marked.has(a.asset_id)} onChange={(e) => setMarked((all) => {
                      const next = new Set(all)
                      if (e.target.checked) next.add(a.asset_id)
                      else next.delete(a.asset_id)
                      return next
                    })} />
                  )}
                </td>
                <td className="py-1.5 pr-3">
                  <Link className="font-medium text-(--mod) underline" to={`/immobilisations/biens/${a.asset_id}`}>{a.name}</Link>
                  <div className="text-xs text-slate-600">{[a.asset_number, a.tag, a.parent_asset_number && `partie de ${a.parent_asset_number}`].filter(Boolean).join(', ')}</div>
                </td>
                <td className="py-1.5 pr-3">{a.category_name}</td>
                <td className="py-1.5 pr-3">{a.service_name ?? '—'}{a.location && <div className="text-xs text-slate-600">{a.location}</div>}</td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{a.in_service_date ? formatDate(a.in_service_date) : 'pas encore'}</td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{a.method === 'NONE' ? 'sans' : lifeText(a.life_months)}{revised.has(a.asset_id) && <div className="text-xs text-slate-600">révisé : {lifeText(revised.get(a.asset_id)!.life_months)}<br />dès le {formatDate(revised.get(a.asset_id)!.from_date)}</div>}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(a.cost)}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(a.accumulated)}</td>
                <td className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">{a.status === 'DISPOSED' ? '—' : formatNumber(a.net_value)}</td>
                <td className="space-x-1 py-1.5">
                  <AssetStatusBadge status={a.status} />
                  {a.condition !== 'WORKING' && <Badge tone={a.condition === 'IDLE' ? 'slate' : 'red'}>{CONDITION_LABELS[a.condition]}</Badge>}
                  {(a.has_pending_plan || a.has_pending_disposal) && <Badge tone="amber">Demande en attente</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-2 pr-3" colSpan={6}>Total des biens au registre ({counted.length})</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'cost'))}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'accumulated'))}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'net_value'))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
        </>
      )}
      <p className="text-xs text-slate-600">Montants en FCFA. La valeur nette est la valeur d’achat moins les amortissements déjà calculés.</p>
      {rows.length >= LIST_LIMIT && <p className="text-xs text-amber-900">Seuls les {LIST_LIMIT} premiers biens ont été lus : les totaux sont incomplets.</p>}
    </div>
  )
}

/** Registre des immobilisations : tous les biens, leur valeur et ce qu'il en reste. */
export function RegisterPage() {
  const { user } = useAuth()
  const rows = useRegister(user?.facilityId ?? '')
  const revisions = useRevisions(user?.facilityId ?? '')
  // La dernière révision d'un bien l'emporte.
  const revised = new Map(revisions.data?.map((r) => [r.asset_id, r]))
  return <AssetsPage title="registre"><Loaded query={rows}>{(data) => <Register rows={data} revised={revised} facilityId={user?.facilityId ?? ''} />}</Loaded></AssetsPage>
}
