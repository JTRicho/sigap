import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { EmergenciesToCheck, StaysToCheck } from '@/modules/cash/components/StaysToCheck'
import { DifferenceText } from '../components/DifferenceText'
import { FinanceTabs } from '../components/FinanceTabs'
import { useSessions } from '../hooks/useFinance'
import type { SessionSummary } from '../types'

function SessionTable({ sessions, empty, userId, canValidate }: { sessions: SessionSummary[]; empty: string; userId: string; canValidate: boolean }) {
  if (sessions.length === 0) return <p className="text-slate-600">{empty}</p>
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-slate-200 text-slate-600">
        <tr>
          <th className="py-1.5 pr-3 font-medium">Caissier</th>
          <th className="py-1.5 pr-3 font-medium">Caisse</th>
          <th className="py-1.5 pr-3 font-medium">Ouverte</th>
          <th className="py-1.5 pr-3 font-medium">Clôturée</th>
          <th className="py-1.5 pr-3 font-medium">Écart</th>
          <th className="py-1.5 font-medium"><span className="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {sessions.map((s) => {
          // Une session qu'on a clôturée soi-même (ou la sienne) se valide par un autre responsable.
          const byOther = canValidate && s.status === 'CLOSED' && (s.closed_by === userId || s.cashier_id === userId)
          const verb = canValidate && s.status === 'CLOSED' && !byOther ? 'Contrôler' : 'Voir'
          return (
          <tr key={s.id}>
            <td className="py-1.5 pr-3">{s.cashier_name}</td>
            <td className="py-1.5 pr-3">{s.register_name}</td>
            <td className="py-1.5 pr-3">{formatDayTime(s.opened_at)}</td>
            <td className="py-1.5 pr-3">{s.closed_at ? formatDayTime(s.closed_at) : '—'}</td>
            <td className="py-1.5 pr-3">{s.status === 'OPEN' ? '—' : <DifferenceText value={s.cash_difference} />}</td>
            <td className="py-1.5 text-right">
              {byOther && (
                <span className="mr-2 text-xs text-slate-600">
                  {s.cashier_id === userId ? 'votre propre session' : 'clôturée par vous'} : un autre responsable valide
                </span>
              )}
              <Link
                to={`/finances/sessions/${s.id}`}
                className="font-medium text-(--mod) underline"
                aria-label={`${verb} la session de ${s.cashier_name} du ${formatDayTime(s.opened_at)}`}
              >
                {verb}
              </Link>
            </td>
          </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Sessions de caisse : à valider, ouvertes, validées récemment. */
export function SessionsPage() {
  const { user } = useAuth()
  const userId = user?.userId ?? ''
  const canValidate = useCan('cash.validate_session')
  const canSeeInvoices = useCan('billing.view')
  const { data, isPending, isError, error } = useSessions()
  const list = data ?? []
  const toValidate = list.filter((s) => s.status === 'CLOSED')
  const mine = !canValidate ? 0 : toValidate.filter((s) => s.closed_by !== userId && s.cashier_id !== userId).length
  const open = list.filter((s) => s.status === 'OPEN')
  const validated = list.filter((s) => s.status === 'VALIDATED')

  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : (
        <div className="space-y-6">
          {canSeeInvoices && user?.facilityId && <StaysToCheck facilityId={user.facilityId} />}
          {canSeeInvoices && user?.facilityId && <EmergenciesToCheck facilityId={user.facilityId} />}
          <section aria-labelledby="a-valider">
            <h2 id="a-valider" className="mb-2 font-semibold text-(--mod)">
              {canValidate ? 'Clôtures à valider' : 'Clôturées, en attente de validation'} {mine > 0 && <span className="ml-1 rounded-sm bg-(--mod) px-1.5 text-sm text-white">{mine}</span>}
            </h2>
            <SessionTable sessions={toValidate} userId={userId} canValidate={canValidate} empty="Aucune clôture en attente de contrôle." />
          </section>
          <section aria-labelledby="ouvertes">
            <h2 id="ouvertes" className="mb-2 font-semibold text-(--mod)">Sessions ouvertes</h2>
            <p className="mb-2 text-sm text-slate-600">Une facture ne peut être annulée que tant que sa session est ouverte.</p>
            <SessionTable sessions={open} userId={userId} canValidate={canValidate} empty="Aucune session ouverte." />
          </section>
          <section aria-labelledby="validees">
            <h2 id="validees" className="mb-2 font-semibold text-(--mod)">Validées (30 derniers jours)</h2>
            <SessionTable sessions={validated} userId={userId} canValidate={canValidate} empty="Aucune session validée récemment." />
          </section>
        </div>
      )}
    </ModulePage>
  )
}
