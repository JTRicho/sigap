import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { StorePage } from '../components/Parts'
import { PERIODS } from '../components/storeDisplay'
import { StoreRequestsTable } from '../components/StoreRequestsTable'
import { TransfersNotice } from '../components/TransfersNotice'
import { useRequests } from '../hooks/useStore'
import { LIST_LIMIT } from '../services/storeService'

type View = 'OPEN' | 'ENDED'

/** Ce que les services et la pharmacie demandent au magasin. */
export function StoreRequestsPage() {
  const { user } = useAuth()
  const [view, setView] = useState<View>('OPEN')
  const [days, setDays] = useState('30')
  const list = useRequests(user?.facilityId ?? '', view === 'OPEN', addDays(todayIso(), -Number(days || 30)))
  return (
    <StorePage title="demandes">
      <div className="space-y-4">
        <TransfersNotice facilityId={user?.facilityId ?? ''} />
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch<View> label="Demandes à afficher" value={view} onChange={setView}
            options={[{ value: 'OPEN', label: 'À servir' }, { value: 'ENDED', label: 'Terminées' }]} />
          {view === 'ENDED' && <SelectField label="Période" className="w-56" value={days} placeholder={null} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
        </div>
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : list.isError ? <ErrorText>{list.error.message}</ErrorText>
            : list.data.length === 0 ? <p className="text-slate-600">{view === 'OPEN' ? 'Aucune demande à servir.' : 'Aucune demande terminée sur cette période.'}</p>
              : <StoreRequestsTable requests={list.data} userId={user?.userId ?? ''} />}
        {(list.data?.length ?? 0) >= LIST_LIMIT && <p className="text-xs text-slate-600">Seules {LIST_LIMIT} demandes sont affichées.</p>}
      </div>
    </StorePage>
  )
}
