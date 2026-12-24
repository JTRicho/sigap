import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { CONDITION_LABELS, lifeText, METHOD_LABELS, options, STATUS_LABELS } from '../components/assetDisplay'
import { AssetsPage, AssetStatusBadge } from '../components/Parts'
import { useRegister, useRevisions } from '../hooks/useAssets'
import { LIST_LIMIT } from '../services/assetService'
import type { RegisterRow, Revision } from '../types'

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

function Register({ rows, revised }: { rows: RegisterRow[]; revised: Map<string, Revision> }) {
  const [params, setParams] = useSearchParams()
  const status = params.get('etat') ?? 'ACTIVE'
  const [category, setCategory] = useState('')
  const [service, setService] = useState('')
  const [condition, setCondition] = useState('')
  const [search, setSearch] = useState('')
  const words = fold(search).split(/\s+/).filter(Boolean)
  const shown = rows.filter((a) => (status === 'ALL' || a.status === status) && (!category || a.category_name === category) && (!service || a.service_name === service)
    && (!condition || a.condition === condition)
    && words.every((w) => fold([a.asset_number, a.name, a.tag, a.location, a.supplier_name].join(' ')).includes(w)))
  // Seuls les biens validés et présents comptent dans la valeur du registre.
  const counted = shown.filter((a) => a.status === 'ACTIVE')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Chercher" type="search" className="w-48" value={search} placeholder="nom, numéro, code…" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Fiches" className="w-36" value={status === 'ALL' ? '' : status} placeholder="Toutes" onChange={(e) => setParams({ etat: e.target.value || 'ALL' }, { replace: true })}
          options={options(STATUS_LABELS).filter((o) => o.value !== 'CANCELLED')} />
        <SelectField label="Famille" className="w-40" value={category} placeholder="Toutes" options={names(rows.map((a) => a.category_name))} onChange={(e) => setCategory(e.target.value)} />
        <SelectField label="Service" className="w-36" value={service} placeholder="Tous" options={names(rows.map((a) => a.service_name))} onChange={(e) => setService(e.target.value)} />
        <SelectField label="État du bien" className="w-36" value={condition} placeholder="Tous" options={options(CONDITION_LABELS)} onChange={(e) => setCondition(e.target.value)} />
        <Button variant="outline" disabled={shown.length === 0} onClick={() => exportRegister(shown, revised)}>Télécharger pour Excel (CSV)</Button>
      </div>
      {shown.length === 0 ? (
        <p className="text-slate-600">{rows.length === 0 ? 'Le registre est vide. Les biens y entrent depuis « À inscrire », une fois leur achat en comptabilité.' : 'Aucun bien pour ce choix.'}</p>
      ) : (
        <table aria-label="Registre" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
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
              <td className="py-2 pr-3" colSpan={5}>Total des biens au registre ({counted.length})</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'cost'))}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'accumulated'))}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatNumber(total(counted, 'net_value'))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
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
  return <AssetsPage title="registre"><Loaded query={rows}>{(data) => <Register rows={data} revised={revised} />}</Loaded></AssetsPage>
}
