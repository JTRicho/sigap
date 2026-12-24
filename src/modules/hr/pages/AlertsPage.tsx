import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/purchasing/components/Parts'
import { alertText, isUrgent } from '../components/hrDisplay'
import { HrPage } from '../components/Parts'
import { useAlerts } from '../hooks/useHr'

/** Ce qui demande une action des ressources humaines, le plus pressé d'abord. */
export function AlertsPage() {
  const { user } = useAuth()
  const query = useAlerts(user?.facilityId ?? '')
  return (
    <HrPage title="à faire">
      <Loaded query={query}>
        {(rows) => {
          if (rows.length === 0) return <p className="text-slate-600">Rien à faire : contrats, diplômes et dossiers sont à jour.</p>
          const sorted = [...rows.filter((a) => isUrgent(a.code)), ...rows.filter((a) => !isUrgent(a.code))]
          return (
            <ul aria-label="À faire" className="max-w-4xl text-sm">
              {sorted.map((a) => {
                const { text, todo } = alertText(a)
                return (
                  <li key={`${a.code}-${a.employee_id}-${a.detail}`} className="border-b border-slate-200 py-2">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <Link className="font-semibold text-(--mod) underline" to={`/personnel/dossiers/${a.employee_id}`}>{a.employee_name}</Link>
                      <span>{text}.</span>{isUrgent(a.code) && <Badge tone="red">Pressé</Badge>}
                    </p>
                    <p className="text-slate-700">{todo}</p>
                  </li>
                )
              })}
            </ul>
          )
        }}
      </Loaded>
    </HrPage>
  )
}
