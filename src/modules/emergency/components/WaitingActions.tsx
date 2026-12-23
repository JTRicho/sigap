import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { WriteError } from '@/modules/hospitalization/components/Parts'
import { useEndWaiting } from '../hooks/useEmergency'
import type { WaitingAction } from '../services/emergencyService'
import type { BoardRow } from '../types'
import { visitName } from './emergencyDisplay'

interface Choice {
  action: WaitingAction
  label: string
  explain: string
  /** Libellé du champ ; vide : aucun champ. */
  field?: string
  required?: boolean
  done: (name: string) => string
}

const CHOICES: Record<WaitingAction, Choice> = {
  handOver: {
    action: 'handOver', label: 'Déjà pris en charge ailleurs',
    explain: 'Le patient est déjà dans un lit, au bloc ou en maternité : son passage aux urgences se termine.',
    done: (n) => `${n} est pris en charge par un autre service.`,
  },
  unseen: {
    action: 'unseen', label: 'Parti sans voir le médecin', field: 'Remarque (facultatif)',
    explain: 'Le patient a quitté les urgences avant de voir un médecin.', done: (n) => `Départ de ${n} noté.`,
  },
  redirect: {
    action: 'redirect', label: 'Renvoyer en consultation ordinaire', field: 'Remarque (facultatif)',
    explain: 'Cas non urgent : le patient rejoint la file d’attente ordinaire.',
    done: (n) => `${n} a rejoint la file d’attente ordinaire.`,
  },
  cancel: {
    action: 'cancel', label: 'Annuler l’arrivée (erreur de saisie)', field: 'Motif de l’annulation', required: true,
    explain: 'Seulement si cette arrivée a été enregistrée par erreur.', done: (n) => `Arrivée de ${n} annulée.`,
  },
}

/** Ce qui peut terminer un passage avant le médecin ; la base refuse ce qui ne convient pas. */
export function WaitingActions({ row, onDone, onClose }: { row: BoardRow; onDone: (message: string) => void; onClose: () => void }) {
  const canTriage = useCan('emergency.triage')
  const canTreat = useCan('emergency.treat')
  const canRegister = useCan('emergency.register')
  const end = useEndWaiting()
  const [choice, setChoice] = useState<Choice | null>(null)
  const [text, setText] = useState('')
  // Version lue à l'ouverture : si le passage change pendant la saisie, la base le signale.
  const [version, setVersion] = useState(row.updated_at)
  const staff = canTriage || canTreat
  const name = visitName(row)
  const choices = [
    staff && CHOICES.handOver, staff && CHOICES.unseen, staff && (row.triage_level ?? 0) >= 4 && CHOICES.redirect,
    (canTriage || (canRegister && !row.triage_level)) && CHOICES.cancel,
  ].filter((c): c is Choice => Boolean(c))

  if (!choice) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {choices.map((c) => <Button key={c.action} variant="outline" onClick={() => setChoice(c)}>{c.label}</Button>)}
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </div>
    )
  }
  return (
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      end.mutate({ action: choice.action, visit: { id: row.visit_id, updatedAt: version }, text }, { onSuccess: () => onDone(choice.done(name)) })
    }}>
      <p className="text-sm text-slate-800"><strong>{name}</strong> : {choice.explain}</p>
      {choice.field && (
        <TextField className="max-w-xl" label={choice.field} value={text} maxLength={200} required={choice.required} autoFocus
          onChange={(e) => setText(e.target.value)} />
      )}
      <WriteError message={null} error={end.error} onResume={() => { setVersion(row.updated_at); end.reset() }} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="module" disabled={end.isPending}>Confirmer : {choice.label.toLowerCase()}</Button>
        <Button variant="outline" disabled={end.isPending} onClick={() => { setChoice(null); setText(''); end.reset() }}>Retour</Button>
      </div>
    </form>
  )
}
