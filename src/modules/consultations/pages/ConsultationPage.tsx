import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import type { ServiceError } from '@/core/data/serviceError'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { useTicketAction } from '@/modules/queue/hooks/useQueues'
import { PatientVitalsCard } from '@/modules/vitals/components/PatientVitalsCard'
import { AbandonDialog } from '../components/AbandonDialog'
import { AiReview } from '../components/AiReview'
import { ConsultationEditor } from '../components/ConsultationEditor'
import { ConsultationView } from '../components/ConsultationView'
import { fromDetail, toPayload } from '../components/consultationForm'
import { useAddAddendum, useConsultation, useSaveDraft, useSign, useTakeOver } from '../hooks/useConsultations'
import type { ConsultationDetail } from '../types'
import { PatientHospitalizationsCard } from '@/modules/hospitalization/components/PatientHospitalizationsCard'
import { EncounterAllergies } from '@/modules/emergency/components/EncounterAllergies'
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
function DraftForm({ detail, ticketId, backTo, onReload }: {
  detail: ConsultationDetail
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
  const save = useSaveDraft(id)
  const sign = useSign(id)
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
  async function saveNow(): Promise<string | null> {
    try {
      // La saisie est figée pendant l'envoi (disabled) : ce qui est enregistré = ce qui est affiché.
      const saved = await save.mutateAsync({ expectedUpdatedAt: version, payload: toPayload(values) })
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
      await sign.mutateAsync({ expectedUpdatedAt: v, ticketId: completeTicket })
      navigate(completeTicket ? '/file-attente' : backTo ?? `/consultations/${id}`, { replace: true })
    } catch {
      setConfirmSign(false)
    }
  }

  return (
    <ConsultationEditor
      values={values}
      onChange={change}
      disabled={busy}
      footer={<>
        <AiReview consultationId={id} facilityId={detail.consultation.facility_id} version={version} dirty={dirty} disabled={busy}
          prepare={saveForReview} onReload={onReload} />
        <div className="sticky bottom-0 space-y-3 border-t border-slate-200 bg-white py-3">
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
          {savedAt && !dirty && <Notice tone="info">Brouillon enregistré à {savedAt}.</Notice>}
          {confirmSign && (
            <Notice tone="info">
              Après la signature, la consultation et l’ordonnance ne pourront plus être modifiées : seuls des avenants
              pourront être ajoutés.
            </Notice>
          )}
          <div className="flex flex-wrap gap-2">
            {confirmSign ? (
              <>
                <Button key="confirm" variant="module" disabled={busy} onClick={() => void handleSign()}>
                  {completeTicket ? 'Confirmer : signer et terminer le passage' : 'Confirmer la signature'}
                </Button>
                <Button key="back" variant="outline" onClick={() => setConfirmSign(false)}>Retour</Button>
              </>
            ) : (
              <>
                <Button key="save" variant="outline" disabled={busy} onClick={handleSave}>Enregistrer le brouillon</Button>
                <Button key="sign" variant="module" disabled={busy} onClick={() => setConfirmSign(true)}>Signer</Button>
                {ticketId && !withoutTicket && isTicketError(sign.error) && (
                  <Button variant="outline" onClick={() => { sign.reset(); setWithoutTicket(true) }}>
                    Signer sans terminer le passage
                  </Button>
                )}
                {/* Aux urgences, la suite se décide depuis le dossier du passage. */}
                {!backTo && (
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
          {abandoning && (
            <AbandonDialog
              consultationId={id}
              version={version}
              saveFirst={dirty ? saveNow : undefined}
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
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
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
              </div>
            )}
            {mine ? (
              <DraftForm
                key={`${consultationId}-${reloads}`}
                detail={data}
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
                <ConsultationView detail={data} />
                {c.status === 'SIGNED' && canSign && <AddendumForm consultationId={c.id} />}
              </>
            )}
          </div>
          {patient && (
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
