import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'
import { patientFullName, patientOpenRecord, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { OpenCaresNotice } from '@/modules/consultations/components/OpenCaresNotice'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { canCorrectTime, canStillUndo, installPath, TYPE_LABELS } from '../components/hospitalizationDisplay'
import { CareSection } from '../components/CareSection'
import { useCanCorrectDeath } from '../components/deathCorrectionRules'
import { CorrectDeathPanel, CorrectTimePanel, DeparturePanel, OrderDischargePanel, RevokeDischargePanel } from '../components/DischargePanels'
import { DischargeSection } from '../components/DischargeSection'
import { DeceasedBadge, Field, Notice, Section, StaleNotice, StatusBadge } from '../components/Parts'
import { Allergies, NotesSection, RecordUnavailable, VisitsSection } from '../components/RecordSections'
import { StayPayment } from '../components/StayPayment'
import { CancelPanel, EditPanel, TransferPanel } from '../components/StayActions'
import { useAdmission } from '../hooks/useHospitalization'
import { useStayRecord } from '../hooks/useStayRecord'
import type { AdmissionDetail, AdmissionStatus, AdmissionType } from '../types'

type Panel = 'transfer' | 'cancel' | 'undo' | 'edit' | 'discharge' | 'revoke' | 'departure' | 'time' | 'death'

function Summary({ detail }: { detail: AdmissionDetail }) {
  const a = detail.admission
  const bed = detail.beds.find((b) => b.status === 'ACTIVE')
  return (
    <dl className="grid gap-3 rounded-sm border border-slate-200 p-4 sm:grid-cols-3">
      <Field label="Service" value={detail.serviceName} />
      <Field label="Lit" value={bed ? `${bed.bedCode} (${bed.roomName})` : detail.reservedBedCode && `${detail.reservedBedCode} (réservé)`} />
      <Field label="Médecin responsable" value={detail.doctorName} />
      <div className="sm:col-span-3"><Field label="Motif" value={a.reason} /></div>
      {a.notes && <div className="sm:col-span-3"><Field label="Remarques" value={a.notes} /></div>}
      <Field label="Demandée" value={`${formatDayTime(a.requested_at)} par ${detail.requesterName ?? '—'}`} />
      <Field label="Type" value={TYPE_LABELS[a.admission_type as AdmissionType]} />
      <Field label="Installé le" value={a.admitted_at && formatDayTime(a.admitted_at)} />
      <Field label="Sortie prévue" value={formatDate(a.expected_discharge_date)} />
      {a.time_correction_reason && <Field label="Heure d’installation corrigée" value={a.time_correction_reason} />}
      {a.discharged_at && <Field label="Parti le" value={formatDayTime(a.discharged_at)} />}
      {a.status === 'CANCELLED' && (
        <div className="sm:col-span-3">
          <Field label="Annulée" value={`${formatDayTime(a.cancelled_at ?? '')} par ${detail.cancelledByName ?? '—'} : ${a.cancel_reason ?? ''}`} />
        </div>
      )}
    </dl>
  )
}

function BedHistory({ detail }: { detail: AdmissionDetail }) {
  if (detail.beds.length === 0) return null
  return (
    <Section title="Lits occupés">
      <ul className="divide-y divide-slate-100 text-sm">
        {detail.beds.map((b) => (
          <li key={b.id} className={`py-1.5 ${b.status === 'CANCELLED' ? 'text-slate-500' : 'text-slate-900'}`}>
            <span className="font-mono font-semibold">{b.bedCode}</span> {b.roomName} ({b.serviceName})
            {' '}du {formatDayTime(b.start_at)}{b.end_at ? ` au ${formatDayTime(b.end_at)}` : b.status === 'ACTIVE' ? ' à maintenant' : ''}
            <span className="block text-xs text-slate-600">
              Par {b.assignedByName ?? '—'}
              {b.reason && ` · Motif du changement : ${b.reason}`}
              {b.status === 'CANCELLED' && ` · Installation annulée : ${b.cancel_reason ?? ''}`}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** Un séjour : demande, lit, et les actions permises selon l'étape et le rôle. */
export function StayPage() {
  const { admissionId = '' } = useParams()
  return <Stay key={admissionId} admissionId={admissionId} />
}

function Stay({ admissionId }: { admissionId: string }) {
  const canAdmit = useCan('hospitalization.admit')
  const canManage = useCan('hospitalization.manage_beds')
  const canRequest = useCan('hospitalization.request')
  const canDischarge = useCan('hospitalization.discharge')
  const canCorrectDeath = useCanCorrectDeath()
  const { user } = useAuth()
  const query = useAdmission(admissionId)
  const { data, isPending, isError, error } = query
  const record = useStayRecord(admissionId)
  const [opening, setOpening] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const a = data?.admission
  const status = a?.status as AdmissionStatus | undefined
  const deceased = data?.patient?.status === 'DECEASED'
  // Le séjour devient le dossier en cours : le panneau de droite ne montre jamais un autre patient.
  const { open: openRecord } = useOpenRecords()
  const patient = data?.patient
  useEffect(() => {
    if (patient) openRecord(patientOpenRecord(patient))
  }, [patient, openRecord])
  // Les lits se gèrent dans l'établissement du séjour.
  const here = a?.facility_id === user?.facilityId
  const waiting = status === 'REQUESTED'
  const inBed = status === 'ADMITTED' || status === 'DISCHARGE_ORDERED'

  const signed = record.data?.discharges.find((d) => d.status === 'SIGNED')
  const ended = a?.discharged_at != null || signed?.died_at != null
  // Décès déclaré ailleurs (bloc, maternité) après une sortie « vivant » : le médecin annule puis signe le décès.
  const deathToSign = status === 'DISCHARGE_ORDERED' && deceased && signed !== undefined && signed.discharge_type !== 'DECEASED'

  const allowed: Record<Panel, boolean> = {
    transfer: inBed && canManage && here,
    edit: (waiting || status === 'ADMITTED') && canRequest,
    cancel: waiting && (canRequest || canManage),
    undo: status === 'ADMITTED' && canManage && !deceased && canStillUndo(data?.beds ?? []),
    discharge: status === 'ADMITTED' && canDischarge,
    revoke: status === 'DISCHARGE_ORDERED' && canDischarge && signed !== undefined && signed.discharge_type !== 'DECEASED',
    departure: status === 'DISCHARGE_ORDERED' && canManage && here && !deathToSign,
    time: inBed && canManage && here && canCorrectTime(data?.beds ?? []),
    death: signed?.discharge_type === 'DECEASED' && canCorrectDeath(signed.doctor_id),
  }
  // On relit le séjour avant d'ouvrir : le panneau part de la dernière version.
  const open = (p: Panel) => {
    setOpening(true)
    setMessage(null)
    void Promise.all([query.refetch(), record.refetch()]).finally(() => { setOpening(false); setPanel(p) })
  }
  const close = () => setPanel(null)
  const done = (m: string) => { setPanel(null); setMessage(m) }

  return (
    <ModulePage color="hospitalization" title={a ? `Hospitalisation ${a.admission_number}` : 'Hospitalisation'} icon="bed">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !a || !status ? (
        <p className="text-slate-700">
          Cette hospitalisation est introuvable. <Link to="/hospitalisation" className="underline">Retour au tableau des lits</Link>
        </p>
      ) : (
        <div className="max-w-5xl space-y-4">
          {/* Nom et allergies restent visibles pendant qu'on écrit plus bas. */}
          <div className="sticky -top-5 z-10 -mx-6 -mt-5 space-y-2 border-b border-slate-200 bg-white px-6 pb-3 pt-5">
            <div className="flex flex-wrap items-center gap-3">
              {data.patient && (
                <h2 className="text-2xl font-light text-(--mod)">
                  <Link to={`/patients/${data.patient.id}`} className="hover:underline">{patientFullName(data.patient)}</Link>
                </h2>
              )}
              <StatusBadge status={status} />
              {deceased && <DeceasedBadge />}
              <Link to="/hospitalisation" className="ml-auto text-sm underline">Retour au tableau des lits</Link>
            </div>
            {data.patient && (
              <p className="text-sm text-slate-700">
                <span className="font-mono">{data.patient.patient_number}</span> · {patientSexAge(data.patient)}
              </p>
            )}
            {status !== 'CANCELLED' && <Allergies admission={a} />}
            {data.patient && <PatientAllergiesLine patientId={data.patient.id} document={a.admission_number} />}
            {data.patient && ['REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED'].includes(status) && <OpenCaresNotice patientId={data.patient.id} />}
          </div>
          <StaleNotice query={query} />
          <div role="status">
            {message && <p className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">{message}</p>}
          </div>
          {deathToSign && (
            <Notice tone="error">
              Ce patient est décédé après la décision de sortie. Le médecin doit annuler cette sortie, puis en signer une autre pour décès.
            </Notice>
          )}
          <Summary detail={data} />
          {(inBed || status === 'DISCHARGED') && <StayPayment admissionId={a.id} present={inBed} />}
          {!panel && (
            <div className="flex flex-wrap gap-2">
              {waiting && !deceased && here && (canAdmit || canManage) && (
                <Link to={installPath(a.id)}
                  className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95">
                  {canAdmit ? (canManage ? 'Installer ou réserver un lit' : 'Installer dans un lit') : 'Réserver un lit'}
                </Link>
              )}
              {allowed.departure && <Button variant="module" disabled={opening} onClick={() => open('departure')}>Confirmer le départ</Button>}
              {allowed.discharge && <Button variant="module" disabled={opening} onClick={() => open('discharge')}>Décider la sortie</Button>}
              {allowed.revoke && <Button variant="outline" disabled={opening} onClick={() => open('revoke')}>Annuler la sortie</Button>}
              {allowed.transfer && <Button variant="outline" disabled={opening} onClick={() => open('transfer')}>Changer de lit</Button>}
              {allowed.edit && <Button variant="outline" disabled={opening} onClick={() => open('edit')}>Modifier la demande</Button>}
              {allowed.cancel && <Button variant="outline" disabled={opening} onClick={() => open('cancel')}>Annuler la demande</Button>}
              {allowed.time && <Button variant="outline" disabled={opening} onClick={() => open('time')}>Corriger l’heure d’installation</Button>}
              {allowed.death && <Button variant="outline" disabled={opening} onClick={() => open('death')}>Corriger un décès déclaré par erreur…</Button>}
              {data.patient && (inBed || status === 'DISCHARGED') && <IssueDocumentLink patientId={data.patient.id} sejour={a.id} />}
              {allowed.undo && <Button variant="outline" disabled={opening} onClick={() => open('undo')}>Annuler l’installation (erreur)</Button>}
            </div>
          )}
          {panel === 'transfer' && allowed.transfer && <TransferPanel detail={data} onDone={done} onClose={close} />}
          {panel === 'edit' && allowed.edit && <EditPanel detail={data} onDone={done} onClose={close} />}
          {panel === 'cancel' && allowed.cancel && <CancelPanel mode="request" detail={data} onDone={done} onClose={close} />}
          {panel === 'undo' && allowed.undo && <CancelPanel mode="installation" detail={data} onDone={done} onClose={close} />}
          {panel === 'discharge' && allowed.discharge && <OrderDischargePanel detail={data} onDone={done} onClose={close} />}
          {panel === 'revoke' && allowed.revoke && <RevokeDischargePanel detail={data} onDone={done} onClose={close} />}
          {panel === 'departure' && allowed.departure && <DeparturePanel detail={data} onDone={done} onClose={close} />}
          {panel === 'time' && allowed.time && <CorrectTimePanel detail={data} onDone={done} onClose={close} />}
          {panel === 'death' && allowed.death && <CorrectDeathPanel detail={data} onDone={done} onClose={close} />}
          {panel && !allowed[panel] && (
            <Notice tone="info">
              Ce séjour a changé entre-temps : cette action n’est plus possible.{' '}
              <button type="button" className="underline" onClick={close}>Fermer</button>
            </Notice>
          )}
          {(inBed || status === 'DISCHARGED') && (record.data ? (
            <>
              <StaleNotice query={record} />
              <DischargeSection admissionId={a.id} discharges={record.data.discharges} />
              <CareSection admission={a} ended={ended || deceased} />
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <VisitsSection admission={a} rows={record.data.visits} ended={ended} />
                <NotesSection admission={a} rows={record.data.notes} />
              </div>
            </>
          ) : record.isError ? <RecordUnavailable message={record.error.message} /> : <p className="text-sm text-slate-600">Chargement du dossier…</p>)}
          <BedHistory detail={data} />
        </div>
      )}
    </ModulePage>
  )
}
