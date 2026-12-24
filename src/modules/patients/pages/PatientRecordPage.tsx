import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'
import { PatientAppointmentsCard } from '@/modules/appointments/components/PatientAppointmentsCard'
import { PatientInvoicesCard } from '@/modules/cash/components/PatientInvoicesCard'
import { PatientConsultationsCard } from '@/modules/consultations/components/PatientConsultationsCard'
import { PatientEmergencyCard } from '@/modules/emergency/components/PatientEmergencyCard'
import { PatientHospitalizationsCard } from '@/modules/hospitalization/components/PatientHospitalizationsCard'
import { PatientSurgeriesCard } from '@/modules/surgery/components/PatientSurgeriesCard'
import { PatientMaternityCard } from '@/modules/maternity/components/PatientMaternityCard'
import { ImagingOrdersCard } from '@/modules/imaging/components/ImagingOrdersCard'
import { LabOrdersCard } from '@/modules/laboratory/components/LabOrdersCard'
import { PharmacyAdministrationsCard } from '@/modules/pharmacy/components/PharmacyAdministrationsCard'
import { PharmacyRequestsCard } from '@/modules/pharmacy/components/PharmacyRequestsCard'
import { PatientEncounterCard } from '@/modules/queue/components/PatientEncounterCard'
import { PatientVitalsCard } from '@/modules/vitals/components/PatientVitalsCard'
import { PatientInsuranceCard, type PendingCard } from '@/modules/insurance/components/PatientInsuranceCard'
import { patientFullName, patientOpenRecord, patientSexAge } from '../components/patientDisplay'
import { usePatient } from '../hooks/usePatients'
import { MARITAL_STATUS_LABELS, PATIENT_STATUS_LABELS } from '../types'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-(--mod)">{label}</dt>
      <dd className="mt-0.5 border-b border-slate-200 pb-1 text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-base font-semibold text-slate-800">{title}</h3>
      <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{children}</dl>
    </section>
  )
}

/** Fiche administrative du patient ; l'ouvre aussi en onglet dans le menu de gauche. */
export function PatientRecordPage() {
  const { patientId = '' } = useParams()
  const { data, isPending, isError, error } = usePatient(patientId)
  const canUpdate = useCan('patient.update')
  const { open, close } = useOpenRecords()
  const patient = data?.patient
  // Carte refusée à la création du dossier : reprise dans l'encadré Assurance.
  const location = useLocation()
  const navigate = useNavigate()
  const [pendingCard] = useState(() => (location.state as { pendingCard?: PendingCard } | null)?.pendingCard ?? null)
  // Lue une seule fois : un rechargement de la page ne la ressort pas.
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])

  useEffect(() => {
    if (patient) open(patientOpenRecord(patient))
  }, [patient, open])

  // Patient introuvable (supprimé, ou plus visible pour ce compte) : on ferme son onglet.
  const notFound = !isPending && !isError && !patient
  useEffect(() => {
    if (notFound) close(`patient:${patientId}`)
  }, [notFound, patientId, close])

  return (
    <ModulePage
      color="patients"
      title="Dossier patient"
      icon="folder"
      actions={
        canUpdate && patient ? (
          <Link
            to={`/patients/${patient.id}/modifier`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-sm px-3 py-2 font-medium text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            <Icon name="edit" className="size-4" />
            Modifier
          </Link>
        ) : undefined
      }
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !patient ? (
        <p className="text-slate-700">
          Ce patient est introuvable.{' '}
          <Link to="/patients" className="font-medium text-(--mod) underline">Retour à la liste</Link>
        </p>
      ) : (
        <div className="space-y-8">
          <div className="flex items-center gap-4">
            <div className="flex size-16 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--mod)_12%,white)] text-(--mod)">
              <Icon name="user" className="size-9" />
            </div>
            <div>
              <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
              <p className="text-sm text-slate-700">
                <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
                {patient.status !== 'ACTIVE' && (
                  <span className="ml-2 rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">
                    {PATIENT_STATUS_LABELS[patient.status] ?? patient.status}
                  </span>
                )}
              </p>
            </div>
          </div>

          <PatientInsuranceCard patient={patient} pending={pendingCard} />
          {patient.status !== 'DECEASED' && <PatientEmergencyCard patientId={patient.id} />}
          {patient.status === 'ACTIVE' && <PatientEncounterCard patientId={patient.id} />}
          <PatientAppointmentsCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PatientVitalsCard patientId={patient.id} birthDate={patient.birth_date} canRecord={patient.status === 'ACTIVE'} />
          <PatientConsultationsCard patientId={patient.id} />
          <PatientHospitalizationsCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PatientSurgeriesCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PatientMaternityCard patientId={patient.id} gender={patient.gender} birthDate={patient.birth_date} deceased={patient.status === 'DECEASED'} />
          <LabOrdersCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <ImagingOrdersCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PharmacyRequestsCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PharmacyAdministrationsCard patientId={patient.id} deceased={patient.status === 'DECEASED'} />
          <PatientInvoicesCard patientId={patient.id} />

          <Block title="Identité">
            <Field label="Date de naissance">
              {formatDate(patient.birth_date)}
              {patient.birth_date_is_estimated ? ' (estimée)' : ''}
            </Field>
            <Field label="Lieu de naissance">{patient.birth_place}</Field>
            <Field label="Nationalité">{patient.nationality}</Field>
            <Field label="Situation matrimoniale">
              {patient.marital_status ? MARITAL_STATUS_LABELS[patient.marital_status] : null}
            </Field>
            <Field label="Profession">{patient.occupation}</Field>
            <Field label="Groupe sanguin">{patient.blood_group}</Field>
          </Block>

          <Block title="Coordonnées">
            <Field label="Téléphone">{patient.phone}</Field>
            <Field label="E-mail">{patient.email}</Field>
            <Field label="Adresse">{patient.address}</Field>
          </Block>

          <Block title="Personne à prévenir">
            <Field label="Nom">{data.contact?.name}</Field>
            <Field label="Lien">{data.contact?.relationship}</Field>
            <Field label="Téléphone">{data.contact?.phone}</Field>
          </Block>

          <p className="text-xs text-slate-500">Enregistré le {formatTimestampDate(patient.created_at)}.</p>
        </div>
      )}
    </ModulePage>
  )
}
