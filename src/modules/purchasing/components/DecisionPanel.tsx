import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useDecideRequest, useRelatedRequests } from '../hooks/usePurchasing'
import type { Decision, PurchaseRequest } from '../types'
import { ErrorText, RequestStatusBadge } from './Parts'
import { acceptsOwnAmount, needsBoth, stillNeededAfter, type Decider } from './purchasingChecks'
import { formatFcfa, requestTotal } from './purchasingDisplay'

const RELATED_DAYS = 30

/** Demandes voisines : un gros achat découpé en petites demandes échapperait à la double validation. */
function RelatedRequests({ request }: { request: PurchaseRequest }) {
  const related = useRelatedRequests(request, RELATED_DAYS)
  if (related.isPending) return <p className="text-sm text-slate-600">Recherche des demandes récentes…</p>
  if (related.isError) return <ErrorText>Demandes récentes : {related.error.message}</ErrorText>
  if (related.data.length === 0) {
    return <p className="text-sm text-slate-700">Aucune autre demande récente de ce service ou de cette personne ({RELATED_DAYS} jours).</p>
  }
  // Une demande refusée ne sera pas achetée : on la montre sans la compter.
  const counted = related.data.filter((r) => r.status !== 'REFUSED')
  const together = counted.reduce((sum, r) => sum + r.estimated_total, request.estimated_total)
  return (
    <div className="space-y-2 text-sm">
      <h3 className="font-semibold">Autres demandes du même service ou de la même personne, sur {RELATED_DAYS} jours</h3>
      <ul className="space-y-1">
        {related.data.map((r) => (
          <li key={r.id}>
            <Link className="text-(--mod) underline" to={`/achats/demandes/${r.id}`}>{r.request_number}</Link>
            {' '}du {formatTimestampDate(r.requested_at)}, {requestTotal(r)} : {r.reason} <RequestStatusBadge status={r.status} />
          </li>
        ))}
      </ul>
      {counted.length > 0 && <p>Avec celle-ci{counted.length < related.data.length && ', sans les refusées'} : <strong>{formatFcfa(together)}</strong>.</p>}
      {counted.length < related.data.length && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-amber-950">
          Une demande proche a été refusée récemment. Vérifiez que celle-ci n’est pas la même, représentée.
        </p>
      )}
      {!needsBoth(request) && together >= request.approval_threshold && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-amber-950">
          Ensemble, ces demandes atteignent le seuil de {formatFcfa(request.approval_threshold)} à partir duquel deux accords sont
          nécessaires. Vérifiez qu’il ne s’agit pas d’un même achat découpé.
        </p>
      )}
    </div>
  )
}

const OTHER_CHOICES: { value: Decision; label: string; hint: string }[] = [
  { value: 'CHANGES_REQUESTED', label: 'Renvoyer au demandeur', hint: 'Il corrige puis la renvoie.' },
  { value: 'REFUSED', label: 'Refuser', hint: 'Définitif : il faudrait refaire une demande.' },
]

/** Décision du directeur financier ou du directeur. */
export function DecisionPanel({ request, me }: { request: PurchaseRequest; me: Decider }) {
  const decide = useDecideRequest()
  const [decision, setDecision] = useState<Decision | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // On décide sur la version qu'on a lue : si elle change à l'écran, il faut le dire et la faire relire.
  const [readVersion, setReadVersion] = useState(request.updated_at)
  const changed = readVersion !== request.updated_at && !decide.isPending
  const inFlight = useRef(false)
  const returned = request.status === 'CHANGES_REQUESTED'
  const unpriced = request.status === 'TO_PRICE'
  const own = acceptsOwnAmount(request, me)
  // Pour sa propre demande, le directeur ne parle qu'au titre de la direction.
  const next = stillNeededAfter(request, own ? { ...me, finance: false } : me)
  const choices = returned || unpriced ? OTHER_CHOICES.filter((c) => c.value === 'REFUSED') : [
    {
      value: 'APPROVED' as const, label: 'Valider',
      hint: `${next ? `Il faudra encore ${next}.` : 'Votre accord suffit : l’achat pourra se faire.'} Vous ne pourrez pas revenir dessus.`,
    },
    ...(own ? [] : OTHER_CHOICES),
  ]
  const message = error ?? decide.error?.message

  function send() {
    if (inFlight.current || changed) return
    if (!decision) return setError('Choisissez votre décision.')
    if (decision !== 'APPROVED' && !reason.trim()) return setError('Indiquez le motif, le demandeur le lira.')
    setError(null)
    inFlight.current = true
    decide.mutateAsync({ id: request.id, decision, reason, expectedUpdatedAt: readVersion })
      .then((saved) => {
        // Après son propre renvoi, la même personne garde la possibilité de refuser : écran neuf.
        setReadVersion(saved.updated_at)
        setDecision('')
        setReason('')
      }, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <section aria-labelledby="decision" className="space-y-3 rounded-sm border-2 border-(--mod) p-4">
      <h2 id="decision" className="font-semibold text-(--mod)">Votre décision</h2>
      {returned && <p className="text-sm">Cette demande a été renvoyée au demandeur. S’il ne répond plus, vous pouvez encore la refuser.</p>}
      {unpriced && <p className="text-sm">Les prix ne sont pas encore indiqués : la validation viendra après. Si cette demande n’est pas utile, vous pouvez déjà la refuser.</p>}
      {own && <p className="text-sm">C’est votre demande, mais le prix a été fixé par le responsable des achats : acceptez-vous ce montant ? Sinon, retirez la demande.</p>}
      <RelatedRequests request={request} />
      <form noValidate aria-label="Décision sur la demande" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        <fieldset disabled={decide.isPending} className="space-y-1 text-sm">
          <legend className="sr-only">Décision</legend>
          {choices.map((c) => (
            <label key={c.value} className="flex items-baseline gap-2">
              <input type="radio" name="decision" value={c.value} checked={decision === c.value} onChange={() => setDecision(c.value)} />
              <span><strong>{c.label}</strong> <span className="text-slate-600">{c.hint}</span></span>
            </label>
          ))}
        </fieldset>
        <TextAreaField label={decision === 'APPROVED' || decision === '' ? 'Remarque (facultative pour valider)' : 'Motif (le demandeur le lira)'}
          rows={2} maxLength={300} className="max-w-2xl" value={reason} disabled={decide.isPending} onChange={(e) => setReason(e.target.value)} />
        {message && !changed && <ErrorText>{message}</ErrorText>}
        {changed ? (
          <div role="status" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>La demande a changé depuis que vous l’avez ouverte. Relisez les articles et le montant ci-dessus avant de décider.</p>
            <Button variant="outline" onClick={() => { setReadVersion(request.updated_at); setDecision(''); decide.reset() }}>J’ai relu la demande</Button>
          </div>
        ) : (
          <Button type="submit" variant="module" disabled={decide.isPending}>{decide.isPending ? 'Envoi…' : 'Enregistrer ma décision'}</Button>
        )}
      </form>
    </section>
  )
}
