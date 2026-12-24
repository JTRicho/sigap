import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { INVENTORY_STATUS } from '../components/assetDisplay'
import { AssetsPage } from '../components/Parts'
import { useInventories, useServices, useStartInventory } from '../hooks/useAssets'
import type { InventoryRow, InventoryStatus } from '../types'

const NO_SERVICE = 'none'
const TONES = { OPEN: 'amber', SUBMITTED: 'amber', CLOSED: 'green', CANCELLED: 'slate' } as const

export function InventoryStatusBadge({ status }: { status: InventoryStatus }) {
  return <Badge tone={TONES[status]}>{INVENTORY_STATUS[status]}</Badge>
}

function StartForm({ facilityId }: { facilityId: string }) {
  const navigate = useNavigate()
  const [date, setDate] = useState(todayIso())
  const [serviceId, setServiceId] = useState('')
  const services = useServices(facilityId)
  const start = useStartInventory()
  return (
    <form noValidate aria-label="Nouvel inventaire" className="max-w-3xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      // mutateAsync : ce formulaire disparaît dès que la liste se relit, avant l'ouverture de l'inventaire.
      if (!start.isPending) start.mutateAsync({ facilityId, date, serviceId: serviceId === NO_SERVICE ? '' : serviceId, unassigned: serviceId === NO_SERVICE }).then((id) => navigate(`/immobilisations/inventaires/${id}`), () => undefined)
    }}>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Date de l’inventaire" type="date" className="w-44" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <SelectField label="Où ?" className="w-64" placeholder="Toute la clinique" value={serviceId} options={[...(services.data ?? []).map((s) => ({ value: s.id, label: s.name })), { value: NO_SERVICE, label: 'Biens sans service' }]} onChange={(e) => setServiceId(e.target.value)} />
        <Button type="submit" variant="module" disabled={start.isPending}>{start.isPending ? 'Préparation…' : 'Commencer un inventaire'}</Button>
      </div>
      {start.isError && <ErrorText>{start.error.message}</ErrorText>}
    </form>
  )
}

function Inventories({ rows, facilityId }: { rows: InventoryRow[]; facilityId: string }) {
  const canRecord = useCan('asset.record')
  const running = rows.some((i) => i.status === 'OPEN')
  return (
    <div className="space-y-4">
      {canRecord && !running && <StartForm facilityId={facilityId} />}
      {rows.length === 0 ? <p className="text-slate-600">Aucun inventaire pour l’instant.</p> : (
        <table aria-label="Inventaires" className="w-full max-w-5xl text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Inventaire</th>
              <th className="py-2 pr-3 font-medium">Date</th>
              <th className="py-2 pr-3 font-medium">Où</th>
              <th className="py-2 pr-3 text-right font-medium">Comptés</th>
              <th className="py-2 pr-3 text-right font-medium">Pas trouvés</th>
              <th className="py-2 pr-3 text-right font-medium">Changements</th>
              <th className="py-2 pr-3 text-right font-medium">Sans fiche</th>
              <th className="py-2 font-medium">État</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.inventory_id} className="border-b border-slate-100">
                <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/immobilisations/inventaires/${i.inventory_id}`}>{i.inventory_number}</Link></td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(i.count_date)}</td>
                <td className="py-1.5 pr-3">{i.service_name ?? 'Toute la clinique'}</td>
                <td className="py-1.5 pr-3 text-right">{i.counted} sur {i.total}</td>
                <td className="py-1.5 pr-3 text-right">{i.missing || ''}</td>
                <td className="py-1.5 pr-3 text-right">{i.changed || ''}</td>
                <td className="py-1.5 pr-3 text-right">{i.extras || ''}</td>
                <td className="py-1.5"><InventoryStatusBadge status={i.status} />{i.decided_by_name && <span className="ml-2 text-xs text-slate-600">par {i.decided_by_name}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** Inventaires physiques : retrouver chaque bien du registre, au moins une fois par an. */
export function InventoriesPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const rows = useInventories(facilityId)
  return (
    <AssetsPage title="inventaires">
      <div className="space-y-4">
        <Hint><p>Une fois par an au moins, on vérifie sur place que chaque bien du registre existe encore, où il est et dans quel état. Le comptable note ce qui est vu, le directeur financier valide : les fiches des biens vus ailleurs se corrigent alors toutes seules. Les logiciels ne se comptent pas. Vous pouvez compter toute la clinique, ou un service après l’autre, sans attendre que le précédent soit validé. Un comptage fait de janvier à mars vaut pour l’année qui vient de finir.</p></Hint>
        <Loaded query={rows}>{(data) => <Inventories rows={data} facilityId={facilityId} />}</Loaded>
      </div>
    </AssetsPage>
  )
}
