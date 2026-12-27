import { useState, type FormEvent } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useBodyRelease, useDecideBodyRelease, useRecordBodyRelease } from '../hooks/useBodyRelease'
import type { ReleaseDecision } from '../services/bodyReleaseService'
import { formatFcfa } from './money'

const DECISIONS: Record<ReleaseDecision, { open: string; help: string; submit: string }> = {
  approve: {
    open: 'Autoriser le retrait sans attendre le paiement',
    help: 'La famille pourra retirer le corps tout de suite. La somme reste due : elle n’est pas effacée.',
    submit: 'Autoriser le retrait',
  },
  withdraw: { open: 'Retirer cet accord', help: 'Le retrait sera de nouveau bloqué jusqu’au paiement.', submit: 'Retirer l’accord' },
  cancel: { open: 'Annuler ce retrait, noté par erreur', help: 'À faire seulement si le corps n’est pas parti, ou si le dossier n’est pas le bon.', submit: 'Annuler le retrait' },
}

function DecisionForm({ patientId, facilityId, decision, onClose }: { patientId: string; facilityId: string; decision: ReleaseDecision; onClose: () => void }) {
  const decide = useDecideBodyRelease()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const text = DECISIONS[decision]
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif.')
    setLocalError(null)
    decide.mutateAsync({ patientId, facilityId, decision, reason }).then(onClose).catch(() => undefined) // le refus s'affiche via decide.error
  }
  const message = localError ?? decide.error?.message
  return (
    <form noValidate onSubmit={submit} className="mt-3 max-w-lg space-y-2">
      <p className="text-sm text-slate-700">{text.help}</p>
      <TextField label="Motif" autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={decide.isPending}>{text.submit}</Button>
        <Button variant="outline" onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

function RecordForm({ patientId, facilityId, onClose }: { patientId: string; facilityId: string; onClose: () => void }) {
  const record = useRecordBodyRelease()
  const [receivedBy, setReceivedBy] = useState('')
  const [relationship, setRelationship] = useState('')
  const [identityDocument, setIdentityDocument] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (![receivedBy, relationship, identityDocument].every((v) => v.trim())) {
      return setLocalError('Indiquez qui reçoit le corps, son lien avec le défunt et sa pièce d’identité.')
    }
    setLocalError(null)
    record.mutateAsync({ patientId, facilityId, receivedBy, relationship, identityDocument }).then(onClose).catch(() => undefined)
  }
  const message = localError ?? record.error?.message
  return (
    <form noValidate onSubmit={submit} className="mt-3 max-w-lg space-y-3">
      <p className="text-sm text-slate-700">À enregistrer au moment où le corps est remis. Vérifiez la pièce d’identité.</p>
      <TextField label="Personne qui reçoit le corps" autoFocus value={receivedBy} maxLength={150} onChange={(e) => setReceivedBy(e.target.value)} />
      <TextField label="Lien avec le défunt (fils, épouse, pompes funèbres…)" value={relationship} maxLength={100} onChange={(e) => setRelationship(e.target.value)} />
      <TextField label="Pièce d’identité (type et numéro)" value={identityDocument} maxLength={100} onChange={(e) => setIdentityDocument(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer le retrait</Button>
        <Button variant="outline" onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

/** Fiche d'un patient décédé : le retrait du corps attend le paiement, ou l'accord de la direction. */
export function BodyReleaseCard({ patientId }: { patientId: string }) {
  const facilityId = useAuth().user?.facilityId ?? ''
  const canDecide = useCan('billing.grant_waiver')
  const canUpdate = useCan('patient.update')
  const canManageBeds = useCan('hospitalization.manage_beds')
  const { data, isPending, isError, error } = useBodyRelease(patientId, facilityId)
  const [form, setForm] = useState<ReleaseDecision | 'record' | null>(null)
  if (!isPending && !isError && !data) return null
  const close = () => setForm(null)
  const blocked = !!data && data.to_settle && !data.approval && !data.release

  return (
    <section aria-labelledby="body-release-title" className={`rounded-sm border p-4 ${blocked ? 'border-amber-300 bg-amber-50' : 'border-slate-200'}`}>
      <h3 id="body-release-title" className="text-base font-semibold text-slate-800">Retrait du corps</h3>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data && (
        <div className="mt-2 text-sm text-slate-900">
          {data.release ? (
            <p>
              Corps remis le {formatDayTime(data.release.released_at)} à <strong>{data.release.received_by}</strong> ({data.release.relationship})
              {data.release.released_by_name && `, par ${data.release.released_by_name}`}.
            </p>
          ) : blocked ? (
            <p>
              <strong>Bloqué : tout n’est pas encore réglé.</strong>{' '}
              {data.maternal
                ? 'Mère décédée : voir avec la direction avant de solliciter la famille.'
                : 'La famille passe à la caisse. Sinon, le directeur ou le directeur financier peut donner son accord.'}
            </p>
          ) : data.to_settle && data.approval ? (
            <p>
              <strong>Autorisé</strong> par {data.approval.approved_by_name ?? 'la direction'} le {formatDayTime(data.approval.approved_at)}, avant le paiement.
              {data.approval.reason && ` Motif : ${data.approval.reason}.`}
            </p>
          ) : (
            <p>Rien à régler sur ce dossier : le corps peut être remis à la famille.</p>
          )}
          {data.amount_due !== null && data.amount_due > 0 && <p className="mt-1">Reste dû sur les factures : <strong className="font-mono">{formatFcfa(data.amount_due)}</strong>{data.other_site && ', dont une partie sur un autre site'}</p>}
          {data.unbilled && data.unbilled.length > 0 && <p className="mt-1">Pas encore facturé : {data.unbilled.join(', ')}.</p>}

          {form === 'record' ? (
            <RecordForm patientId={patientId} facilityId={facilityId} onClose={close} />
          ) : form ? (
            <DecisionForm patientId={patientId} facilityId={facilityId} decision={form} onClose={close} />
          ) : (
            <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
              {!data.release && !blocked && (canUpdate || canManageBeds) && <Button variant="module" onClick={() => setForm('record')}>Enregistrer le retrait du corps</Button>}
              {canDecide && blocked && <Button variant="module" onClick={() => setForm('approve')}>{DECISIONS.approve.open}</Button>}
              {canDecide && !data.release && data.approval && <Button variant="outline" onClick={() => setForm('withdraw')}>{DECISIONS.withdraw.open}</Button>}
              {canDecide && data.release && <Button variant="outline" onClick={() => setForm('cancel')}>{DECISIONS.cancel.open}</Button>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
