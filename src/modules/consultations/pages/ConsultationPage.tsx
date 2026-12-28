import { useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import type { ServiceError } from '@/core/data/serviceError'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import type { Patient } from '@/modules/patients/types'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { useTicketAction } from '@/modules/queue/hooks/useQueues'
import { PatientVitalsCard } from '@/modules/vitals/components/PatientVitalsCard'
import { AbandonDialog } from '../components/AbandonDialog'
import { AiReview } from '../components/AiReview'
import { ConsultationEditor } from '../components/ConsultationEditor'
import { ConsultationView } from '../components/ConsultationView'
import { ConsultationVitals } from '../components/ConsultationVitals'
import { careIssue, fromDetail, isEmptyCare, isEmptyItem, missingPosology, pendingText, posology, toPayload } from '../components/consultationForm'
import { PrescriptionSheet } from '../components/PrescriptionSheet'
import { SafetyAlerts } from '../components/SafetyAlerts'
import { useAddAddendum, useConsultation, usePrescriptionCheck, useSaveDraft, useSign, useTakeOver } from '../hooks/useConsultations'
import type { ConsultationDetail } from '../types'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import { PatientHospitalizationsCard } from '@/modules/hospitalization/components/PatientHospitalizationsCard'
import { EncounterAllergies } from '@/modules/emergency/components/EncounterAllergies'
import { useVisitOfEncounter } from '@/modules/emergency/hooks/useRecord'
import { ImagingOrdersCard } from '@/modules/imaging/components/ImagingOrdersCard'
import { LabOrdersCard } from '@/modules/laboratory/components/LabOrdersCard'

/** Refus venant de la fin du passage (et non de la consultation) : on peut signer sans terminer. */
function isTicketError(error: Error | null): boolean {
  const message = error?.message ?? ''
  return message.includes('prise en charge') || message.includes('servir les patients') || message.includes('Ce ticket')
}

function Notice({ tone, children }: { tone: 'info' | 'error'; children: React.ReactNode }) {
  return tone === 'error'
    ? <div role="alert" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">{children}</div>
    : <div role="status" className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">{children}</div>
}

/** Brouillon du médecin connecté : enregistrer, signer. */
function DraftForm({ detail, patient, ticketId, backTo, onReload }: {
  detail: ConsultationDetail
  patient: Patient
  ticketId?: string
  /** Écran d'où l'on vient, quand ce n'est pas la file (dossier des urgences). */
  backTo?: string
  onReload: () => void
}) {
  const id = detail.consultation.id
  const navigate = useNavigate()
  const [values, setValues] = useState(() => fromDetail(detail))
  // Jeton de version : la chaîne reçue de la base, renvoyée telle quelle.
  const [version, setVersion] = useState(detail.consultation.updated_at)
  const [dirty, setDirty] = useState(false)
  const [confirmSign, setConfirmSign] = useState(false)
  const [withoutTicket, setWithoutTicket] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [abandoning, setAbandoning] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [showCareIssues, setShowCareIssues] = useState(false)
  // Aux urgences (même ouverte depuis une autre liste) : soins et suites se décident dans le dossier du passage.
  const visit = useVisitOfEncounter(detail.consultation.encounter_id, useCan('emergency.view_record'))
  const emergency = !!backTo || !!visit.data
  const { user } = useAuth()
  const save = useSaveDraft(id)
  const sign = useSign(id)
  const [reason, setReason] = useState('')
  const [showPending, setShowPending] = useState(false)
  const safety = usePrescriptionCheck(id, toPayload(values))
  const strong = safety.alerts.filter((a) => a.severity === 'STRONG')
  const busy = save.isPending || sign.isPending
  // Évite deux envois sur un double clic (avant que le bouton soit désactivé).
  const inFlight = useRef(false)
  const error = (sign.error ?? save.error) as ServiceError | null
  const completeTicket = ticketId && !withoutTicket ? ticketId : undefined

  function change(next: typeof values) {
    setValues(next)
    setDirty(true)
    setSavedAt(null)
    setConfirmSign(false)
  }

  /** Enregistre la saisie ; rend la nouvelle version (ou null si refusé). */
  async function saveNow(toAbandon = false): Promise<string | null> {
    // Un soin incomplet n'empêche pas d'abandonner : il part avec la consultation.
    const cares = toAbandon ? values.cares.filter((x) => careIssue(x) === null) : values.cares
    const items = toAbandon ? values.items.filter((i) => i.medicationId !== '' || i.freeText.trim() !== '') : values.items
    if (cares.some((x) => careIssue(x) !== null)) {
      setShowCareIssues(true)
      return null
    }
    setShowCareIssues(false)
    // Un texte tapé sans être choisi serait perdu.
    const forgotten = !toAbandon && pendingText(values) !== null
    setShowPending(forgotten)
    if (forgotten) return null
    try {
      // La saisie est figée pendant l'envoi (disabled) : ce qui est enregistré = ce qui est affiché.
      const saved = await save.mutateAsync({ expectedUpdatedAt: version, payload: toPayload({ ...values, cares, items }) })
      setVersion(saved.updated_at)
      setDirty(false)
      return saved.updated_at
    } catch {
      return null
    }
  }

  /** Avant une relecture par l'IA : elle lit ce qui est enregistré. */
  async function saveForReview(): Promise<string | null> {
    if (inFlight.current) return null
    if (!dirty) return version
    inFlight.current = true
    sign.reset()
    try {
      return await saveNow()
    } finally {
      inFlight.current = false
    }
  }

  function handleSave() {
    if (inFlight.current) return
    inFlight.current = true
    sign.reset()
    void saveNow().then((v) => {
      inFlight.current = false
      if (v) setSavedAt(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE }))
    })
  }

  async function handleSign() {
    if (inFlight.current) return
    inFlight.current = true
    try {
      await saveAndSign()
    } finally {
      inFlight.current = false
    }
  }

  async function saveAndSign() {
    sign.reset()
    setSavedAt(null)
    // Toujours enregistrer d'abord : on signe exactement ce qui est à l'écran.
    const v = await saveNow()
    if (!v) {
      setConfirmSign(false)
      return
    }
    try {
      await sign.mutateAsync({
        expectedUpdatedAt: v, ticketId: completeTicket,
        override: strong.length > 0 ? { reason: reason.trim(), fingerprint: safety.fingerprint } : undefined,
      })
      navigate(completeTicket ? '/file-attente' : backTo ?? `/consultations/${id}`, { replace: true })
    } catch (e) {
      // Une alerte est apparue depuis la lecture : on la montre, et la raison est demandée sur place.
      if ((e as ServiceError).hint === 'OVERRIDE_REASON') void safety.refetch()
      else setConfirmSign(false)
    }
  }

  /** Un lien vers une demande (examens, hospitalisation) quitte la page : la saisie est d'abord enregistrée. */
  function saveBeforeLeaving(e: MouseEvent) {
    const link = (e.target as HTMLElement).closest('a[href]')
    if (!link || !dirty || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    if (inFlight.current) return
    inFlight.current = true
    sign.reset()
    void saveNow().then((v) => {
      inFlight.current = false
      if (v) navigate(link.getAttribute('href') as string)
    })
  }

  const signedCares = values.cares.filter((x) => !isEmptyCare(x)).map((x) => x.what.label.trim())
  const caresCount = signedCares.length
  const signedDrugs = values.items.filter((i) => !isEmptyItem(i)).map((i) => i.name || i.freeText || 'médicament à préciser')
  const careMissing = showCareIssues && values.cares.some((x) => careIssue(x) !== null)
  const withoutPosology = values.items
    .filter((i) => (i.name || i.freeText) !== '' && missingPosology(i).length > 0)
    .map((i) => i.name || i.freeText)
  const deceased = patient.status === 'DECEASED'
  return (
    <ConsultationEditor
      values={values}
      onChange={change}
      facilityId={detail.consultation.facility_id}
      patientId={patient.id}
      safety={{ ...safety, current: safety.current && !safety.error }}
      withCares={!emergency || values.cares.length > 0}
      showCareIssues={showCareIssues}
      onPreview={() => setPreviewing(true)}
      vitals={
        <ConsultationVitals patientId={patient.id} birthDate={patient.birth_date} facilityId={detail.consultation.facility_id}
          encounterId={detail.consultation.encounter_id} />
      }
      requests={
        <div className="space-y-3" onClickCapture={saveBeforeLeaving}>
          <LabOrdersCard patientId={patient.id} deceased={deceased} origin={{ consultationId: id }} title="Analyses de laboratoire" />
          <ImagingOrdersCard patientId={patient.id} deceased={deceased} origin={{ consultationId: id }} title="Radiologie et échographie" />
          <PatientHospitalizationsCard patientId={patient.id} deceased={deceased} origin={{ encounterId: detail.consultation.encounter_id }} />
          <IssueDocumentLink patientId={patient.id} consultation={id} venue={detail.consultation.encounter_id} />
        </div>
      }
      disabled={busy}
      footer={<>
        <AiReview consultationId={id} facilityId={detail.consultation.facility_id} version={version} dirty={dirty} disabled={busy}
          prepare={saveForReview} onReload={onReload} />
        <div className="sticky -bottom-5 space-y-3 border-t border-slate-200 bg-white pt-3 pb-5">
          {error && !abandoning && (
            <Notice tone="error">
              <p>{error.message}</p>
              {(error.code === '40001' || error.code === '42501') && (
                <Button className="mt-2" variant="outline" onClick={onReload}>
                  Recharger la consultation{dirty ? ' (la saisie non enregistrée sera perdue)' : ''}
                </Button>
              )}
            </Notice>
          )}
          {careMissing && !error && <Notice tone="error">Un soin du plan de soins est incomplet : complétez-le ou retirez-le. Rien n’a été enregistré.</Notice>}
          {showPending && pendingText(values) !== null && !error && (
            <Notice tone="error">« {pendingText(values)} » n’est pas encore choisi : prenez une ligne de la liste ou « Écrire en clair ». Rien n’a été enregistré.</Notice>
          )}
          {safety.error && (
            <Notice tone="error">
              Les contre-indications n’ont pas pu être vérifiées : {safety.error.message}{' '}
              <button type="button" className="underline" onClick={() => void safety.refetch()}>Réessayer</button>
            </Notice>
          )}
          {savedAt && !dirty && <Notice tone="info">Brouillon enregistré à {savedAt}.</Notice>}
          {confirmSign && (
            <Notice tone="info">
              Après la signature, la consultation et l’ordonnance ne pourront plus être modifiées : seuls des avenants
              pourront être ajoutés.
              {caresCount > 0 && ` ${caresCount > 1 ? `Les ${caresCount} soins du plan de soins partiront` : 'Le soin du plan de soins partira'} dans la feuille de soins des infirmiers.`}
            </Notice>
          )}
          {/* Une ligne restée ouverte, sans « Ajouter à l'ordonnance », est signée aussi : tout est nommé. */}
          {confirmSign && (signedDrugs.length > 0 || signedCares.length > 0) && (
            <Notice tone="info">
              {signedDrugs.length > 0 && <p>Ordonnance à signer : {signedDrugs.join(' ; ')}.</p>}
              {signedCares.length > 0 && <p>Soins à signer : {signedCares.join(' ; ')}.</p>}
            </Notice>
          )}
          {confirmSign && withoutPosology.length > 0 && (
            <Notice tone="info">Dose, fréquence ou durée non indiquée : {withoutPosology.join(' ; ')}.</Notice>
          )}
          {confirmSign && strong.length > 0 && (
            <div className="space-y-2">
              <div className="max-h-40 overflow-y-auto"><SafetyAlerts alerts={strong} /></div>
              <TextField label="Pourquoi prescrivez-vous malgré l’alerte ? (gardé dans la consultation)" maxLength={500} value={reason}
                disabled={busy} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {confirmSign ? (
              <>
                <Button key="confirm" variant="module"
                  disabled={busy || (!safety.current && !safety.error) || (strong.length > 0 && reason.trim().length < 5)} onClick={() => void handleSign()}>
                  {completeTicket ? 'Confirmer : signer et terminer le passage' : 'Confirmer la signature'}
                </Button>
                <Button key="back" variant="outline" onClick={() => setConfirmSign(false)}>Retour</Button>
              </>
            ) : (
              <>
                <Button key="save" variant="outline" disabled={busy} onClick={handleSave}>Enregistrer le brouillon</Button>
                <Button key="sign" variant="module" disabled={busy} onClick={() => { sign.reset(); setConfirmSign(true); void safety.refetch() }}>Signer</Button>
                {ticketId && !withoutTicket && isTicketError(sign.error) && (
                  <Button variant="outline" onClick={() => { sign.reset(); setWithoutTicket(true) }}>
                    Signer sans terminer le passage
                  </Button>
                )}
                {/* Aux urgences, la suite se décide depuis le dossier du passage. */}
                {!emergency && (
                  <Button key="abandon" variant="outline" className="text-red-800" disabled={busy}
                    onClick={() => { save.reset(); sign.reset(); setAbandoning(true) }}>
                    Abandonner
                  </Button>
                )}
              </>
            )}
            <Link to={backTo ?? (ticketId ? '/file-attente' : '/consultations')} className="ml-auto inline-flex items-center text-sm underline">
              {dirty ? 'Quitter sans enregistrer' : 'Quitter'}
            </Link>
          </div>
          {previewing && (
            <Dialog title="Aperçu de l’ordonnance" size="lg" color="consultation" onClose={() => setPreviewing(false)}>
              <PrescriptionSheet
                patient={patient}
                facilityName={user?.facilityName}
                doctorName={detail.doctorName}
                lines={values.items.filter((i) => !isEmptyItem(i)).map((i) => (
                  { key: i.key, name: i.name || i.freeText || 'Médicament à préciser', posology: posology(i) }
                ))}
                instructions={values.prescriptionInstructions}
                followUpDate={values.followUpDate}
              />
              <p className="mt-4 text-sm text-slate-600">L’ordonnance sera numérotée et imprimable après la signature de la consultation.</p>
              <Button className="mt-3" variant="module" data-autofocus onClick={() => setPreviewing(false)}>Revenir à la consultation</Button>
            </Dialog>
          )}
          {abandoning && (
            <AbandonDialog
              consultationId={id}
              version={version}
              saveFirst={dirty ? () => saveNow(true) : undefined}
              saveError={save.error as ServiceError | null}
              onReload={() => { setAbandoning(false); onReload() }}
              onClose={() => { save.reset(); setAbandoning(false) }}
              onDone={() => { if (ticketId) navigate('/file-attente', { replace: true }) }}
            />
          )}
        </div>
      </>}
    />
  )
}

/** Brouillon d'un confrère : lecture, et reprise s'il est absent. */
function TakeOver({ detail }: { detail: ConsultationDetail }) {
  const takeOver = useTakeOver(detail.consultation.id)
  const [reason, setReason] = useState('')
  return (
    <div className="space-y-3 rounded-sm border border-slate-200 p-4">
      <p className="text-sm text-slate-800">
        Ce brouillon est rédigé par {detail.doctorName ?? 'un autre médecin'}. Si ce médecin est absent, vous pouvez le
        reprendre : vous en deviendrez l’auteur.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => { e.preventDefault(); takeOver.mutateAsync(reason).then(() => undefined, () => undefined) }}
      >
        <TextField className="min-w-72 flex-1" label="Pourquoi reprenez-vous cette consultation ?" maxLength={200}
          value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button type="submit" variant="module" disabled={takeOver.isPending}>Reprendre la consultation</Button>
      </form>
      {takeOver.error && <p role="alert" className="text-sm text-red-800">{takeOver.error.message}</p>}
    </div>
  )
}

/** Avenant : complète ou corrige une consultation signée, sans rien effacer. */
function AddendumForm({ consultationId }: { consultationId: string }) {
  const add = useAddAddendum(consultationId)
  const [content, setContent] = useState('')
  const [done, setDone] = useState(false)
  const id = 'addendum-text'
  return (
    <form
      className="space-y-2 rounded-sm border border-slate-200 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        setDone(false)
        add.mutateAsync(content).then(() => { setContent(''); setDone(true) }, () => undefined)
      }}
    >
      <label htmlFor={id} className="block text-sm font-semibold text-(--mod)">Ajouter un avenant</label>
      <p className="text-xs text-slate-600">Daté et signé à votre nom ; il ne pourra plus être modifié.</p>
      <textarea
        id={id}
        rows={3}
        maxLength={4000}
        value={content}
        onChange={(e) => { setContent(e.target.value); setDone(false) }}
        className="w-full rounded-sm border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]"
      />
      {add.error && <p role="alert" className="text-sm text-red-800">{add.error.message}</p>}
      {done && <p role="status" className="text-sm text-slate-700">Avenant ajouté.</p>}
      <Button type="submit" variant="module" disabled={add.isPending || content.trim() === ''}>Ajouter l’avenant</Button>
    </form>
  )
}

/** Consultation signée ouverte depuis la file : le passage n'a pas été terminé. */
function FinishTicket({ ticketId }: { ticketId: string }) {
  const action = useTicketAction()
  const navigate = useNavigate()
  return (
    <div className="space-y-2">
      <Button
        variant="module"
        disabled={action.isPending}
        onClick={() => action.mutateAsync({ action: 'complete', ticketId }).then(() => navigate('/file-attente'), () => undefined)}
      >
        Terminer le passage
      </Button>
      {action.error && <p role="alert" className="text-sm text-red-800">{action.error.message}</p>}
    </div>
  )
}

/**
 * Une consultation : formulaire si c'est le brouillon du médecin connecté, lecture sinon.
 * ?ticket=… quand on vient de la file : la signature termine aussi le passage.
 * ?urgence=… quand on vient du dossier des urgences : on y revient après la signature.
 */
export function ConsultationPage() {
  const { consultationId = '' } = useParams()
  const [params] = useSearchParams()
  const ticketId = params.get('ticket') ?? undefined
  const emergencyId = params.get('urgence')
  const backTo = emergencyId ? `/urgences/${encodeURIComponent(emergencyId)}` : undefined
  const { user } = useAuth()
  const canWrite = useCan('consultation.create')
  const canSign = useCan('consultation.sign')
  const { data, isPending, isError, error, refetch } = useConsultation(consultationId)
  // Change seulement sur « Recharger » : le formulaire repart de la version lue en base.
  const [reloads, setReloads] = useState(0)
  const patientQuery = usePatient(data?.consultation.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const c = data?.consultation
  const mine = c?.status === 'DRAFT' && c.doctor_id === user?.userId && canWrite && canSign

  return (
    <ModulePage color="consultation" title={c?.status === 'SIGNED' ? 'Consultation signée' : c?.status === 'ABANDONED' ? 'Consultation abandonnée' : 'Consultation'} icon="stethoscope">
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !c ? (
        <p className="text-slate-700">Cette consultation est introuvable.</p>
      ) : (
        <div className={mine ? 'mx-auto max-w-5xl' : 'grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]'}>
          <div className="min-w-0 space-y-4">
            {patient && (
              <div>
                <h2 className="text-2xl font-light text-(--mod)">
                  <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
                </h2>
                <p className="text-sm text-slate-700">
                  <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
                </p>
                {backTo && !mine && <Link to={backTo} className="text-sm underline">Retour au dossier des urgences</Link>}
                <EncounterAllergies encounterId={c.encounter_id} />
                <PatientAllergiesLine patientId={patient.id} />
              </div>
            )}
            {mine && !patient ? (
              patientQuery.isError
                ? <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
                : <p className="text-slate-600">Chargement…</p>
            ) : mine && patient ? (
              <DraftForm
                key={`${consultationId}-${reloads}`}
                detail={data}
                patient={patient}
                ticketId={ticketId}
                backTo={backTo}
                onReload={() => void refetch().then((r) => { if (r.isSuccess) setReloads((n) => n + 1) })}
              />
            ) : (
              <>
                {c.status === 'DRAFT' && c.doctor_id !== user?.userId && canWrite && <TakeOver detail={data} />}
                {c.status === 'SIGNED' && ticketId && canWrite && <FinishTicket ticketId={ticketId} />}
                {c.status === 'SIGNED' && data.prescription?.prescription_number && (
                  <Link
                    to={`/consultations/${c.id}/ordonnance`}
                    className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50"
                  >
                    Imprimer l’ordonnance
                  </Link>
                )}
                {c.status === 'SIGNED' && patient && c.doctor_id === user?.userId && <IssueDocumentLink patientId={patient.id} consultation={c.id} venue={c.encounter_id} />}
                <ConsultationView detail={data} />
                {c.status === 'SIGNED' && canSign && <AddendumForm consultationId={c.id} />}
              </>
            )}
          </div>
          {patient && !mine && (
            <aside className="space-y-4">
              <PatientVitalsCard patientId={patient.id} birthDate={patient.birth_date} canRecord={false} />
              <LabOrdersCard patientId={patient.id} deceased={patient.status === 'DECEASED'} origin={{ consultationId: c.id }}
                title="Examens de cette consultation" canRequestHere={c.status !== 'ABANDONED'} />
              <ImagingOrdersCard patientId={patient.id} deceased={patient.status === 'DECEASED'} origin={{ consultationId: c.id }}
                title="Radiologie de cette consultation" canRequestHere={c.status !== 'ABANDONED'} />
              <PatientHospitalizationsCard patientId={patient.id} deceased={patient.status === 'DECEASED'}
                origin={{ encounterId: c.encounter_id }} />
            </aside>
          )}
        </div>
      )}
    </ModulePage>
  )
}
