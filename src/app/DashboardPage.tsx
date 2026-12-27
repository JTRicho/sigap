import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { moduleColorVar, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'
import { MyConsultationsToday } from '@/modules/consultations/components/MyConsultationsToday'
import { DashboardPanel } from '@/modules/dashboard/components/DashboardPanel'
import { MyRequestsNews } from '@/modules/requests/components/MyRequestsNews'

/** Tableau de bord : les indicateurs du profil, puis une tuile par module accessible. */
export function DashboardPage() {
  const { user } = useAuth()
  const modules = visibleModules(user?.permissions ?? [], user?.roleCodes)
  // « Dr Mensah », mais « Awa ».
  const firstName = user?.displayName.match(/^(Dr |Pr )?\S+/)?.[0]

  return (
    <ModulePage color="queue" title="Tableau de bord" icon="grid">
      <h2 className="text-2xl font-light text-slate-800">Bonjour{firstName ? `, ${firstName}` : ''}</h2>
      <DashboardPanel facilityId={user?.facilityId ?? ''}
        afterTasks={user?.facilityId ? (
          <>
            <MyRequestsNews facilityId={user.facilityId} userId={user.userId} />
            {user.permissions.includes('consultation.create') && <MyConsultationsToday facilityId={user.facilityId} doctorId={user.userId} />}
          </>
        ) : undefined} />

      {modules.length === 0 ? (
        <p className="mt-8 rounded-md border border-dashed border-slate-300 p-6 text-slate-600">
          Aucun module ne vous est encore attribué. Contactez l'administrateur.
        </p>
      ) : (
        <section aria-labelledby="mes-modules" className="mt-6">
          <h3 id="mes-modules" className="mb-2 font-semibold text-(--mod)">Mes modules</h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
            {modules.map((m) => (
              <li key={m.key}>
                <Link
                  to={m.path}
                  style={{ backgroundColor: moduleColorVar(m.color) }}
                  className="flex h-full min-h-14 items-center gap-3 rounded-sm px-3 py-2 text-white shadow transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800"
                >
                  <Icon name={m.icon} className="size-6 shrink-0 opacity-95" />
                  <span className="text-sm leading-tight font-semibold">{m.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ModulePage>
  )
}
