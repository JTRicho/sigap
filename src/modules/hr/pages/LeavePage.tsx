import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { ViewSwitch } from '@/modules/purchasing/components/Parts'
import { Balances } from '../components/Balances'
import { daysText } from '../components/leaveDisplay'
import { LeaveForm } from '../components/LeaveForm'
import { LeaveList } from '../components/LeaveList'
import { HrPage, Section } from '../components/Parts'
import { useOwnEmployee } from '../hooks/useHr'
import { useBalances, useLeaves } from '../hooks/useLeave'
import { useTeam } from '../hooks/useSchedule'

/** Un an en arrière, un an en avant. */
const period = () => ({ from: addDays(todayIso(), -365), to: addDays(todayIso(), 370) })

function OwnLeaves({ facilityId }: { facilityId: string }) {
  const [asking, setAsking] = useState(false)
  const balances = useBalances(facilityId, true)
  const query = useLeaves(facilityId, period(), true)
  const mine = balances.data?.[0]
  return (
    <div className="space-y-3">
      {mine && <p>{mine.balance === null ? 'Votre solde de congé annuel n’est pas encore relevé : demandez-le aux ressources humaines.' : <>Il vous reste <strong className="text-lg">{daysText(mine.balance)}</strong> de congé annuel, une fois retirés les congés déjà acceptés.</>}</p>}
      {asking ? <LeaveForm team={null} onDone={() => setAsking(false)} /> : <Button variant="module" onClick={() => setAsking(true)}>Demander un congé</Button>}
      <Loaded query={query}>{(rows) => <LeaveList label="Mes congés et absences" leaves={rows} empty="Aucune demande pour l’instant." />}</Loaded>
    </div>
  )
}

type View = 'ANSWER' | 'COMING' | 'ALL'
const VIEWS: { value: View; label: string }[] = [{ value: 'ANSWER', label: 'À répondre' }, { value: 'COMING', label: 'En cours et à venir' }, { value: 'ALL', label: 'Tout' }]

function TeamLeaves({ facilityId }: { facilityId: string }) {
  const [view, setView] = useState<View>('ANSWER')
  const [noting, setNoting] = useState(false)
  const team = useTeam(facilityId)
  const query = useLeaves(facilityId, period(), false)
  const today = todayIso()
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitch label="Demandes affichées" value={view} options={VIEWS} onChange={setView} />
          {(team.data?.length ?? 0) > 0 && !noting && <Button variant="outline" onClick={() => setNoting(true)}>Noter une absence</Button>}
        </div>
        {noting && <LeaveForm team={team.data ?? []} onDone={() => setNoting(false)} />}
        <Loaded query={query}>
          {(all) => {
            const rows = all.filter((l) => view === 'ALL' || (view === 'ANSWER' ? l.can_answer : l.status === 'APPROVED' && l.end_date >= today))
            return <LeaveList label="Congés de l’équipe" leaves={rows} empty={view === 'ANSWER' ? 'Aucune demande n’attend votre réponse.' : 'Aucune absence.'} />
          }}
        </Loaded>
      </div>
      <Balances facilityId={facilityId} />
    </div>
  )
}

/** Congés et absences : les siens, puis ceux de l'équipe pour un responsable, les RH et la direction. */
export function LeavePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canView = useCan('hr.view')
  const own = useOwnEmployee(user?.userId ?? '')
  const team = useTeam(facilityId)
  return (
    <HrPage title="congés">
      <div className="space-y-6">
        <Hint><p>Une demande va d’abord au responsable direct, puis aux ressources humaines, qui décident. Une fois le congé accepté, la personne quitte le planning ces jours-là. Les collègues voient seulement qu’elle est absente.</p></Hint>
        {(canView || (team.data?.length ?? 0) > 0) && <Section id="equipe" title="Demandes du personnel"><TeamLeaves facilityId={facilityId} /></Section>}
        <Section id="moi" title="Mes congés">
          <Loaded query={own}>{(me) => (me ? <OwnLeaves facilityId={me.facility_id} /> : <p className="text-slate-600">Votre compte n’est pas encore relié à un dossier du personnel : demandez-le aux ressources humaines.</p>)}</Loaded>
        </Section>
      </div>
    </HrPage>
  )
}
