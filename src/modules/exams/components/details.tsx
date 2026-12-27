import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatFullDayTime } from '@/core/format/dates'
import { ItemCard as ImagingItemCard } from '@/modules/imaging/components/ItemCard'
import { imagingOrderPath } from '@/modules/imaging/components/imagingPaths'
import { SeenPanel as ImagingSeenPanel } from '@/modules/imaging/components/SeenPanel'
import { useImagingOrder } from '@/modules/imaging/hooks/useImaging'
import { ItemCard as LabItemCard } from '@/modules/laboratory/components/ItemCard'
import { labOrderPath } from '@/modules/laboratory/components/labPaths'
import { SeenPanel as LabSeenPanel } from '@/modules/laboratory/components/SeenPanel'
import { useOrderDetail } from '@/modules/laboratory/hooks/useLab'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'

const BACK = '/examens'
/** Comme les listes : une valeur corrigée par le laboratoire remplace celle qui est ouverte. */
const REFRESH_MS = 60_000
const nothing = () => undefined

/** Une seule chose à la fois : attente, erreur, ou le résultat. */
function Waiting({ error }: { error: Error | null }) {
  return error ? <p role="alert" className="text-sm text-red-800">{error.message}</p> : <p className="text-sm text-slate-600">Chargement…</p>
}

function Origin({ patientId, consultationId, surgeryId, orderPath, clinicalInfo }: {
  patientId: string; consultationId: string | null; surgeryId: string | null; orderPath: string; clinicalInfo: string | null
}) {
  const link = 'text-(--mod) underline'
  return (
    <div className="space-y-1 text-sm">
      {clinicalInfo && <p className="whitespace-pre-line text-slate-700">Motif : {clinicalInfo}</p>}
      <p className="flex flex-wrap gap-x-5 gap-y-1">
        {consultationId && <Link to={`/consultations/${consultationId}`} className={`font-semibold ${link}`}>Ouvrir la consultation du patient</Link>}
        {surgeryId && <Link to={`/bloc/${surgeryId}`} className={link}>Ouvrir l’intervention</Link>}
        {!consultationId && !surgeryId && <span className="text-slate-600">Demandé hors consultation</span>}
        <Link to={`/patients/${patientId}`} className={link}>Dossier du patient</Link>
        <Link to={orderPath} className={link}>Demande complète et impression</Link>
      </p>
    </div>
  )
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return <div className="space-y-3"><p className="font-semibold">{title}</p>{children}</div>
}

/** Résultats de biologie d'une demande, avec « J'ai vu ». */
export function LabDetail({ orderId }: { orderId: string }) {
  const { data, error } = useOrderDetail(orderId, REFRESH_MS)
  const patient = usePatient(data?.order.patient_id ?? '')
  if (!data || !patient.data) return <Waiting error={error ?? patient.error} />
  const { order, items } = data
  const who = patient.data.patient
  const sampleTimes = new Map(data.samples.map((s) => [s.id, s.collected_at]))
  return (
    <Frame title={`${patientFullName(who)}, ${patientSexAge(who)} : demande ${order.order_number} du ${formatFullDayTime(order.requested_at)}`}>
      <Origin patientId={order.patient_id} consultationId={order.consultation_id} surgeryId={order.surgery_id} orderPath={labOrderPath(order.id, BACK)} clinicalInfo={order.clinical_info} />
      {error && <p role="alert" className="text-sm font-semibold text-red-800">Résultats non actualisés, ils ont peut-être changé : {error.message}</p>}
      <LabSeenPanel order={order} items={items} seenByName={data.seen_by_name} prescriberName={data.prescriber_name} />
      <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
        {items.map((i) => (
          <LabItemCard key={i.id} item={i} active={order.status !== 'CANCELLED'} collectedAt={i.sample_id ? (sampleTimes.get(i.sample_id) ?? null) : null}
            patient={{ name: patientFullName(who), number: who.patient_number, sexAge: patientSexAge(who), gender: who.gender, birthDate: who.birth_date, prescriberName: data.prescriber_name, callName: order.external_prescriber ?? data.prescriber_name ?? '' }} />
        ))}
      </ul>
    </Frame>
  )
}

/** Comptes rendus et images d'une demande de radiologie, avec « J'ai vu ». */
export function ImagingDetail({ orderId }: { orderId: string }) {
  const { data: order, error } = useImagingOrder(orderId, REFRESH_MS)
  const patient = usePatient(order?.patient_id ?? '')
  if (!order || !patient.data) return <Waiting error={error ?? patient.error} />
  const who = patient.data.patient
  return (
    <Frame title={`${patientFullName(who)}, ${patientSexAge(who)} : demande ${order.order_number} du ${formatFullDayTime(order.requested_at)}`}>
      <Origin patientId={order.patient_id} consultationId={order.consultation_id} surgeryId={order.surgery_id} orderPath={imagingOrderPath(order.id, BACK)} clinicalInfo={order.clinical_info} />
      {error && <p role="alert" className="text-sm font-semibold text-red-800">Demande non actualisée, elle a peut-être changé : {error.message}</p>}
      <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
        {order.items.map((i) => (
          <ImagingItemCard key={i.id} item={i} patientId={order.patient_id} facilityId={order.facility_id} clinicalInfo={order.clinical_info} onDirty={nothing}
            patientLine={`${patientFullName(who)}, ${who.patient_number}, ${patientSexAge(who)}`} payable={false} waitingReason="" active={order.status !== 'CANCELLED'} />
        ))}
      </ul>
      <ImagingSeenPanel key={order.id} order={order} />
    </Frame>
  )
}
