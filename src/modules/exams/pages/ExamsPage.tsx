import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { useImagingResults } from '@/modules/imaging/hooks/useImaging'
import type { ImagingToRead } from '@/modules/imaging/types'
import { useLabResults } from '@/modules/laboratory/hooks/useLab'
import type { LabResultsToSee } from '@/modules/laboratory/types'
import { ImagingDetail, LabDetail } from '../components/details'
import { ExamSection } from '../components/ExamList'

const ALARM = 'whitespace-nowrap rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white'

function Pending({ count }: { count: number }) {
  return count > 0 ? <span className="block text-xs text-slate-600">{count} examen{count > 1 ? 's' : ''} encore en cours</span> : null
}

function LabSummary({ row: r }: { row: LabResultsToSee }) {
  return (
    <>
      {r.validated_tests.join(', ')} {r.critical && <span className={ALARM}>Valeur critique</span>}
      {r.not_done_tests.length > 0 && <span className="block text-xs text-slate-700">Non réalisé : {r.not_done_tests.join(', ')}</span>}
      <Pending count={r.pending_count} />
    </>
  )
}

function ImagingSummary({ row: r }: { row: ImagingToRead }) {
  return (
    <>
      {r.retracted.length > 0 && <span className="block font-semibold text-red-800">Compte rendu ANNULÉ : {r.retracted.join(' ; ')}</span>}
      {r.validated.map((v) => (
        <span key={v.label} className="block">{v.label} {v.critical && <span className={ALARM}>Résultat grave</span>}{' '}
          {v.corrected && <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Nouvelle version</span>}</span>
      ))}
      {r.not_done.length > 0 && <span className="block text-xs text-slate-700">Non réalisé : {r.not_done.join(' ; ')}</span>}
      <Pending count={r.pending_count} />
    </>
  )
}

interface OwnProps { facilityId: string; userId: string }

function Biology({ facilityId, userId }: OwnProps) {
  const [showSeen, setShowSeen] = useState(false)
  const toRead = useLabResults(facilityId, userId, false)
  const seen = useLabResults(facilityId, userId, true, showSeen)
  return (
    <ExamSection id="biologie" title="Biologie" color="lab" icon="flask" toRead={toRead} seen={seen} showSeen={showSeen} onShowSeen={setShowSeen}
      alarming={(r) => r.critical} summary={(r) => <LabSummary row={r} />} detail={(id) => <LabDetail key={id} orderId={id} />} />
  )
}

function Radiology({ facilityId, userId }: OwnProps) {
  const [showSeen, setShowSeen] = useState(false)
  const toRead = useImagingResults(facilityId, userId, false)
  const seen = useImagingResults(facilityId, userId, true, showSeen)
  return (
    <ExamSection id="radiologie" title="Radiologie" color="imaging" icon="scan" toRead={toRead} seen={seen} showSeen={showSeen} onShowSeen={setShowSeen}
      alarming={(r) => r.retracted.length > 0 || r.validated.some((v) => v.critical)} summary={(r) => <ImagingSummary row={r} />}
      detail={(id) => <ImagingDetail key={id} orderId={id} />} />
  )
}

/** Résultats des examens que la personne a demandés : la biologie d'un côté, la radiologie de l'autre. */
export function ExamsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const userId = user?.userId ?? ''
  const lab = useCan('lab.request')
  const imaging = useCan('imaging.request')
  return (
    <ModulePage color="lab" title="Examens : résultats de mes demandes" icon="flask">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="max-w-5xl space-y-8">
          {lab && <Biology facilityId={facilityId} userId={userId} />}
          {imaging && <Radiology facilityId={facilityId} userId={userId} />}
          <p className="text-sm text-slate-700">
            Cliquez sur une ligne pour lire le résultat. Les examens demandés par vos confrères se lisent dans le dossier de chaque patient. Pour demander un
            examen, ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>) ou sa consultation.
          </p>
        </div>
      )}
    </ModulePage>
  )
}
