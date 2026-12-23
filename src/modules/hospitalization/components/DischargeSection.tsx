import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { useAddAddendum } from '../hooks/useStayRecord'
import type { Discharge } from '../types'
import { DISCHARGE_LABELS, formatFullDateTime, reportPath } from './hospitalizationDisplay'
import { Field, Section, TextAreaField, WriteError } from './Parts'

function AddendumForm({ dischargeId, known, onClose }: { dischargeId: string; known: number; onClose: () => void }) {
  const add = useAddAddendum()
  const [content, setContent] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  // Réponse perdue (réseau) : l'avenant est peut-être déjà enregistré, on le fait vérifier.
  const [before] = useState(known)
  return (
    <form noValidate aria-label="Avenant" className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (add.isPending) return
      if (content.trim() === '') return setFormError('Écrivez le texte de l’avenant.')
      setFormError(null)
      add.mutate({ dischargeId, content }, { onSuccess: onClose })
    }}>
      <TextAreaField label="Avenant (complète le compte rendu, sans le modifier)" rows={3} maxLength={2000} autoFocus
        value={content} onChange={(e) => setContent(e.target.value)} />
      <WriteError message={formError} error={add.error} onResume={() => add.reset()} />
      {add.isError && known > before && (
        <p className="text-sm text-amber-900">Un avenant vient d’être ajouté : vérifiez ci-dessus que ce n’est pas le vôtre avant de recommencer.</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={add.isPending}>Signer l’avenant</Button>
        <Button variant="outline" onClick={onClose}>Fermer</Button>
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
            ? <AddendumForm dischargeId={signed.id} known={signed.addenda.length} onClose={() => setAdding(false)} />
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
                <p className="whitespace-pre-wrap pl-4 line-through">{d.final_diagnosis}{'\n'}{d.summary}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
