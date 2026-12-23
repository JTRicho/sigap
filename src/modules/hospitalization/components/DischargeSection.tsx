import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { useAddAddendum, useRequestId } from '../hooks/useStayRecord'
import type { Discharge } from '../types'
import { DISCHARGE_LABELS, formatFullDateTime, reportPath } from './hospitalizationDisplay'
import { Field, Section, TextAreaField, WriteError } from './Parts'

function AddendumForm({ dischargeId, onClose }: { dischargeId: string; onClose: () => void }) {
  const add = useAddAddendum()
  const request = useRequestId(add)
  const inFlight = useRef(false)
  const [content, setContent] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Avenant" className="space-y-2" onChange={request.onEdit} onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (content.trim() === '') return setFormError('Écrivez le texte de l’avenant.')
      setFormError(null)
      inFlight.current = true
      add.mutateAsync({ dischargeId, content, requestId: request.id }).then(onClose, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <TextAreaField label="Avenant (complète le compte rendu, sans le modifier)" rows={3} maxLength={2000} autoFocus
        disabled={add.isPending} value={content} onChange={(e) => setContent(e.target.value)} />
      <WriteError message={formError} error={add.error} onResume={() => add.reset()} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={add.isPending}>Signer l’avenant</Button>
        <Button variant="outline" disabled={add.isPending} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

/** Décision de sortie et compte rendu signés, avec leurs avenants ; les décisions annulées restent visibles. */
export function DischargeSection({ admissionId, discharges }: { admissionId: string; discharges: Discharge[] }) {
  const canDischarge = useCan('hospitalization.discharge')
  const [adding, setAdding] = useState(false)
  const signed = discharges.find((d) => d.status === 'SIGNED')
  const revoked = discharges.filter((d) => d.status === 'REVOKED')
  if (discharges.length === 0) return null
  return (
    <Section title="Sortie" aside={signed && <Link to={reportPath(admissionId)} className="underline">Compte rendu à imprimer</Link>}>
      {signed && (
        <>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label="Type de sortie" value={`${DISCHARGE_LABELS[signed.discharge_type]}${signed.destination ? ` : ${signed.destination}` : ''}`} />
            {signed.died_at && <Field label="Heure du décès" value={formatFullDateTime(signed.died_at)} />}
            <Field label="Signé" value={`${formatFullDateTime(signed.signed_at)} par ${signed.doctorName ?? '—'}`} />
            <div className="sm:col-span-2"><Field label="Diagnostic de sortie" value={signed.final_diagnosis} /></div>
            <div className="sm:col-span-2"><Field label="Compte rendu" value={signed.summary} /></div>
            {signed.follow_up_instructions && (
              <div className="sm:col-span-2"><Field label="Consignes et traitement à la maison" value={signed.follow_up_instructions} /></div>
            )}
            {signed.addenda.map((x) => (
              <div key={x.id} className="sm:col-span-2">
                <Field label={`Avenant du ${formatFullDateTime(x.created_at)}, ${x.authorName ?? '—'}`} value={x.content} />
              </div>
            ))}
          </dl>
          {canDischarge && (adding
            ? <AddendumForm dischargeId={signed.id} onClose={() => setAdding(false)} />
            : <Button variant="outline" onClick={() => setAdding(true)}>Ajouter un avenant</Button>)}
        </>
      )}
      {revoked.length > 0 && (
        <ul className="space-y-1 text-sm text-slate-600">
          {revoked.map((d) => (
            <li key={d.id}>
              <details>
                <summary>
                  Sortie annulée ({DISCHARGE_LABELS[d.discharge_type].toLowerCase()}, signée le {formatFullDateTime(d.signed_at)} par {d.doctorName ?? '—'})
                  {' '}: {d.revoke_reason}, par {d.revokedByName ?? '—'}
                </summary>
                {/* Le patient a pu garder ce papier : on doit pouvoir retrouver tout ce qu'il disait. */}
                <div className="space-y-1 whitespace-pre-wrap pl-4 line-through">
                  <p>{d.final_diagnosis}</p>
                  <p>{d.summary}</p>
                  {d.follow_up_instructions && <p>Consignes : {d.follow_up_instructions}</p>}
                  {d.addenda.map((x) => <p key={x.id}>Avenant du {formatFullDateTime(x.created_at)} : {x.content}</p>)}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
