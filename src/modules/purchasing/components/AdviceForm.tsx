import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useAdviseRequest } from '../hooks/usePurchasing'
import type { Opinion } from '../types'
import { ErrorText } from './Parts'

const CHOICES: { value: Opinion; label: string; hint: string }[] = [
  { value: 'FAVORABLE', label: 'Avis favorable', hint: 'La demande est transmise au directeur, qui approuve ou non l’achat.' },
  { value: 'UNFAVORABLE', label: 'Avis défavorable', hint: 'La demande est transmise quand même au directeur, avec votre avis.' },
  { value: 'CHANGES_REQUESTED', label: 'Renvoyer au demandeur', hint: 'Il corrige, puis la demande vous revient.' },
]

/** Avis motivé du médecin-chef (articles médicaux) ou du directeur financier (articles non médicaux). */
export function AdviceForm({ requestId, requestNumber, round }: { requestId: string; requestNumber: string; round: number }) {
  const advise = useAdviseRequest()
  const director = useCan('purchasing.approve_high')
  const [opinion, setOpinion] = useState<Opinion | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // On donne un avis sur la version qu'on a lue : si elle change à l'écran, il faut la faire relire.
  const [readRound, setReadRound] = useState(round)
  const changed = readRound !== round && !advise.isPending
  const inFlight = useRef(false)
  const message = error ?? advise.error?.message

  function send() {
    if (inFlight.current || changed) return
    if (!opinion) return setError('Choisissez votre avis.')
    if (!reason.trim()) return setError('Un avis est motivé : écrivez pourquoi, le directeur et le demandeur le liront.')
    setError(null)
    inFlight.current = true
    advise.mutateAsync({ id: requestId, opinion, reason, expectedRound: readRound })
      // Seulement après un échec : enregistré, l'avis ne repart pas pendant la relecture.
      .catch(() => { inFlight.current = false })
  }

  if (advise.isSuccess) return <p role="status" className="text-sm">Votre avis est enregistré.</p>
  return (
    <form noValidate aria-label={`Avis sur la demande ${requestNumber}`} className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
      {director && <p className="text-sm">Vous êtes aussi directeur : si vous donnez l’avis, c’est un autre directeur qui devra approuver l’achat.</p>}
      <fieldset disabled={advise.isPending} className="space-y-1 text-sm">
        <legend className="sr-only">Avis</legend>
        {CHOICES.map((c) => (
          <label key={c.value} className="flex items-baseline gap-2">
            <input type="radio" name={`avis-${requestId}`} value={c.value} checked={opinion === c.value} onChange={() => setOpinion(c.value)} />
            <span><strong>{c.label}</strong> <span className="text-slate-600">{c.hint}</span></span>
          </label>
        ))}
      </fieldset>
      <TextAreaField label={opinion === 'CHANGES_REQUESTED' ? 'Ce que le demandeur doit corriger' : 'Motif de votre avis (le directeur et le demandeur le liront)'}
        rows={2} maxLength={300} className="max-w-2xl" value={reason} disabled={advise.isPending} onChange={(e) => setReason(e.target.value)} />
      {message && !changed && <ErrorText>{message}</ErrorText>}
      {changed ? (
        <div role="status" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>La demande a changé depuis que vous l’avez ouverte. Relisez-la avant de donner votre avis.</p>
          <Button variant="outline" onClick={() => { setReadRound(round); setOpinion(''); setError(null); advise.reset() }}>J’ai relu la demande</Button>
        </div>
      ) : (
        <Button type="submit" variant="module" disabled={advise.isPending}>{advise.isPending ? 'Envoi…' : 'Enregistrer mon avis'}</Button>
      )}
    </form>
  )
}
