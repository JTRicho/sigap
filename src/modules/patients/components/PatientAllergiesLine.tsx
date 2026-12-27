import { useCan } from '@/core/auth/useAuth'
import { formatTimestampDate } from '@/core/format/dates'
import { useMedicalSummary } from '../hooks/useMedicalSummary'
import { MENTION_SOURCES } from '../medicalTypes'
import { allergyState, usefulMentions } from './medicalDisplay'

/**
 * Rappel des allergies du DOSSIER du patient, à placer sur tout écran où l'on prescrit ou soigne.
 * `document` : numéro du séjour, du passage ou de l'intervention affiché, dont l'écran montre déjà les
 * allergies ; seul ce que le dossier sait de plus est alors rappelé.
 */
export function PatientAllergiesLine({ patientId, document }: { patientId: string; document?: string }) {
  const canView = useCan('patient.view_medical')
  const { data, isPending, isError } = useMedicalSummary(patientId, canView)
  if (!canView) return null
  if (isPending) return <p className="text-sm text-slate-600">Allergies : chargement…</p>
  if (isError) return <p role="alert" className="text-sm font-semibold text-red-800">Allergies illisibles : vérifiez avant de prescrire ou de soigner.</p>
  const state = allergyState(data)
  const mentions = usefulMentions(data, 'ALLERGIES').filter((m) => m.document_number !== document)
  if (document && state.kind !== 'KNOWN' && mentions.length === 0) return null
  return (
    <div className="space-y-1 text-sm">
      {state.kind === 'KNOWN' ? (
        <p className="rounded-sm border border-red-300 bg-red-50 px-3 py-1.5 font-semibold text-red-900">
          {document ? 'Dossier du patient, allergies : ' : 'Allergies : '}{state.allergies.map((a) => a.substance + (a.severity === 'SEVERE' ? ' (grave)' : '')).join(', ')}
        </p>
      ) : document ? null : state.kind === 'NONE' ? (
        <p className="text-slate-700">Aucune allergie connue (demandé le {formatTimestampDate(state.since)}).</p>
      ) : (
        <p className="font-semibold text-amber-900">Allergies non renseignées : posez la question avant de prescrire ou de soigner.</p>
      )}
      {mentions.length > 0 && (
        <p className="font-semibold text-amber-900">
          Noté {MENTION_SOURCES[mentions[0].source] ?? 'ailleurs'} : « {mentions[0].content} »
          {mentions.length > 1 && ` (et ${mentions.length - 1} autre${mentions.length > 2 ? 's' : ''})`}. À reporter dans le résumé.
        </p>
      )}
    </div>
  )
}
