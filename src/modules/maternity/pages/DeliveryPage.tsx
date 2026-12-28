import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import { PatientHospitalizationsCard } from '@/modules/hospitalization/components/PatientHospitalizationsCard'
import { PharmacyRequestsCard } from '@/modules/pharmacy/components/PharmacyRequestsCard'
import { AddendaSection, type AddendumTarget } from '../components/AddendaSection'
import { DeathCorrections } from '../components/DeathCorrections'
import { DeliveryForm } from '../components/DeliveryForm'
import { CancelAdmissionSection, CorrectModeSection, DischargeSection, LaborSection } from '../components/LaborSections'
import {
  billingLabel, CANCEL_TYPE_LABELS, deliveryAlerts, DESTINATION_LABELS, formatGestationalAge, formatGravidaParity, formatYesNo,
  gestationalAgeDays, isLowBirthWeight, MODE_LABELS, NEWBORN_OUTCOME_LABELS, PERINEUM_LABELS, PLACE_LABELS,
  PRESENTATION_LABELS, SCREENING_LABELS, SEX_LABELS, STILLBIRTH_LABELS,
} from '../components/maternityDisplay'
import { DeliveryBadge, Field, HighRiskBadge, Notice, Section } from '../components/Parts'
import { HivStatus } from '../components/HivBadge'
import { useDelivery, useDeliveryBilling } from '../hooks/useMaternity'
import type {
  CancelType, Delivery, DeliveryDetail, DeliveryMode, DeliveryStatus, DischargeDestination, NewbornOutcome, NewbornWithRecord,
  Perineum, PlaceOfBirth, Presentation, ScreeningResult, Sex, StillbirthType,
} from '../types'

function Screenings({ p }: { p: NonNullable<DeliveryDetail['pregnancy']> }) {
  const items = [['AgHBs', p.hbsag_status], ['Syphilis', p.syphilis_status]] as const
  return (
    <span>
      <HivStatus status={p.hiv_status} />
      {items.map(([label, s]) => (
        <span key={label} className={s === 'POSITIVE' ? 'font-semibold text-red-800' : ''}>
          {' · '}{label} : {s ? SCREENING_LABELS[s as ScreeningResult].toLowerCase() : 'non renseigné'}
        </span>
      ))}
    </span>
  )
}

function NewbornsTable({ newborns }: { newborns: NewbornWithRecord[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th className="py-1">N°</th><th>Heure</th><th>Sexe</th><th>Issue</th><th>Poids</th><th>Apgar 1/5/10 min</th>
            <th>Présentation</th><th>Réanimation</th><th>Dossier</th><th>Devenir</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 align-top">
          {newborns.map((n) => (
            <tr key={n.id}>
              <td className="py-2 font-semibold">{n.birth_order}</td>
              <td>{formatDayTime(n.born_at)}</td>
              <td>{SEX_LABELS[n.sex as Sex]}</td>
              <td>{n.outcome === 'LIVE_BIRTH' ? 'Vivant' : STILLBIRTH_LABELS[n.stillbirth_type as StillbirthType]}</td>
              <td className={isLowBirthWeight(n.birth_weight_g) ? 'font-semibold text-red-800' : ''}>
                {n.birth_weight_g !== null ? `${n.birth_weight_g} g` : '—'}
                {isLowBirthWeight(n.birth_weight_g) && <span className="block text-xs">Faible poids de naissance</span>}
              </td>
              <td>{[n.apgar_1, n.apgar_5, n.apgar_10].filter((a) => a !== null).join(' / ') || '—'}</td>
              <td>{n.presentation ? PRESENTATION_LABELS[n.presentation as Presentation] : '—'}</td>
              <td>{n.resuscitation ? 'Oui' : 'Non'}</td>
              <td>
                {n.record ? (
                  <Link to={`/patients/${n.record.id}`} className="font-mono text-(--mod) underline">{n.record.patient_number}</Link>
                ) : '—'}
              </td>
              <td>{n.discharge_outcome ? NEWBORN_OUTCOME_LABELS[n.discharge_outcome as NewbornOutcome] : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {newborns.some((n) => n.notes) && (
        <ul className="mt-2 space-y-1 text-sm text-slate-700">
          {newborns.filter((n) => n.notes).map((n) => (
            <li key={n.id}><span className="font-semibold">Enfant {n.birth_order} :</span> {n.notes}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Dossier d'accouchement : admission, travail, naissance, nouveau-nés, sortie. */
/** Où en est le forfait d'accouchement (la césarienne est facturée par le bloc). */
function BillingField({ deliveryId, caesarean }: { deliveryId: string; caesarean: boolean }) {
  const billing = useDeliveryBilling(deliveryId, true)
  const value = billing.isPending ? 'Chargement…' : billing.isError || !billing.data ? 'État indisponible' : billingLabel(billing.data)
  // Césarienne : le forfait est au bloc ; ici, seulement le complément pour 2 enfants ou plus.
  return <Field label={caesarean ? 'Complément césarienne (le forfait est au bloc)' : 'Forfait d’accouchement'} value={value} />
}

/** Avant la sortie : rappel (non bloquant) si le forfait n'est pas réglé. */
function UnpaidDischargeNotice({ deliveryId }: { deliveryId: string }) {
  const billing = useDeliveryBilling(deliveryId, true)
  const s = billing.data?.status
  if (s !== 'NOT_BILLED' && s !== 'DUE' && s !== 'WAIVER_PENDING') return null
  return (
    <p role="note" className="rounded-sm bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-900">
      {s === 'WAIVER_PENDING'
        ? 'Forfait d’accouchement : dispense en attente de décision.'
        : 'Forfait d’accouchement non réglé : orientez la famille vers la caisse avant la sortie.'}
    </p>
  )
}

/** Mode de voie basse corrigeable tant que le forfait n'est pas facturé (la césarienne est reliée au bloc). */
function CorrectModeGate({ delivery, onDone }: { delivery: Delivery; onDone: () => void }) {
  const billing = useDeliveryBilling(delivery.id, true)
  if (billing.data?.status !== 'NOT_BILLED') return null
  return <CorrectModeSection delivery={delivery} onDone={onDone} />
}

export function DeliveryPage() {
  const { deliveryId = '' } = useParams()
  const { user } = useAuth()
  const mayDeliver = useCan('maternity.record_delivery')
  const { data, isPending, isError, error, refetch } = useDelivery(deliveryId)

  if (isPending) return <ModulePage color="maternity" title="Accouchement" icon="baby"><p className="text-slate-600">Chargement…</p></ModulePage>
  if (isError || !data) {
    return (
      <ModulePage color="maternity" title="Accouchement" icon="baby">
        {isError ? <p role="alert" className="text-red-800">{error.message}</p> : <p className="text-slate-700">Ce dossier est introuvable.</p>}
      </ModulePage>
    )
  }

  const d = data.delivery
  // Accouchement d'un autre site : lecture seule, sans l'état de la facture (propre à la caisse de ce site).
  const otherSite = d.facility_id !== user?.facilityId
  const canDeliver = mayDeliver && !otherSite
  const status = d.status as DeliveryStatus
  const reload = () => void refetch()
  const born = status === 'DELIVERED' || status === 'CLOSED'
  const targets: AddendumTarget[] = canDeliver && status !== 'IN_LABOR'
    ? [
        { document: 'DELIVERY', documentId: d.id, label: `Accouchement ${d.delivery_number}` },
        ...data.newborns.map((n): AddendumTarget => ({ document: 'NEWBORN', documentId: n.id, label: `Enfant ${n.birth_order}` })),
      ]
    : []
  const babyRank = new Map(data.newborns.map((n) => [n.id, n.birth_order]))

  return (
    <ModulePage color="maternity" title={`Accouchement ${d.delivery_number}`} icon="baby">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              {data.patient ? (
                <Link to={`/patients/${data.patient.id}`} className="hover:underline">{data.patient.last_name} {data.patient.first_name}</Link>
              ) : d.delivery_number}
            </h2>
            <p className="text-sm text-slate-700">
              {data.patient && <span className="font-mono">{data.patient.patient_number}</span>}
              {data.pregnancy && (
                <> · grossesse <Link to={`/maternite/grossesses/${data.pregnancy.id}`} className="underline">{data.pregnancy.pregnancy_number}</Link></>
              )}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <HighRiskBadge high={data.pregnancy?.risk_level === 'HIGH'} />
            <DeliveryBadge status={status} />
            {data.patient && (status === 'DELIVERED' || status === 'CLOSED') && !otherSite && <IssueDocumentLink patientId={data.patient.id} accouchement={d.id} />}
          </div>
        </div>

        {otherSite && (
          <Notice tone="info">Cet accouchement a eu lieu sur un autre site de la clinique : vous pouvez le lire, pas le modifier (si vous travaillez aussi sur ce site, changez de site).</Notice>
        )}
        {data.patient && !otherSite && (
          <PharmacyRequestsCard patientId={data.patient.id} deceased={false} deliveryId={d.id}
            canRequestHere={status !== 'CANCELLED' && status !== 'CLOSED'} />
        )}
        {data.patient && status !== 'CANCELLED' && !otherSite && (
          <PatientHospitalizationsCard patientId={data.patient.id} deceased={data.patient.status === 'DECEASED'}
            origin={{ deliveryId: d.id }} />
        )}

        <Section title="Admission">
          <dl className="grid gap-3 sm:grid-cols-3">
            <Field label="Salle" value={data.roomName} />
            <Field label="Admise le" value={`${formatDayTime(d.admitted_at)}${data.admittedByName ? ` par ${data.admittedByName}` : ''}`} />
            <Field label="Début du travail" value={d.labor_started_at ? formatDayTime(d.labor_started_at) : ''} />
            <Field label="Terme à l’admission" value={data.pregnancy
              ? formatGestationalAge(gestationalAgeDays(data.pregnancy.lmp_date, data.pregnancy.expected_due_date, todayIso(new Date(d.admitted_at)))) || 'inconnu'
              : ''} />
            <Field label="Gestité / parité" value={data.pregnancy ? formatGravidaParity(data.pregnancy.gravida, data.pregnancy.parity) : ''} />
            <Field label="Risque" value={data.pregnancy?.risk_level === 'HIGH'
              ? <span className="font-semibold text-red-800">Grossesse à risque</span> : 'Normal'} />
            <div className="sm:col-span-3">
              <Field label="Dépistages" value={data.pregnancy ? <Screenings p={data.pregnancy} /> : ''} />
            </div>
            {data.pregnancy?.risk_factors && <div className="sm:col-span-3"><Field label="Facteurs de risque" value={data.pregnancy.risk_factors} /></div>}
            <div className="sm:col-span-3"><Field label="Remarques d’admission" value={d.admission_notes} /></div>
          </dl>
          {canDeliver && status === 'IN_LABOR' && (
            <div className="flex flex-wrap gap-2">
              <LaborSection delivery={d} onSaved={reload} />
              <CancelAdmissionSection deliveryId={d.id} onDone={reload} />
            </div>
          )}
        </Section>

        {status === 'CANCELLED' && (
          <Notice tone="info">
            Sortie sans accouchement le {d.cancelled_at ? formatDayTime(d.cancelled_at) : ''} —{' '}
            {CANCEL_TYPE_LABELS[d.cancel_type as CancelType].toLowerCase()}. Motif : {d.cancel_reason}
          </Notice>
        )}

        {canDeliver && status === 'IN_LABOR' && <DeliveryForm detail={data} onDone={reload} />}
        {!canDeliver && status === 'IN_LABOR' && <p className="text-sm text-slate-600">Patiente en travail : la naissance n’est pas encore enregistrée.</p>}

        {born && (
          <Section title="Naissance">
            {deliveryAlerts(d.blood_loss_ml, d.gestational_age_weeks).map((a) => (
              <p key={a} role="note" className="rounded-sm bg-red-50 px-2 py-1 text-sm font-semibold text-red-900">{a}</p>
            ))}
            <dl className="grid gap-3 sm:grid-cols-3">
              <Field label="Mode" value={d.delivery_mode ? MODE_LABELS[d.delivery_mode as DeliveryMode] : ''} />
              <Field label="Lieu" value={d.place_of_birth ? PLACE_LABELS[d.place_of_birth as PlaceOfBirth] : ''} />
              <Field label="Terme" value={d.gestational_age_weeks ? `${d.gestational_age_weeks} SA` : ''} />
              <Field label="Accouchement réalisé par" value={data.deliveredByName} />
              <Field label="Pertes sanguines" value={d.blood_loss_ml !== null ? `${d.blood_loss_ml} ml` : ''} />
              <Field label="Périnée" value={d.perineum ? PERINEUM_LABELS[d.perineum as Perineum] : ''} />
              <Field label="Ocytocine (GATPA)" value={formatYesNo(d.oxytocin_given)} />
              <Field label="Placenta complet" value={formatYesNo(d.placenta_complete)} />
              {d.surgery_id && (
                <Field label="Césarienne" value={<Link to={`/bloc/${d.surgery_id}`} className="underline">voir l’intervention</Link>} />
              )}
              {!otherSite && <BillingField deliveryId={d.id} caesarean={d.delivery_mode === 'CESAREAN'} />}
              <div className="sm:col-span-3"><Field label="Complications" value={d.complications} /></div>
              <div className="sm:col-span-3"><Field label="Remarques" value={d.delivery_notes} /></div>
            </dl>
            <NewbornsTable newborns={data.newborns} />
            {canDeliver && (d.delivery_mode === 'VAGINAL' || d.delivery_mode === 'ASSISTED') && (
              <CorrectModeGate delivery={d} onDone={reload} />
            )}
          </Section>
        )}

        {canDeliver && status === 'DELIVERED' && <UnpaidDischargeNotice deliveryId={d.id} />}
        {canDeliver && status === 'DELIVERED' && <DischargeSection delivery={d} newborns={data.newborns} onDone={reload} />}

        {status === 'CLOSED' && (
          <Notice tone="info">
            Sortie le {d.discharged_at ? formatDayTime(d.discharged_at) : ''} : {DESTINATION_LABELS[d.discharge_destination as DischargeDestination]}.
            {d.discharge_notes ? ` ${d.discharge_notes}` : ''}
          </Notice>
        )}

        <DeathCorrections detail={data} onDone={reload} />

        <AddendaSection
          addenda={data.addenda}
          targets={targets}
          labelOf={(a) => a.document === 'NEWBORN' ? `Enfant ${babyRank.get(a.document_id) ?? ''}` : `Accouchement ${d.delivery_number}`}
        />
      </div>
    </ModulePage>
  )
}
