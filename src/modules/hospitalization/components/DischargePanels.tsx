import { useEffect, useRef, useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { useConfirmDeparture, useCorrectAdmissionTime, useCorrectDeath, useOrderDischarge, useRevokeDischarge, useStayRecord } from '../hooks/useStayRecord'
import type { DischargeType } from '../types'
import { DeathCorrectionPanel } from './DeathCorrection'
import { correctionMessage } from './deathCorrectionRules'
import { DISCHARGE_LABELS, formatFullDateTime, optionalTime } from './hospitalizationDisplay'
import { Notice, Section, TextAreaField, WriteError } from './Parts'
import type { PanelProps } from './StayActions'

/** Le médecin décide la sortie et signe le compte rendu, après relecture. */
export function OrderDischargePanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const deceased = detail.patient?.status === 'DECEASED'
  const order = useOrderDischarge()
  const [version, setVersion] = useState(a.updated_at)
  const [chosen, setType] = useState<DischargeType | ''>('')
  // Décès déclaré ailleurs (bloc, maternité), même pendant la rédaction : seul le décès peut être signé.
  const type = deceased ? 'DECEASED' : chosen
  const [destination, setDestination] = useState('')
  const [diedAt, setDiedAt] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [summary, setSummary] = useState('')
  const [followUp, setFollowUp] = useState('')
  // Relecture valable seulement pour le type relu : si un décès est déclaré entre-temps, on recommence.
  const [reviewed, setReviewed] = useState<DischargeType | null>(null)
  const review = reviewed !== null && reviewed === type
  const [leaving, setLeaving] = useState(false)
  const reviewBox = useRef<HTMLDivElement>(null)
  useEffect(() => { if (review) reviewBox.current?.focus() }, [review])
  const written = [diagnosis, summary, followUp].some((t) => t.trim() !== '')
  const [formError, setFormError] = useState<string | null>(null)
  const name = detail.patient ? patientFullName(detail.patient) : ''

  function check() {
    if (type === '') return setFormError('Indiquez le type de sortie.')
    if (type === 'TRANSFERRED' && destination.trim() === '') return setFormError('Indiquez l’établissement d’accueil.')
    if (type === 'DECEASED' && diedAt === '') return setFormError('Indiquez la date et l’heure du décès.')
    if (diagnosis.trim() === '') return setFormError('Indiquez le diagnostic de sortie.')
    if (summary.trim() === '') return setFormError('Rédigez le compte rendu de sortie.')
    setFormError(null)
    order.reset()
    setReviewed(type)
  }
  function sign() {
    if (order.isPending || type === '') return
    order.mutate({
      admission: { id: a.id, updatedAt: version },
      input: {
        type, diagnosis, summary,
        // Champ caché pour un décès : ce qui y était écrit ne part pas.
        followUp: type === 'DECEASED' ? '' : followUp,
        destination: type === 'TRANSFERRED' ? destination : '',
        diedAt: type === 'DECEASED' ? optionalTime(diedAt) : undefined,
      },
    }, {
      onSuccess: () => onDone(type === 'DECEASED'
        ? 'Décès enregistré et compte rendu signé. L’infirmier confirme ensuite que le lit est libéré.'
        : 'Sortie décidée et compte rendu signé. L’infirmier confirme ensuite le départ.'),
      onError: () => setReviewed(null),
    })
  }

  return (
    <Section title="Décider la sortie" focusOnOpen>
      {/* Le formulaire reste affiché pendant la relecture : on vérifie ce qu'on signe. */}
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!review) check() }}>
        <fieldset disabled={review} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <SelectField label="Type de sortie" value={type} placeholder="— choisir —" disabled={deceased || review}
              options={(Object.keys(DISCHARGE_LABELS) as DischargeType[]).map((t) => ({ value: t, label: DISCHARGE_LABELS[t] }))}
              onChange={(e) => setType(e.target.value as DischargeType | '')} />
            {type === 'TRANSFERRED' && (
              <TextField label="Établissement d’accueil" maxLength={200} value={destination} onChange={(e) => setDestination(e.target.value)} />
            )}
            {type === 'DECEASED' && (
              <TextField label="Date et heure du décès" type="datetime-local" value={diedAt} onChange={(e) => setDiedAt(e.target.value)} />
            )}
          </div>
          <TextField label="Diagnostic de sortie" maxLength={500} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
          <TextAreaField label="Compte rendu (évolution, traitements reçus, état à la sortie)" rows={8} maxLength={5000}
            value={summary} onChange={(e) => setSummary(e.target.value)} />
          {type !== 'DECEASED' && (
            <TextAreaField label="Consignes et traitement à la maison (facultatif)" rows={4} maxLength={2000}
              placeholder="Médicaments à prendre, date du prochain rendez-vous, quand revenir en urgence"
              value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          )}
        </fieldset>
        <WriteError message={formError} error={order.error} onResume={() => { setVersion(a.updated_at); order.reset() }} />
        {review ? (
          <div ref={reviewBox} tabIndex={-1} role="group" aria-label="Relecture" className="space-y-3 outline-none rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
            <p className="font-semibold">
              {type === 'DECEASED'
                ? `Vous déclarez le décès de ${name}, le ${formatFullDateTime(optionalTime(diedAt) ?? '')}. Son dossier passera à « décédé ». En cas d’erreur, vous ou le médecin-chef pourrez corriger.`
                : `Relisez avant de signer pour ${name}. Une fois signé, le compte rendu se complète par un avenant, il ne se modifie plus.`}
            </p>
            <p>Type de sortie : {DISCHARGE_LABELS[type]}{type === 'TRANSFERRED' && ` (${destination.trim()})`}.</p>
            {type !== 'DECEASED' && followUp.trim() === '' && (
              <p className="font-semibold text-amber-900">Aucune consigne ni traitement à la maison n’est écrit : le patient partira sans.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="module" disabled={order.isPending} onClick={sign}>
                {type === 'DECEASED' ? 'Déclarer le décès et signer' : 'Signer la sortie'}
              </Button>
              <Button variant="outline" disabled={order.isPending} onClick={() => setReviewed(null)}>Corriger</Button>
            </div>
          </div>
        ) : leaving ? (
          <div role="group" aria-label="Fermer sans signer" className="space-y-2 text-sm">
            <p className="font-semibold">Le texte écrit n’est pas enregistré. Fermer et le perdre ?</p>
            <div className="flex gap-2">
              <Button variant="dark" onClick={onClose}>Fermer et perdre le texte</Button>
              <Button variant="outline" onClick={() => setLeaving(false)}>Continuer la rédaction</Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button type="submit" variant="module">Relire avant de signer</Button>
            <Button variant="outline" onClick={() => (written ? setLeaving(true) : onClose())}>Fermer</Button>
          </div>
        )}
      </form>
    </Section>
  )
}

export function RevokeDischargePanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const revoke = useRevokeDischarge()
  const [version, setVersion] = useState(a.updated_at)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <Section title="Annuler la sortie" focusOnOpen>
      <p className="text-sm text-slate-700">Le patient reste hospitalisé dans son lit. Le compte rendu signé est gardé, barré ; il faudra en signer un autre.</p>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (revoke.isPending) return
        if (reason.trim() === '') return setFormError('Indiquez le motif.')
        setFormError(null)
        revoke.mutate({ admission: { id: a.id, updatedAt: version }, reason },
          { onSuccess: () => onDone('Sortie annulée : le patient reste hospitalisé.') })
      }}>
        <TextAreaField label="Motif" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <WriteError message={formError} error={revoke.error} onResume={() => { setVersion(a.updated_at); revoke.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="dark" disabled={revoke.isPending}>Annuler la sortie</Button>
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

export function DeparturePanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const depart = useConfirmDeparture()
  const [version, setVersion] = useState(a.updated_at)
  const [at, setAt] = useState('')
  const bed = detail.beds.find((b) => b.status === 'ACTIVE')?.bedCode
  const signed = useStayRecord(a.id).data?.discharges.find((d) => d.status === 'SIGNED')
  const dead = signed?.discharge_type === 'DECEASED'
  return (
    <Section title="Confirmer le départ" focusOnOpen>
      {detail.patient && (
        <p className="text-base font-semibold text-slate-900">
          {patientFullName(detail.patient)}
          <span className="block text-sm font-normal text-slate-700">
            {detail.patient.patient_number}{signed && ` · ${DISCHARGE_LABELS[signed.discharge_type]}`}{signed?.destination && ` : ${signed.destination}`}
          </span>
        </p>
      )}
      <p className="text-sm text-slate-700">
        À faire quand {dead ? 'le corps' : 'le patient'} a quitté le lit{bed ? ` ${bed}` : ''}. Le séjour se termine et le lit part au nettoyage : cela ne s’annule pas.
        Un impayé ne bloque pas le départ.
      </p>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (depart.isPending) return
        depart.mutate({ admission: { id: a.id, updatedAt: version }, at: optionalTime(at) },
          { onSuccess: () => onDone(`Départ confirmé.${bed ? ` Le lit ${bed} est à nettoyer.` : ''}`) })
      }}>
        <TextField label="Heure du départ (vide = maintenant)" type="datetime-local" className="max-w-xs" value={at} onChange={(e) => setAt(e.target.value)} />
        <WriteError message={null} error={depart.error} onResume={() => { setVersion(a.updated_at); depart.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={depart.isPending}>Confirmer le départ</Button>
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

/** Décès déclaré par erreur : le séjour continue, ou la vraie sortie est signée si le lit est déjà libéré. */
export function CorrectDeathPanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const correct = useCorrectDeath()
  const gone = a.status === 'DISCHARGED'
  return (
    <DeathCorrectionPanel version={a.updated_at} pending={correct.isPending} error={correct.error} onReset={correct.reset} report={gone}
      consequence={gone ? 'Le séjour reste terminé ; vous signez la vraie sortie et son compte rendu.' : 'La sortie par décès est annulée et le séjour continue.'}
      outcomes={gone ? {
        label: 'Vrai type de sortie',
        options: (Object.keys(DISCHARGE_LABELS) as DischargeType[]).filter((t) => t !== 'DECEASED').map((t) => ({ value: t, label: DISCHARGE_LABELS[t] })),
      } : undefined}
      transfer="TRANSFERRED" onClose={onClose}
      onSubmit={({ version, ...input }) =>
        correct.mutateAsync({ admission: { id: a.id, updatedAt: version }, input }).then((r) => onDone(correctionMessage(r)))} />
  )
}

/** Patient installé avant que quelqu'un ne le note : on avance l'heure, jamais l'inverse. */
export function CorrectTimePanel({ detail, onDone, onClose }: PanelProps) {
  const a = detail.admission
  const correct = useCorrectAdmissionTime()
  const [version, setVersion] = useState(a.updated_at)
  const [at, setAt] = useState('')
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <Section title="Corriger l’heure d’installation" focusOnOpen>
      <Notice tone="info">
        Heure enregistrée : {a.admitted_at ? formatFullDateTime(a.admitted_at) : '—'}. Vous pouvez seulement indiquer une heure plus tôt. Le nombre de nuits à payer peut changer.
      </Notice>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (correct.isPending) return
        const when = optionalTime(at)
        if (!when) return setFormError('Indiquez la vraie heure d’installation.')
        if (a.admitted_at && Date.parse(when) >= Date.parse(a.admitted_at)) {
          return setFormError(`Indiquez une heure plus tôt que celle enregistrée (${formatDayTime(a.admitted_at)}).`)
        }
        if (reason.trim() === '') return setFormError('Indiquez le motif.')
        setFormError(null)
        correct.mutate({ admission: { id: a.id, updatedAt: version }, at: when, reason },
          { onSuccess: () => onDone('Heure d’installation corrigée.') })
      }}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Vraie heure d’installation" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          <TextField label="Motif de la correction" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <WriteError message={formError} error={correct.error} onResume={() => { setVersion(a.updated_at); correct.reset() }} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={correct.isPending}>Corriger l’heure</Button>
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}
