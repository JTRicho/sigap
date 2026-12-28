import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { UrgentBadge } from '@/modules/pharmacy/components/Parts'
import type { StoreRequest } from '../types'
import { StoreRequestBadge } from './Parts'
import { forWhom } from './storeDisplay'

const TH = 'py-2 pr-3 font-medium'
const TD = 'py-1.5 pr-3'

/** Demandes au magasin ; le demandeur est nommé quand ce n'est pas la personne connectée. */
export function StoreRequestsTable({ requests, userId }: { requests: StoreRequest[]; userId: string }) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead><tr className="border-b border-slate-200 text-slate-600">
        <th className={TH}>N°</th><th className={TH}>Demandée</th><th className={TH}>Pour</th><th className={TH}>Motif</th><th className={TH}>État</th>
      </tr></thead>
      <tbody>
        {requests.map((r) => (
          <tr key={r.id} className="border-b border-slate-100 align-top">
            <td className={TD}>
              <Link className="font-medium text-(--mod) underline" to={`/magasin/demandes/${r.id}`}>{r.request_number}</Link>
              {r.priority === 'URGENT' && <> <UrgentBadge /></>}
            </td>
            <td className={TD}>
              {formatDayTime(r.requested_at)}
              {r.requested_by !== userId && <div className="text-xs text-slate-600">{r.requested_by_name}</div>}
            </td>
            <td className={TD}>{forWhom(r)}</td>
            <td className={TD}>{r.reason}<div className="text-xs text-slate-600">{r.item_count} article{r.item_count > 1 ? 's' : ''}</div></td>
            <td className={TD}><StoreRequestBadge status={r.status} inTransit={r.in_transit} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
