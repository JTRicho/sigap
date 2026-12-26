import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useTimeline } from '../hooks/useTimeline'
import { DOCUMENT_KINDS, TIMELINE_GROUPS, documentOf, type RecordDocument } from './timelineDisplay'

const EVENTS = 500
const PAGE = 50

/** Documents du dossier : ordonnances signées et comptes rendus validés, à ouvrir puis imprimer. */
export function DocumentsSection({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const location = useLocation()
  const here = `${location.pathname}${location.search}`
  const [type, setType] = useState<RecordDocument['type'] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const { data, isPending, isError, error } = useTimeline(patientId, DOCUMENT_KINDS, EVENTS)
  const documents = (data ?? []).map((e) => documentOf(e, here)).filter((d) => d !== null).sort((a, b) => b.at.localeCompare(a.at))
  const types = [...new Set(documents.map((d) => d.type))]
  const matching = documents.filter((d) => type === null || d.type === type)
  const hidden = TIMELINE_GROUPS.filter((g) => g.kinds.some((k) => DOCUMENT_KINDS.includes(k))
    && !g.anyOf.some((code) => user?.permissions.includes(code)))
  return (
    <section aria-labelledby="documents-title" className="space-y-3">
      <div>
        <h3 id="documents-title" className="text-base font-semibold text-slate-800">Documents</h3>
        <p className="text-sm text-slate-600">
          Ordonnances signées et comptes rendus validés. Ouvrez un document puis « Imprimer » pour l’avoir sur papier ou l’enregistrer en PDF. Le compte rendu opératoire se lit dans la fiche de l’intervention.
        </p>
        {hidden.length > 0 && (
          <p className="text-xs text-slate-600">Votre profil ne permet pas de lire ici : {hidden.map((g) => g.label.toLowerCase()).join(', ')}.</p>
        )}
      </div>
      {types.length > 1 && (
        <div role="group" aria-label="Montrer seulement" className="flex flex-wrap gap-1.5">
          {[null, ...types].map((t) => (
            <button key={t ?? 'tout'} type="button" aria-pressed={t === type} onClick={() => { setType(t); setShown(PAGE) }}
              className={`min-h-8 rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-(--mod) ${
                t === type ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
              {t ?? 'Tout'}
            </button>
          ))}
        </div>
      )}
      {isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : matching.length === 0 ? (
        <p className="text-sm text-slate-600">Aucun document signé ou validé.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200 px-4 text-sm">
          {matching.slice(0, shown).map((d) => (
            <li key={d.key} className="py-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link to={d.to} className="font-semibold text-(--mod) underline">{d.title}</Link>
                <span className="font-mono text-xs text-slate-600">{d.number}</span>
                <span className="ml-auto text-xs text-slate-600">{[formatFullDayTime(d.at), d.author].filter(Boolean).join(' · ')}</span>
              </div>
              <p className="text-slate-800">{d.detail}</p>
            </li>
          ))}
        </ul>
      )}
      {matching.length > shown && <Button variant="outline" onClick={() => setShown(shown + PAGE)}>Voir plus ancien</Button>}
      {(data ?? []).length >= EVENTS && (
        <p className="text-xs text-slate-600">Seuls les documents les plus récents sont listés ici ; les plus anciens restent dans la chronologie.</p>
      )}
    </section>
  )
}
