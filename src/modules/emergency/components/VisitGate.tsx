import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { Notice, StaleNotice } from '@/modules/hospitalization/components/Parts'
import { useBoard } from '../hooks/useEmergency'
import type { BoardRow } from '../types'
import { visitName, visitSexAge } from './emergencyDisplay'
import { LevelBadge } from './Parts'

/** Écran d'un passage en cours : charge le passage et montre de quel patient il s'agit. */
export function VisitGate({ title, children }: { title: string; children: (row: BoardRow) => ReactNode }) {
  const { visitId = '' } = useParams()
  const { user } = useAuth()
  const board = useBoard(user?.facilityId ?? '')
  const current = board.data?.find((r) => r.visit_id === visitId)
  // Passage terminé pendant la saisie : on garde l'écran, la base expliquera au moment d'enregistrer.
  const [seen, setSeen] = useState<BoardRow>()
  if (current && current !== seen) setSeen(current)
  const row = current ?? (seen?.visit_id === visitId ? seen : undefined)
  return (
    <ModulePage color="emergency" title={title} icon="alert">
      {row ? (
        <div key={visitId} className="space-y-5">
          <div>
            <h2 className="flex flex-wrap items-center gap-3 text-2xl font-light text-(--mod)">
              {visitName(row)} <LevelBadge level={row.triage_level} name={row.triage_name} />
            </h2>
            <p className="text-sm text-slate-700">
              {visitSexAge(row)} · <span className="font-mono">{row.patient_number}</span> · <span className="font-mono">{row.visit_number}</span> · {row.reason}
            </p>
          </div>
          <StaleNotice query={board} />
          {children(row)}
        </div>
      ) : board.isError ? <Notice tone="error">{board.error.message}</Notice>
        // Arrivée tout juste enregistrée : le tableau en mémoire ne la connaît pas encore.
        : board.fetchStatus !== 'idle' ? <p className="text-slate-600">Chargement…</p>
          : <p className="text-slate-700">Ce patient n’est plus aux urgences. <Link to="/urgences" className="underline">Retour au tableau</Link></p>}
    </ModulePage>
  )
}
