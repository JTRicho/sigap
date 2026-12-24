import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { numberInput, parseWhole } from '../components/purchasingChecks'
import { formatFcfa } from '../components/purchasingDisplay'
import { useSaveSettings, useSettings } from '../hooks/usePurchasing'
import type { PurchasingSettings } from '../types'

function SettingsForm({ settings, onDone }: { settings: PurchasingSettings; onDone: (saved: boolean) => void }) {
  const save = useSaveSettings()
  const [threshold, setThreshold] = useState(String(settings.highValueThreshold))
  const [tolerance, setTolerance] = useState(String(settings.orderTolerancePercent))
  const [quotes, setQuotes] = useState(String(settings.quotesRequired))
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const message = error ?? save.error?.message

  function send() {
    if (inFlight.current) return
    const t = parseWhole(threshold)
    const p = parseWhole(tolerance)
    const q = parseWhole(quotes)
    if (t == null || t > 1_000_000_000) return setError('Le seuil est un montant entier de 0 à 1 000 000 000 FCFA.')
    if (p == null || p > 100) return setError('La tolérance est un pourcentage entier de 0 à 100.')
    if (q == null || q < 1 || q > 10) return setError('Le nombre de devis va de 1 à 10.')
    setError(null)
    inFlight.current = true
    save.mutateAsync({ highValueThreshold: t, orderTolerancePercent: p, quotesRequired: q }).then(() => onDone(true), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label="Régler les achats" className="max-w-xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); send() }}>
      <TextField label="Deux accords à partir de (FCFA)" inputMode="numeric" value={threshold} disabled={save.isPending} onChange={(e) => setThreshold(numberInput(e.target.value))} />
      <TextField label="Dépassement toléré à la commande (%)" inputMode="numeric" value={tolerance} disabled={save.isPending} onChange={(e) => setTolerance(numberInput(e.target.value))} />
      <TextField label="Nombre de devis à comparer" inputMode="numeric" value={quotes} disabled={save.isPending} onChange={(e) => setQuotes(numberInput(e.target.value))} />
      <p className="text-xs text-slate-600">Pour les deux accords, le nouveau seuil vaut pour les demandes envoyées ou modifiées après ce réglage. Pour les devis à comparer et la tolérance, le réglage vaut tout de suite, pour toutes les commandes à venir.</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        {!save.isPending && <Button variant="outline" onClick={() => onDone(false)}>Annuler</Button>}
      </div>
    </form>
  )
}

/** Règles des achats, lisibles par tous ceux qui suivent les achats ; réglées par le directeur. */
export function PurchasingRulesPage() {
  const settings = useSettings()
  const canManage = useCan('purchasing.manage_settings')
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const s = settings.data
  return (
    <PurchasingPage title="Achats : règles">
      {settings.isPending ? <p className="text-slate-600">Chargement…</p> : !s ? <ErrorText>{settings.error?.message}</ErrorText> : (
        <div className="max-w-3xl space-y-4">
          {!editing && (
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="font-semibold">Deux accords à partir de {formatFcfa(s.highValueThreshold)}</dt>
                <dd>En dessous, l’accord du directeur financier ou du directeur suffit. À partir de ce montant, il faut les deux. Personne ne valide sa propre demande : celle du directeur vaut son accord, et le directeur financier doit toujours la valider.</dd>
              </div>
              <div>
                <dt className="font-semibold">Dépassement toléré : {s.orderTolerancePercent} %</dt>
                <dd>Si la commande dépasse le montant validé de plus que cela, elle doit être validée à nouveau. La tolérance ne permet jamais d’atteindre le montant qui demande deux accords.</dd>
              </div>
              <div>
                <dt className="font-semibold">{s.quotesRequired} devis à comparer à partir du même montant</dt>
                <dd>S’il y en a moins, le responsable des achats doit écrire pourquoi.</dd>
              </div>
            </dl>
          )}
          {saved && !editing && <p role="status" className="text-sm text-emerald-900">Règles enregistrées.</p>}
          {canManage ? (editing
            ? <SettingsForm settings={s} onDone={(ok) => { setEditing(false); setSaved(ok) }} />
            : <Button variant="outline" icon="edit" onClick={() => { setSaved(false); setEditing(true) }}>Modifier les règles</Button>)
            : <p className="text-xs text-slate-600">Seul le directeur change ces règles.</p>}
        </div>
      )}
    </PurchasingPage>
  )
}
