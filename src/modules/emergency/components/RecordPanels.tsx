import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { DeathCorrectionPanel } from '@/modules/hospitalization/components/DeathCorrection'
import { correctionMessage } from '@/modules/hospitalization/components/deathCorrectionRules'
import { formatFullDateTime, isNoAllergy, optionalTime } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { Notice, Section, TextAreaField, WriteError } from '@/modules/hospitalization/components/Parts'
import { useDoctors, usePatientAdmissions, useWardServices } from '@/modules/hospitalization/hooks/useHospitalization'
import {
  useCares, useConfirmDeparture, useCorrectDeath, useDecideOutcome, useRestartConsultation, useRevokeOutcome, useStartCare, useUpdateVisit,
} from '../hooks/useRecord'
import type { Outcome, VisitRecord, VisitVersion } from '../types'
import { visitName } from './emergencyDisplay'
import { careText, consultationPath, OUTCOME_LABELS, OUTCOMES } from './recordDisplay'

export interface PanelProps {
  record: VisitRecord
  /** Le passage a changé : l'action n'est plus possible, la saisie reste lisible. */
  blocked: boolean
  onDone: (message: string) => void
  onClose: () => void
}

/** « Prendre en charge », ou nouvelle consultation après une consultation signée : ouvre la consultation. */
export function OpenConsultationButton({ mode, visit, name }: { mode: 'start' | 'restart'; visit: VisitVersion; name: string }) {
  const start = useStartCare()
  const restart = useRestartConsultation()
  const open = mode === 'start' ? start : restart
  const navigate = useNavigate()
  return (
    <div>
      <Button variant={mode === 'start' ? 'module' : 'outline'} disabled={open.isPending || open.isSuccess}
        aria-label={mode === 'start' ? `Prendre en charge : ${name}` : undefined}
        onClick={() => open.mutate(visit, {
          onSuccess: (r) => { if (r.consultation_id) void navigate(consultationPath(r.consultation_id, visit.id)) },
        })}>
        {mode === 'start' ? 'Prendre en charge' : 'Nouvelle consultation'}
      </Button>
      {open.error && <p role="alert" className="mt-1 max-w-64 text-sm text-red-800">{open.error.message}</p>}
    </div>
  )
}

/** Place, observation et allergies. */
export function UpdatePanel({ record: { visit }, blocked, onDone, onClose }: PanelProps) {
  const update = useUpdateVisit()
  const [version, setVersion] = useState(visit.updated_at)
  // null = pas touché : l'écran suit ce qu'un collègue enregistre.
  const [location, setLocation] = useState<string | null>(null)
  const [allergies, setAllergies] = useState<string | null>(null)
  const [observation, setObservation] = useState<boolean | null>(null)
  const inObservation = observation ?? visit.observation_since !== null
  const [confirming, setConfirming] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [atOpening] = useState(visit.allergies)
  // Ce qui est noté ne figure pas dans le nouveau texte.
  const replaced = allergies !== null && visit.allergies !== null && !(isNoAllergy(visit.allergies) && allergies.trim() !== '')
    && (allergies.trim() === '' || !allergies.toLowerCase().includes(visit.allergies.toLowerCase()))
  return (
    <Section title="Place, observation, allergies" focusOnOpen>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (update.isPending || blocked) return
        const text = (allergies ?? '').trim()
        if (replaced && text === '') return setFormError('Écrivez les allergies, ou « Aucune connue ».')
        setFormError(null)
        // Une allergie qui disparaît se confirme.
        if (replaced && !confirming) return setConfirming(true)
        update.mutate({
          visit: { id: visit.id, updatedAt: version },
          input: { location: location ?? visit.location ?? '', allergies: allergies ?? visit.allergies ?? '', inObservation },
        }, { onSuccess: () => onDone('Modifications enregistrées.'), onError: () => setConfirming(false) })
      }}>
        <fieldset disabled={update.isPending} className="grid gap-3 md:grid-cols-2">
          <TextField label="Place (box, brancard…)" maxLength={50} value={location ?? visit.location ?? ''} onChange={(e) => setLocation(e.target.value)} />
          <TextField label="Allergies (vide = pas encore demandées)" maxLength={500} placeholder="ex. Pénicilline ; Aucune connue"
            value={allergies ?? visit.allergies ?? ''} onChange={(e) => { setAllergies(e.target.value); setConfirming(false) }} />
          {allergies !== null && visit.allergies !== atOpening && (
            <div className="md:col-span-2"><Notice tone="error">Un collègue a noté entre-temps : <strong>{visit.allergies ?? 'allergies effacées'}</strong>. Reprenez cette information dans votre texte.</Notice></div>
          )}
          {visit.status !== 'ORIENTED' && (visit.status === 'WAITING'
            ? <p className="text-sm text-slate-700 md:col-span-2">L’observation commence après la prise en charge par le médecin.</p>
            : (
              <label className="flex min-h-9 items-center gap-2 text-sm md:col-span-2">
                <input type="checkbox" className="size-4" checked={inObservation} onChange={(e) => setObservation(e.target.checked)} />
                En observation : le patient reste pour être surveillé avant la décision
              </label>
            ))}
        </fieldset>
        {confirming && <p role="alert" className="text-sm font-semibold text-red-800">« {visit.allergies} » est noté : confirmez-vous le remplacement par « {allergies} » ?</p>}
        <WriteError message={formError} error={update.error} onResume={() => { setVersion(visit.updated_at); update.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={update.isPending || blocked}>{confirming ? 'Oui, remplacer et enregistrer' : 'Enregistrer'}</Button>
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

/** Le médecin décide la suite, une fois la consultation signée. */
export function OutcomePanel({ record, blocked, onDone, onClose }: PanelProps) {
  const { visit, patient } = record
  const { user } = useAuth()
  const decide = useDecideOutcome()
  const [version, setVersion] = useState(visit.updated_at)
  const deceased = patient.status === 'DECEASED'
  const [chosen, setChosen] = useState<Outcome | ''>('')
  // Décès déclaré ailleurs, même pendant la saisie : seule cette suite reste possible.
  const outcome = deceased ? 'DECEASED' : chosen
  const [notes, setNotes] = useState('')
  const [destination, setDestination] = useState('')
  const [diedAt, setDiedAt] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [doctorId, setDoctorId] = useState<string | null>(null)
  const [reason, setReason] = useState<string>(visit.reason)
  const [confirming, setConfirming] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const hospital = outcome === 'HOSPITALIZED'
  const admissions = usePatientAdmissions(patient.id, hospital)
  const current = admissions.data?.find((a) => ['REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED'].includes(a.status))
  const services = useWardServices(hospital ? visit.facility_id : '')
  const doctors = useDoctors(hospital ? visit.facility_id : '')
  const doctor = doctorId ?? (doctors.data?.some((d) => d.id === user?.userId) ? user!.userId : '')
  const cares = useCares(visit.id)
  const waiting = (cares.data ?? []).filter((c) => c.status === 'ORDERED')
  const loadError = hospital ? admissions.error ?? services.error ?? doctors.error : null
  const options = OUTCOMES.filter((o) => o !== 'MATERNITY' || patient.gender !== 'M')

  function submit(confirmed: boolean) {
    if (decide.isPending || blocked) return
    const issue = outcome === '' ? 'Choisissez la suite.'
      : outcome === 'TRANSFERRED' && destination.trim() === '' ? 'Indiquez l’établissement d’accueil.'
        : outcome === 'DECEASED' && diedAt === '' ? 'Indiquez la date et l’heure du décès.'
          : hospital && !admissions.data ? 'Patientez : la liste des hospitalisations se charge.'
            : hospital && !current && serviceId === '' ? 'Choisissez le service.'
              : hospital && !current && doctor === '' ? 'Choisissez le médecin responsable.'
                : hospital && !current && reason.trim() === '' ? 'Indiquez le motif de l’hospitalisation.' : null
    setFormError(issue)
    if (issue || outcome === '') return
    if (outcome === 'DECEASED' && !confirmed) return setConfirming(true)
    decide.mutate({
      visit: { id: visit.id, updatedAt: version },
      input: {
        outcome, notes, destination: outcome === 'TRANSFERRED' ? destination : undefined, diedAt: outcome === 'DECEASED' ? optionalTime(diedAt) : undefined,
        admission: hospital && !current ? { serviceId, doctorId: doctor, reason } : undefined,
      },
    }, {
      onSuccess: (r) => onDone(r.status === 'CLOSED' ? 'Suite enregistrée : le patient est déjà installé dans son lit, son passage est terminé.'
        : hospital ? 'Hospitalisation demandée. Le passage se termine quand le patient est installé dans son lit.'
          : `Suite enregistrée : ${OUTCOME_LABELS[outcome].toLowerCase()}. Le départ se confirme quand le patient quitte les urgences.`),
      onError: () => setConfirming(false),
    })
  }

  return (
    <Section title="Décider la suite" focusOnOpen>
      {waiting.length > 0 && <Notice tone="error">Soins prescrits pas encore notés : {waiting.map(careText).join(' ; ')}.</Notice>}
      <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(false) }}>
        <fieldset disabled={decide.isPending || confirming} className="grid gap-3 md:grid-cols-2">
          <SelectField label="Suite" value={outcome} placeholder="— choisir —" disabled={deceased}
            options={options.map((o) => ({ value: o, label: OUTCOME_LABELS[o] }))} onChange={(e) => setChosen(e.target.value as Outcome | '')} />
          {outcome === 'TRANSFERRED' && <TextField label="Établissement d’accueil" maxLength={200} value={destination} onChange={(e) => setDestination(e.target.value)} />}
          {outcome === 'DECEASED' && <TextField label="Date et heure du décès" type="datetime-local" value={diedAt} onChange={(e) => setDiedAt(e.target.value)} />}
          {hospital && loadError && <div className="md:col-span-2"><Notice tone="error">{loadError.message}</Notice></div>}
          {hospital && current && (
            <p className="text-sm text-slate-800 md:col-span-2">Une hospitalisation est déjà demandée ou en cours ({current.admission_number}, {current.serviceName}) : elle est reprise.</p>
          )}
          {hospital && admissions.data && !current && (
            <>
              <SelectField label="Service" value={serviceId} placeholder="— choisir —"
                options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
              <SelectField label="Médecin responsable" value={doctor} placeholder="— choisir —"
                options={(doctors.data ?? []).map((d) => ({ value: d.id, label: d.name }))} onChange={(e) => setDoctorId(e.target.value)} />
              <TextField label="Motif de l’hospitalisation" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </>
          )}
          {outcome === 'SURGERY' && (
            <p className="text-sm text-slate-800 md:col-span-2">
              L’intervention doit déjà être demandée. <Link to={`/bloc/demande?patient=${patient.id}`} target="_blank" className="underline">Demander une intervention (nouvel onglet)</Link>
            </p>
          )}
          <TextAreaField className="md:col-span-2" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}
            label={outcome === 'HOME' || outcome === 'AGAINST_ADVICE' ? 'Consignes pour la maison (quand revenir en urgence…)' : 'Remarques (facultatif)'} />
        </fieldset>
        <WriteError message={formError} error={decide.error} onResume={() => { setVersion(visit.updated_at); decide.reset() }} />
        {confirming ? (
          <div role="group" aria-label="Confirmer le décès" className="space-y-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
            <p className="font-semibold">
              Vous déclarez le décès de {visitName(patient)}, le {formatFullDateTime(optionalTime(diedAt) ?? '')}. Son dossier passera à « décédé ». En cas d’erreur, vous ou le médecin-chef pourrez corriger.
            </p>
            <div className="flex gap-2">
              <Button variant="module" disabled={decide.isPending || blocked} onClick={() => submit(true)}>Déclarer le décès</Button>
              <Button variant="outline" disabled={decide.isPending} onClick={() => setConfirming(false)}>Corriger</Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={decide.isPending || blocked}>Enregistrer la suite</Button>
            <Button variant="outline" disabled={decide.isPending} onClick={onClose}>Fermer</Button>
          </div>
        )}
      </form>
    </Section>
  )
}

/** Le médecin revient sur sa décision, tant que le patient n'est pas parti. */
export function RevokePanel({ record: { visit }, blocked, onDone, onClose }: PanelProps) {
  const revoke = useRevokeOutcome()
  const [version, setVersion] = useState(visit.updated_at)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <Section title="Annuler la décision" focusOnOpen>
      <p className="text-sm text-slate-700">
        Le patient redevient « pris en charge ».{visit.outcome === 'HOSPITALIZED' && ' Sa demande d’hospitalisation est annulée si elle vient de ce passage et s’il n’est pas encore installé.'}
      </p>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (revoke.isPending || blocked) return
        if (reason.trim() === '') return setFormError('Indiquez le motif.')
        setFormError(null)
        revoke.mutate({ visit: { id: visit.id, updatedAt: version }, reason }, { onSuccess: () => onDone('Décision annulée : le patient est de nouveau pris en charge.') })
      }}>
        <TextField label="Motif" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <WriteError message={formError} error={revoke.error} onResume={() => { setVersion(visit.updated_at); revoke.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="dark" disabled={revoke.isPending || blocked}>Annuler la décision</Button>
          <Button variant="outline" disabled={revoke.isPending} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

/** Décès déclaré par erreur : le patient encore là est de nouveau pris en charge ; parti, on note sa vraie suite. */
export function CorrectDeathPanel({ record: { visit }, blocked, onDone, onClose }: PanelProps) {
  const correct = useCorrectDeath()
  const gone = visit.status === 'CLOSED'
  return (
    <DeathCorrectionPanel version={visit.updated_at} blocked={blocked} pending={correct.isPending} error={correct.error} onReset={correct.reset}
      consequence={gone ? 'Le passage reste terminé, avec la vraie suite.' : 'Le patient redevient « pris en charge » : un médecin décidera la vraie suite.'}
      outcomes={gone ? { label: 'Vraie suite du passage', options: GONE_OUTCOMES.map((o) => ({ value: o, label: OUTCOME_LABELS[o] })) } : undefined}
      transfer="TRANSFERRED" onClose={onClose}
      onSubmit={({ version, reason, outcome, destination }) =>
        correct.mutateAsync({ visit: { id: visit.id, updatedAt: version }, input: { reason, outcome, destination } }).then((r) => onDone(correctionMessage(r)))} />
  )
}
const GONE_OUTCOMES: Outcome[] = ['HOME', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED']

/** Le patient quitte les urgences ; jamais bloqué par un soin oublié ni par un impayé. */
export function DeparturePanel({ record: { visit }, blocked, onDone, onClose }: PanelProps) {
  const depart = useConfirmDeparture()
  const [version, setVersion] = useState(visit.updated_at)
  const [at, setAt] = useState('')
  const cares = useCares(visit.id)
  const waiting = (cares.data ?? []).filter((c) => c.status === 'ORDERED')
  return (
    <Section title="Confirmer le départ" focusOnOpen>
      {waiting.length > 0 && (
        <Notice tone="error">
          Soins prescrits pas encore notés : {waiting.map(careText).join(' ; ')}. Notez-les avant le départ si vous le pouvez ; ils se notent encore pendant 24 heures.
        </Notice>
      )}
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (depart.isPending || blocked) return
        depart.mutate({ visit: { id: visit.id, updatedAt: version }, at: optionalTime(at) }, {
          onSuccess: (r) => onDone(`Départ confirmé.${r.open_cares ? ` Il reste ${r.open_cares} soin${r.open_cares > 1 ? 's' : ''} à noter ci-dessous.` : ''}`),
        })
      }}>
        <TextField className="max-w-xs" label="Heure du départ (vide = maintenant)" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        <WriteError message={null} error={depart.error} onResume={() => { setVersion(visit.updated_at); depart.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={depart.isPending || blocked}>Le patient est parti</Button>
          <Button variant="outline" disabled={depart.isPending} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}
