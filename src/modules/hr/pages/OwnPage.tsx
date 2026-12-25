import { useAuth } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ContractList } from '../components/ContractList'
import { IdentityFacts } from '../components/IdentityFacts'
import { HrPage, Section } from '../components/Parts'
import { PayslipList } from '../components/PayslipList'
import { Qualifications } from '../components/Qualifications'
import { useContracts, useDirectory, useOwnEmployee } from '../hooks/useHr'
import type { Employee } from '../types'

function OwnRecord({ employee: e }: { employee: Employee }) {
  const contracts = useContracts(e.id)
  const directory = useDirectory(e.facility_id)
  const me = directory.data?.find((d) => d.employee_id === e.id)
  return (
    <div className="space-y-6">
      <p>
        <strong className="text-lg">{e.first_name} {e.last_name}</strong>, matricule {e.employee_number}, dans le personnel depuis le {formatDate(e.hire_date)}.
        {me && ` ${[me.position_name, me.service_name, me.manager_name && `responsable : ${me.manager_name}`].filter(Boolean).join(', ')}.`}
      </p>
      <Section id="identite" title="Identité et coordonnées"><IdentityFacts employee={e} /></Section>
      <Section id="contrats" title="Mes contrats"><Loaded query={contracts}>{(rows) => <ContractList contracts={rows} />}</Loaded></Section>
      <PayslipList employeeId={e.id} title="Mes bulletins de paie" />
      <Qualifications employeeId={e.id} canManage={false} />
    </div>
  )
}

/** Le dossier de la personne connectée, en lecture seule. */
export function OwnPage() {
  const { user } = useAuth()
  const query = useOwnEmployee(user?.userId ?? '')
  return (
    <HrPage title="mon dossier">
      <div className="space-y-4">
        <Hint><p>Ce dossier est lu par vous, les ressources humaines et la direction ; le directeur financier en voit le poste, les contrats et les bulletins de paie. Une erreur ? Signalez-la aux ressources humaines, qui la corrigent.</p></Hint>
        <Loaded query={query}>
          {(employee) => (employee ? <OwnRecord employee={employee} /> : <p className="text-slate-600">Votre compte n’est pas encore relié à un dossier du personnel : demandez-le aux ressources humaines.</p>)}
        </Loaded>
      </div>
    </HrPage>
  )
}
