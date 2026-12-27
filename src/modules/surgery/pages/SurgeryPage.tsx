import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { visibleModules } from '@/core/navigation/modules'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { AssessmentSection } from '../components/AssessmentSection'
import { AnesthesiaRecordSection, OperativeReportSection } from '../components/DocumentsSection'
import { AbortPanel, ChecklistPanel, DeathCorrectionPanel, StartPanel, TimesPanel } from '../components/IntraOpSection'
import { Field, Notice, Section, StatusBadge, UrgencyBadge } from '../components/Parts'
import { ScheduleForm } from '../components/ScheduleForm'
import { formatDuration, TEAM_ROLE_LABELS, URGENCY_LABELS } from '../components/surgeryDisplay'
import { useCancelSurgery, useSurgery, useSurgeryBilling } from '../hooks/useSurgery'
import type { SurgeryDetail, SurgeryStatus, TeamRole, Urgency } from '../types'
import { ImagingOrdersCard } from '@/modules/imaging/components/ImagingOrdersCard'
import { LabOrdersCard } from '@/modules/laboratory/components/LabOrdersCard'
import { PatientHospitalizationsCard } from '@/modules/hospitalization/components/PatientHospitalizationsCard'
import { PharmacyRequestsCard } from '@/modules/pharmacy/components/PharmacyRequestsCard'

function CancelForm({ surgeryId }: { surgeryId: string }) {
  const cancel = useCancelSurgery(surgeryId)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Annuler l’intervention…</Button>
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      inFlight.current = true
      cancel.mutateAsync(reason).then(() => setOpen(false), () => undefined).finally(() => { inFlight.current = false })
    }}>
      <TextField className="min-w-72 flex-1" label="Motif de l’annulation" maxLength={200} value={reason}
        onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" variant="module" disabled={cancel.isPending || reason.trim() === ''}>Confirmer l’annulation</Button>
      <Button variant="outline" onClick={() => setOpen(false)}>Retour</Button>
      {cancel.error && <p role="alert" className="w-full text-sm text-red-800">{cancel.error.message}</p>}
    </form>
  )
}

function BillingField({ surgeryId, status }: { surgeryId: string; status: SurgeryStatus }) {
  const billing = useSurgeryBilling(surgeryId)
  const b = billing.data
  const value = billing.isPending
    ? 'Chargement…'
    : billing.isError
      ? 'État indisponible'
      : b?.status === 'PAID'
        ? `Réglé (facture ${b.invoice_number ?? ''})`
        : b?.status === 'DUE'
          ? `Facturé (${b.invoice_number ?? ''}), pas encore réglé`
          : status === 'REQUESTED'
            ? 'Sera facturé à la caisse une fois l’intervention programmée'
            : status === 'CANCELLED'
              ? 'Non facturé'
              : 'Pas encore facturé : la caisse le voit dans « Forfaits du bloc à facturer »'
  const warn = status === 'CANCELLED' && (b?.status === 'PAID' || b?.status === 'DUE')
  return (
    <div className="sm:col-span-3">
      <Field label="Forfait" value={value} />
      {warn && (
        <p className="mt-1 text-sm text-amber-900">
          {b?.status === 'PAID'
            ? 'Intervention annulée mais forfait déjà payé : voyez le remboursement avec le directeur financier.'
            : 'Intervention annulée mais forfait facturé : demandez au directeur financier d’annuler la facture.'}
        </p>
      )}
    </div>
  )
}

function Summary({ detail }: { detail: SurgeryDetail }) {
  const s = detail.surgery
  return (
    <dl className="grid gap-3 rounded-sm border border-slate-200 p-4 sm:grid-cols-3">
      <Field label="Intervention" value={<>{detail.procedure?.name} <UrgencyBadge urgency={s.urgency as Urgency} /></>} />
      <Field label="Degré d’urgence" value={URGENCY_LABELS[s.urgency as Urgency]} />
      <Field label="Demandée" value={`${formatDayTime(s.requested_at)} par ${detail.requesterName ?? '—'}`} />
      <div className="sm:col-span-3"><Field label="Indication" value={s.indication} /></div>
      {s.request_notes && <div className="sm:col-span-3"><Field label="Remarques" value={s.request_notes} /></div>}
      {s.planned_start_at && (
        <>
          <Field label="Salle" value={detail.roomName} />
          <Field label="Début prévu" value={`${formatDayTime(s.planned_start_at)} (${formatDuration(s.planned_duration_minutes)})`} />
          <Field label="Équipe" value={detail.team.map((m) => `${m.name} (${TEAM_ROLE_LABELS[m.team_role as TeamRole].toLowerCase()})`).join(', ')} />
        </>
      )}
      {s.status === 'CANCELLED' && (
        <div className="sm:col-span-3">
          <Field label="Annulée" value={`${formatDayTime(s.cancelled_at ?? '')} par ${detail.cancelledByName ?? '—'} : ${s.cancel_reason ?? ''}`} />
        </div>
      )}
      <BillingField surgeryId={s.id} status={s.status as SurgeryStatus} />
    </dl>
  )
}

/** Une intervention : ce que chacun peut faire dépend de son rôle et de l'étape. */
export function SurgeryPage() {
  const { surgeryId = '' } = useParams()
  const { user } = useAuth()
  // Qui n'a pas le bouton « Bloc » vient du dossier du patient : il y retourne.
  const inTheatre = visibleModules(user?.permissions ?? [], user?.roleCodes).some((m) => m.key === 'surgery')
  const canSchedule = useCan('surgery.schedule')
  const canRequest = useCan('surgery.request')
  const canPerform = useCan('surgery.perform')
  const canSignReport = useCan('surgery.sign')
  const canAssess = useCan('anesthesia.assess')
  const canAnesthesia = useCan('anesthesia.record')
  const canViewAnesthesia = useCan('anesthesia.view')
  const { data, isPending, isError, error, refetch } = useSurgery(surgeryId)
  const [reloads, setReloads] = useState(0)
  const reload = () => void refetch().then((r) => { if (r.isSuccess) setReloads((n) => n + 1) })

  const s = data?.surgery
  const me = user?.userId
  const inTeam = !!data && data.team.some((m) => m.user_id === me)
  const isSurgeon = !!s && s.surgeon_id === me
  const isAnesthetist = !!s && s.anesthetist_id === me
  const actor = canPerform && inTeam
  const beforeStart = s?.status === 'REQUESTED' || s?.status === 'SCHEDULED'
  const canCancel = beforeStart && (canSchedule || (s?.status === 'REQUESTED' && s.requested_by === me && canRequest))

  return (
    <ModulePage color="surgery" title={s ? `Intervention ${s.surgery_number}` : 'Intervention'} icon="scalpel">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !s ? (
        <p className="text-slate-700">Cette intervention est introuvable.</p>
      ) : (
        <div className="max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {data.patient && (
              <h2 className="text-2xl font-light text-(--mod)">
                <Link to={`/patients/${data.patient.id}`} className="hover:underline">
                  {data.patient.last_name} {data.patient.first_name}
                </Link>
              </h2>
            )}
            <StatusBadge status={s.status as SurgeryStatus} />
            {inTheatre || !data.patient
              ? <Link to="/bloc" className="ml-auto text-sm underline">Retour au bloc</Link>
              : <Link to={`/patients/${data.patient.id}`} className="ml-auto text-sm underline">Retour au dossier du patient</Link>}
          </div>
          {data.patient && <p className="-mt-3 font-mono text-sm text-slate-700">{data.patient.patient_number}</p>}
          <Summary detail={data} />
          {data.patient && (
            <LabOrdersCard patientId={data.patient.id} deceased={data.patient.status === 'DECEASED'}
              origin={{ surgeryId: s.id }} canRequestHere={s.status !== 'CANCELLED'} filter={(o) => o.surgery_id === s.id}
              title="Examens pour cette intervention" />
          )}
          {data.patient && (
            <ImagingOrdersCard patientId={data.patient.id} deceased={data.patient.status === 'DECEASED'}
              origin={{ surgeryId: s.id }} canRequestHere={s.status !== 'CANCELLED'} filter={(o) => o.surgery_id === s.id}
              title="Radiologie pour cette intervention" />
          )}
          {data.patient && (
            <PharmacyRequestsCard patientId={data.patient.id} deceased={data.patient.status === 'DECEASED'} surgeryId={s.id}
              canRequestHere={s.status !== 'CANCELLED' && s.status !== 'CLOSED'} />
          )}
          {data.patient && s.status !== 'CANCELLED' && (
            <PatientHospitalizationsCard patientId={data.patient.id} deceased={data.patient.status === 'DECEASED'}
              origin={{ surgeryId: s.id }} />
          )}

          {beforeStart && canSchedule && (
            <Section title={s.status === 'SCHEDULED' ? 'Reprogrammer' : 'Programmer'}>
              <ScheduleForm key={reloads} detail={data} onReload={reload} />
            </Section>
          )}
          {beforeStart && canCancel && <CancelForm surgeryId={s.id} />}

          {canViewAnesthesia && <AssessmentSection detail={data} canAssess={canAssess} />}

          {s.status === 'SCHEDULED' && actor && <StartPanel detail={data} canReadAssessments={canViewAnesthesia} />}
          {s.status === 'SCHEDULED' && canPerform && !inTeam && (
            <Notice tone="info">Seule l’équipe de l’intervention peut la démarrer et la renseigner.</Notice>
          )}

          {s.patient_in_room_at && (
            <>
              <ChecklistPanel detail={data} canAct={actor} />
              <TimesPanel detail={data} canAct={actor} canDeclareDeath={isSurgeon || isAnesthetist} />
              <DeathCorrectionPanel detail={data} canCorrect={canPerform && (isSurgeon || isAnesthetist)} />
              {s.status === 'IN_PROGRESS' && actor && !s.closure_at && (
                <AbortPanel detail={data} canDeclareDeath={isSurgeon || isAnesthetist} />
              )}
              {canViewAnesthesia && (
                <AnesthesiaRecordSection detail={data} isAnesthetist={isAnesthetist && canAnesthesia}
                  canAddendum={canAnesthesia} onReload={reload} reloads={reloads} />
              )}
              <OperativeReportSection detail={data} isSurgeon={isSurgeon && canSignReport}
                canAddendum={canSignReport} onReload={reload} reloads={reloads} />
            </>
          )}
          {s.status === 'CLOSED' && (
            <Notice tone="info">Intervention close le {formatDayTime(s.closed_at ?? '')} : les documents sont signés.</Notice>
          )}
        </div>
      )}
    </ModulePage>
  )
}
