import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'
import { PatientAppointmentsCard } from '@/modules/appointments/components/PatientAppointmentsCard'
import { BodyReleaseCard } from '@/modules/cash/components/BodyReleaseCard'
import { PatientInvoicesCard } from '@/modules/cash/components/PatientInvoicesCard'
import { PatientConsultationsCard } from '@/modules/consultations/components/PatientConsultationsCard'
import { PatientDocumentsCard } from '@/modules/documents/components/PatientDocumentsCard'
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
import { CurrentTreatments } from '../components/CurrentTreatments'
import { DocumentsSection } from '../components/DocumentsSection'
import { MedicalSummarySections } from '../components/MedicalSummarySections'
import { PatientAllergiesLine } from '../components/PatientAllergiesLine'
import { RecordTabs } from '../components/RecordTabs'
import { TimelineSection } from '../components/TimelineSection'
import { patientFullName, patientOpenRecord, patientSexAge } from '../components/patientDisplay'
import { parseRecordTab, type RecordTab } from '../components/tabs'
import { usePatient } from '../hooks/usePatients'
import { MARITAL_STATUS_LABELS, PATIENT_STATUS_LABELS } from '../types'

const ACTION = 'inline-flex min-h-9 items-center gap-1.5 rounded-sm px-3 py-2 font-medium text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white'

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

/** Dossier du patient, en onglets pour les soignants ; l'ouvre aussi dans le menu de gauche. */
export function PatientRecordPage() {
  const { patientId = '' } = useParams()
  const { data, isPending, isError, error } = usePatient(patientId)
  const canUpdate = useCan('patient.update')
  const canExport = useCan('patient.export_medical')
  const canViewMedical = useCan('patient.view_medical')
  const { open, close } = useOpenRecords()
  const patient = data?.patient
  // Carte refusée à la création du dossier : reprise dans l'encadré Assurance.
  const location = useLocation()
  const navigate = useNavigate()
  const [pendingCard] = useState(() => (location.state as { pendingCard?: PendingCard } | null)?.pendingCard ?? null)
  // Lue une seule fois : un rechargement de la page ne la ressort pas.
  useEffect(() => {
    if (location.state) navigate(location.pathname + location.search, { replace: true, state: null })
  }, [location.state, location.pathname, location.search, navigate])
  // Une carte refusée se reprend dans l'onglet administratif.
  const [search] = useSearchParams()
  const tab = parseRecordTab(search.get('onglet'), pendingCard ? 'administratif' : 'resume')
  const show = (t: RecordTab) => !canViewMedical || t === tab
  const deceased = patient?.status === 'DECEASED'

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
        patient && (canUpdate || canExport) ? (
          <>
            {canExport && <Link to={`/patients/${patient.id}/exporter`} className={ACTION}>Exporter</Link>}
            {canUpdate && (
              <Link to={`/patients/${patient.id}/modifier`} className={ACTION}>
                <Icon name="edit" className="size-4" />
                Modifier
              </Link>
            )}
          </>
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
        <div className="space-y-5">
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

          {deceased && <BodyReleaseCard key={patient.id} patientId={patient.id} />}
          {/* Sans accès au résumé médical (accueil, caisse, laboratoire…) : une seule page, sans onglets. */}
          {canViewMedical && <PatientAllergiesLine patientId={patient.id} />}
          {canViewMedical && <RecordTabs patientId={patient.id} current={tab} />}
          {show('administratif') && <PatientInsuranceCard patient={patient} pending={pendingCard} />}
          {show('resume') && <MedicalSummarySections key={patient.id} patientId={patient.id} />}
          {show('resume') && !deceased && <PatientEmergencyCard patientId={patient.id} />}
          {show('resume') && patient.status === 'ACTIVE' && <PatientEncounterCard patientId={patient.id} />}
          {show('administratif') && <PatientAppointmentsCard patientId={patient.id} deceased={deceased} />}
          {show('resume') && <PatientVitalsCard patientId={patient.id} birthDate={patient.birth_date} canRecord={patient.status === 'ACTIVE'} />}
          {canViewMedical && tab === 'chronologie' && <TimelineSection key={patient.id} patientId={patient.id} />}
          {show('documents') && <PatientDocumentsCard patientId={patient.id} />}
          {canViewMedical && tab === 'documents' && <DocumentsSection key={patient.id} patientId={patient.id} />}
          {show('consultations') && (
            <>
              <PatientConsultationsCard patientId={patient.id} />
              <PatientHospitalizationsCard patientId={patient.id} deceased={deceased} />
              <PatientSurgeriesCard patientId={patient.id} deceased={deceased} />
              <PatientMaternityCard patientId={patient.id} gender={patient.gender} birthDate={patient.birth_date} deceased={deceased} />
            </>
          )}
          {show('examens') && (
            <>
              <LabOrdersCard patientId={patient.id} deceased={deceased} showResults={canViewMedical} />
              <ImagingOrdersCard patientId={patient.id} deceased={deceased} />
            </>
          )}
          {show('traitements') && (
            <>
              {canViewMedical && <CurrentTreatments key={patient.id} patientId={patient.id} patientName={patientFullName(patient)} />}
              <PharmacyRequestsCard patientId={patient.id} deceased={deceased} />
              <PharmacyAdministrationsCard patientId={patient.id} deceased={deceased} />
            </>
          )}
          {show('administratif') && (
            <>
              <PatientInvoicesCard patientId={patient.id} deceased={deceased} />

              <Block title="Identité">
                <Field label="Date de naissance">
                  {formatDate(patient.birth_date)}
                  {patient.birth_date_is_estimated ? ' (estimée)' : ''}
                </Field>
                <Field label="Lieu de naissance">{patient.birth_place}</Field>
                <Field label="Numéro personnel d’identification (NPI)">{patient.national_id}</Field>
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
            </>
          )}

          <p className="text-xs text-slate-500">Enregistré le {formatTimestampDate(patient.created_at)}.</p>
        </div>
      )}
    </ModulePage>
  )
}
