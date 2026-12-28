import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { AdviceForm } from '../components/AdviceForm'
import { Badge, ErrorText, RequestStatusBadge, ViewSwitch } from '../components/Parts'
import { PurchasingNav } from '../components/PurchasingNav'
import { addDays } from '../components/purchasingChecks'
import { formatNumber } from '../components/purchasingDisplay'
import { useMedicalAdvice } from '../hooks/usePurchasing'
import type { MedicalAdvice, MedicalAdviceItem } from '../types'

const GIVEN_DAYS = 90

/** Ce qui reste, comparé au seuil ; rien si l'article n'est pas tenu là. */
function stockText(available: number | null, level: number | null, levelName: string, unit: string | null): string {
  if (available === null) return 'pas tenu en stock'
  return `${unit ? formatQty(available, unit) : formatNumber(available)}${level ? ` (${levelName} : ${formatNumber(level)})` : ''}`
}

function Items({ items }: { items: MedicalAdviceItem[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-1 pr-3 font-medium">Article</th>
          <th className="py-1 pr-3 font-medium">Quantité demandée</th>
          <th className="py-1 pr-3 font-medium">En stock au magasin</th>
          <th className="py-1 font-medium">En stock à la pharmacie</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i, n) => (
          <tr key={n} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">{i.description}{i.notes && <div className="text-xs text-slate-600">{i.notes}</div>}</td>
            <td className="py-1.5 pr-3">
              {formatNumber(i.quantity)} × {i.unit_label}
              {i.units_per_unit > 1 && <div className="text-xs text-slate-600">soit {formatNumber(i.quantity * i.units_per_unit)} × {i.stock_unit ?? 'unité'}</div>}
            </td>
            <td className="py-1.5 pr-3">{stockText(i.store_available, i.critical_level, 'seuil critique', i.stock_unit)}</td>
            <td className="py-1.5">{stockText(i.pharmacy_available, i.pharmacy_minimum, 'minimum', i.stock_unit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const OPINIONS: Record<string, { tone: 'green' | 'red' | 'amber'; label: string }> = {
  APPROVED: { tone: 'green', label: 'Avis favorable' },
  UNFAVORABLE: { tone: 'red', label: 'Avis défavorable' },
  CHANGES_REQUESTED: { tone: 'amber', label: 'Renvoyée au demandeur' },
}

function Request({ r }: { r: MedicalAdvice }) {
  const opinion = r.opinion ? OPINIONS[r.opinion] : undefined
  return (
    <li>
      <article aria-label={`Demande ${r.request_number}`} className="space-y-3 rounded-sm border border-slate-300 p-4">
        <div className="space-y-1 text-sm">
          <h2 className="font-semibold text-(--mod)">
            {r.request_number} {r.priority === 'URGENT' && <Badge tone="red">Urgent</Badge>} {opinion && <RequestStatusBadge status={r.status} />}
          </h2>
          <p>{r.reason}</p>
          <p className="text-xs text-slate-600">
            Demandée par {r.requested_by_name}, {formatDayTime(r.requested_at)}{r.service_name && `, pour ${r.service_name}`}
            {r.needed_by && `, souhaitée pour le ${formatDate(r.needed_by)}`}
          </p>
        </div>
        <Items items={r.items} />
        {opinion && r.advised_at ? (
          <p className="text-sm">
            <Badge tone={opinion.tone}>{opinion.label}</Badge> par {r.advised_by_name ?? '—'} le {formatDayTime(r.advised_at)}
            <span className="block text-slate-700">« {r.opinion_reason} »</span>
          </p>
        ) : r.can_advise ? (
          <AdviceForm requestId={r.request_id} requestNumber={r.request_number} round={r.content_round} />
        ) : <p className="text-sm text-slate-700">Vous avez participé à cette demande : un autre médecin-chef doit donner son avis.</p>}
      </article>
    </li>
  )
}

function List({ facilityId, pending }: { facilityId: string; pending: boolean }) {
  const list = useMedicalAdvice(facilityId, pending, addDays(todayIso(), -GIVEN_DAYS))
  if (list.isPending) return <p className="text-slate-600">Chargement…</p>
  return (
    <div className="space-y-4">
      {/* Une relecture qui échoue ne retire pas la liste : un avis en cours de saisie serait perdu. */}
      {list.isError && <ErrorText>{list.error.message}</ErrorText>}
      {list.data?.length === 0 && <p className="text-slate-600">{pending ? 'Aucune demande n’attend votre avis.' : 'Aucun avis donné sur cette période.'}</p>}
      {list.data && list.data.length > 0 && <ul className="space-y-4">{list.data.map((r) => <Request key={r.request_id} r={r} />)}</ul>}
    </div>
  )
}

/** Avis du médecin-chef sur les achats d'articles médicaux : les besoins et les stocks, sans les montants. */
export function MedicalAdvicePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canView = useCan('purchasing.view')
  const [view, setView] = useState<'PENDING' | 'GIVEN'>('PENDING')
  return (
    <ModulePage color="purchasing" icon="cart" title="Achats médicaux : votre avis">
      {canView && <PurchasingNav />}
      <div className="max-w-5xl space-y-4">
        <p className="text-sm text-slate-700">
          Médicaments, consommables et équipements médicaux que la clinique veut acheter. Votre avis motivé est transmis au directeur, qui approuve l’achat.
        </p>
        <div className="flex">
          <ViewSwitch label="Avis à afficher" value={view} onChange={setView}
            options={[{ value: 'PENDING', label: 'À donner' }, { value: 'GIVEN', label: `Donnés ces ${GIVEN_DAYS} derniers jours` }]} />
        </div>
        {/* Caché et non retiré : consulter les avis donnés ne perd pas celui qu'on écrit. */}
        <div hidden={view !== 'PENDING'}><List facilityId={facilityId} pending /></div>
        {view === 'GIVEN' && <List facilityId={facilityId} pending={false} />}
      </div>
    </ModulePage>
  )
}
