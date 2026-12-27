import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { CorrectedDeathNotice, DeathCorrectionPanel } from '@/modules/hospitalization/components/DeathCorrection'
import { correctionMessage, useCanCorrectDeath } from '@/modules/hospitalization/components/deathCorrectionRules'
import { useCorrectDeath } from '../hooks/useMaternity'
import type { Delivery, DeliveryDetail, NewbornOutcome } from '../types'
import { CANCEL_TYPE_LABELS, DESTINATION_LABELS, NEWBORN_OUTCOME_LABELS } from './maternityDisplay'
import { Notice } from './Parts'

/** La mère, ou un enfant (newbornId) : bouton, puis formulaire. */
function Correction({ delivery, newbornId, who, consequence, label, options, onDone }: {
  delivery: Delivery
  newbornId?: string
  who: string
  consequence: string
  label: string
  options: { value: string; label: string }[]
  onDone: (message: string) => void
}) {
  const correct = useCorrectDeath(delivery.id)
  const [open, setOpen] = useState(false)
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Corriger le décès de {who} déclaré par erreur…</Button>
  return (
    <DeathCorrectionPanel title={`Corriger le décès de ${who} déclaré par erreur`} version={delivery.updated_at} consequence={consequence}
      outcomes={{ label, options }} pending={correct.isPending} error={correct.error} onReset={correct.reset} onClose={() => setOpen(false)}
      onSubmit={({ version, reason, outcome }) => correct.mutateAsync({ version, reason, outcome, newbornId }).then((r) => onDone(correctionMessage(r)))} />
  )
}

/** Décès déclarés par erreur sur un accouchement : la mère et chaque enfant se corrigent à part. */
export function DeathCorrections({ detail, onDone }: { detail: DeliveryDetail; onDone: () => void }) {
  const canCorrect = useCanCorrectDeath()
  const [message, setMessage] = useState<string | null>(null)
  const d = detail.delivery
  const done = (m: string) => { setMessage(m); onDone() }
  const motherLeft = d.discharge_destination === 'DECEASED'
  const motherInLabor = d.cancel_type === 'MATERNAL_DEATH'
  const babies = detail.newborns.filter((n) => n.discharge_outcome === 'DECEASED')
  return (
    <>
      <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
      <CorrectedDeathNotice row={d} name={detail.deathCorrectedByName} />
      {detail.newborns.filter((n) => n.death_corrected_at).map((n) => (
        <div key={n.id}>
          <p className="text-sm font-semibold text-slate-800">Enfant {n.birth_order}</p>
          <CorrectedDeathNotice row={n} name={n.deathCorrectedByName ?? null} />
        </div>
      ))}
      {motherLeft && canCorrect(d.discharged_by) && (
        <Correction delivery={d} who="la mère" consequence="Le dossier d’accouchement reste clos, avec la vraie destination." label="Où est allée la mère"
          options={(['HOME', 'TRANSFER'] as const).map((o) => ({ value: o, label: DESTINATION_LABELS[o] }))} onDone={done} />
      )}
      {motherInLabor && canCorrect(d.cancelled_by) && (
        <Correction delivery={d} who="la patiente" consequence="Sa grossesse reprend." label="Vraie situation de la patiente" onDone={done}
          options={[
            { value: 'IN_LABOR', label: 'Toujours en salle de naissance' },
            ...(['FALSE_LABOR', 'REFERRED'] as const).map((o) => ({ value: o, label: CANCEL_TYPE_LABELS[o] })),
          ]} />
      )}
      {canCorrect(d.discharged_by) && babies.map((n) => (
        <Correction key={n.id} delivery={d} newbornId={n.id} who={`l’enfant ${n.birth_order}`} consequence="Son dossier redevient actif."
          label="Vrai devenir de l’enfant" onDone={done}
          options={(motherLeft ? ['TRANSFERRED'] : ['WITH_MOTHER', 'TRANSFERRED']).map((o) => ({ value: o, label: NEWBORN_OUTCOME_LABELS[o as NewbornOutcome] }))} />
      ))}
    </>
  )
}
