import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { PERIOD_LABELS, WARD_PERIODS, type PlanPeriod } from '../components/careDisplay'
import { CarePlanList } from '../components/CarePlanList'
import { Notice, StaleNotice } from '../components/Parts'
import { useCarePlan } from '../hooks/useCare'
import { useWardServices } from '../hooks/useHospitalization'

const LAST_SERVICE = 'sigap.plan-de-soins.service'
// Stockage fermé par le navigateur : on retombe simplement sur le premier service.
function readLast(): string | null {
  try { return localStorage.getItem(LAST_SERVICE) } catch { return null }
}
function saveLast(id: string) {
  try { localStorage.setItem(LAST_SERVICE, id) } catch { /* sans importance */ }
}

/** Plan de soins de tout un service : la liste de travail de l'infirmier. */
export function CarePlanPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const [params, setParams] = useSearchParams()
  const services = useWardServices(facilityId)
  // Sans choix dans l'adresse : le dernier service regardé sur ce poste, sinon le premier.
  const [last] = useState(readLast)
  const list = services.data ?? []
  const serviceId = params.get('service') ?? (list.find((s) => s.id === last) ?? list[0])?.id ?? ''
  const serviceName = list.find((s) => s.id === serviceId)?.name
  const period = (params.get('periode') ?? 'now') as PlanPeriod
  const known = WARD_PERIODS.includes(period) ? period : 'now'
  const plan = useCarePlan(facilityId, known, { serviceId: serviceId || undefined })
  const set = (key: string, value: string) => setParams((p) => { p.set(key, value); return p }, { replace: true })
  return (
    <ModulePage color="hospitalization" title={serviceName ? `Plan de soins : ${serviceName}` : 'Plan de soins'} icon="bed">
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <SelectField label="Service" className="w-72" value={serviceId} placeholder={services.isPending ? 'Chargement…' : '— choisir —'}
            options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => { set('service', e.target.value); saveLast(e.target.value) }} />
          <SelectField label="Période" className="w-80" value={known} placeholder="— choisir —"
            options={WARD_PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
            onChange={(e) => set('periode', e.target.value || 'now')} />
          <Link to="/hospitalisation" className="ml-auto pb-2 text-sm underline">Retour au tableau des lits</Link>
        </div>
        {services.isError && <Notice tone="error">{services.error.message}</Notice>}
        <StaleNotice query={plan} />
        {!serviceId ? !services.isPending && <p className="text-sm text-slate-600">Choisissez un service.</p>
          : plan.data ? <CarePlanList key={`${serviceId} ${known}`} rows={plan.data} facilityId={facilityId} serviceId={serviceId} serviceName={serviceName} showPatient />
            : plan.isError ? <Notice tone="error">{plan.error.message}</Notice> : <p className="text-sm text-slate-600">Chargement…</p>}
      </div>
    </ModulePage>
  )
}
