import { useId, useRef, useState } from 'react'
import type { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { useAbandon } from '../hooks/useConsultations'
import type { AbandonNext } from '../services/consultationService'

const NEXT: { value: AbandonNext; label: string; hint: string }[] = [
  { value: 'END', label: 'Il quitte la consultation', hint: 'Sa venue se termine.' },
  { value: 'REQUEUE', label: 'Il revient dans la file d’attente', hint: 'Une nouvelle consultation s’ouvrira quand un médecin l’appellera.' },
]

interface Props {
  consultationId: string
  version: string
  /** Saisie pas encore enregistrée : on l'enregistre d'abord, pour la garder dans le dossier. Null si refusé. */
  saveFirst?: () => Promise<string | null>
  /** Refus de cet enregistrement. */
  saveError?: ServiceError | null
  /** Version périmée : relire la consultation (la saisie non enregistrée est perdue). */
  onReload: () => void
  onClose: () => void
  onDone: () => void
}

/** Abandon d'une consultation : motif obligatoire, puis ce que devient le patient. */
export function AbandonDialog({ consultationId, version, saveFirst, saveError, onReload, onClose, onDone }: Props) {
  const abandon = useAbandon(consultationId)
  const [reason, setReason] = useState('')
  const [next, setNext] = useState<AbandonNext | ''>('')
  const [missing, setMissing] = useState<string | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const [busy, setBusy] = useState(false)
  // Évite deux envois sur un double clic.
  const inFlight = useRef(false)
  const reasonId = useId()
  const error = abandon.error as ServiceError | null
  const stale = [error?.code, unsaved ? saveError?.code : undefined].some((c) => c === '40001' || c === '42501')

  async function submit(keepTyping: boolean) {
    if (inFlight.current) return
    if (reason.trim() === '') return setMissing('Indiquez le motif de l’abandon.')
    if (next === '') return setMissing('Indiquez ce que devient le patient.')
    setMissing(null)
    setUnsaved(false)
    abandon.reset()
    inFlight.current = true
    setBusy(true)
    try {
      let current: string | null = version
      if (saveFirst && keepTyping) current = await saveFirst()
      if (!current) {
        setUnsaved(true)
        return
      }
      await abandon.mutateAsync({ expectedUpdatedAt: current, reason: reason.trim(), next })
      onDone()
    } catch {
      // Le refus s'affiche dans la fenêtre (abandon.error).
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog title="Abandonner la consultation" color="consultation" locked={busy} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(true) }}>
        <p className="text-sm text-slate-700">
          Elle restera dans le dossier du patient avec le statut « Abandonnée » et votre motif. Vous ne pourrez plus la reprendre.
        </p>
        <fieldset disabled={busy} className="space-y-4">
          <div>
            <label htmlFor={reasonId} className="mb-1 block text-sm font-semibold text-(--mod)">Motif de l’abandon</label>
            <textarea id={reasonId} data-autofocus rows={3} maxLength={500} value={reason}
              onChange={(e) => { setReason(e.target.value); setMissing(null) }}
              className="w-full rounded-sm border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-(--mod)">Que devient le patient ?</legend>
            {NEXT.map((o) => (
              <label key={o.value} className="flex items-start gap-2 text-sm text-slate-900">
                <input type="radio" name="abandon-next" className="mt-1" checked={next === o.value}
                  onChange={() => { setNext(o.value); setMissing(null) }} />
                <span>{o.label}. <span className="text-slate-600">{o.hint}</span></span>
              </label>
            ))}
          </fieldset>
        </fieldset>
        <p className="text-sm text-slate-600">
          Les examens déjà demandés restent valables. Un remboursement se demande au directeur financier.
        </p>
        {(missing ?? error) && <p role="alert" className="text-sm text-red-800">{missing ?? error?.message}</p>}
        {stale && <Button variant="outline" disabled={busy} onClick={onReload}>Recharger la consultation</Button>}
        {unsaved && (
          <div role="alert" className="space-y-2 rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <p>Vos dernières saisies n’ont pas pu être enregistrées, donc la consultation n’est pas abandonnée.{saveError && ` ${saveError.message}`}</p>
            {!stale && <Button variant="outline" disabled={busy} onClick={() => void submit(false)}>Abandonner sans ces saisies</Button>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="module" disabled={busy}>Abandonner la consultation</Button>
          <Button variant="outline" disabled={busy} onClick={onClose}>Continuer la consultation</Button>
        </div>
      </form>
    </Dialog>
  )
}
