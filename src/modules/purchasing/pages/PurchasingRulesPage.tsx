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
    if (t == null || t > 1_000_000_000) return setError('Ce montant est un nombre entier de 0 à 1 000 000 000 FCFA.')
    if (p == null || p > 100) return setError('La tolérance est un pourcentage entier de 0 à 100.')
    if (q == null || q < 1 || q > 10) return setError('Le nombre de devis va de 1 à 10.')
    setError(null)
    inFlight.current = true
    save.mutateAsync({ highValueThreshold: t, orderTolerancePercent: p, quotesRequired: q }).then(() => onDone(true), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label="Régler les achats" className="max-w-xl space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); send() }}>
      <TextField label="Montant à partir duquel on contrôle plus (FCFA)" inputMode="numeric" value={threshold} disabled={save.isPending} onChange={(e) => setThreshold(numberInput(e.target.value))} />
      <TextField label="Dépassement toléré à la commande (%)" inputMode="numeric" value={tolerance} disabled={save.isPending} onChange={(e) => setTolerance(numberInput(e.target.value))} />
      <TextField label="Nombre de devis à comparer" inputMode="numeric" value={quotes} disabled={save.isPending} onChange={(e) => setQuotes(numberInput(e.target.value))} />
      <p className="text-xs text-slate-600">Ce montant décide des devis à comparer, mais aussi de l’accord du directeur sur certaines factures et sur les paiements au personnel. Les factures déjà saisies gardent l’ancien montant ; pour le reste, le réglage vaut tout de suite.</p>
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
                <dt className="font-semibold">Un avis motivé, puis l’accord du directeur, quel que soit le montant</dt>
                <dd>Le médecin-chef donne son avis sur les articles médicaux, le directeur financier sur les articles non médicaux. Ensuite le directeur approuve l’achat, ou non. Personne ne donne un avis sur sa propre demande.</dd>
              </div>
              <div>
                <dt className="font-semibold">Dépassement toléré : {s.orderTolerancePercent} %</dt>
                <dd>Si la commande dépasse le montant approuvé de plus que cela, le directeur doit accepter ce dépassement.</dd>
              </div>
              <div>
                <dt className="font-semibold">Tout bon de commande est signé par le directeur financier</dt>
                <dd>Le responsable des achats le prépare. Il ne part chez le fournisseur qu’une fois signé, et celui qui l’a préparé ne reçoit pas la livraison.</dd>
              </div>
              <div>
                <dt className="font-semibold">{s.quotesRequired} devis à comparer à partir de {formatFcfa(s.highValueThreshold)}</dt>
                <dd>S’il y en a moins, le responsable des achats doit écrire pourquoi.</dd>
              </div>
              <div>
                <dt className="font-semibold">Le même montant, {formatFcfa(s.highValueThreshold)}, sert aux factures et aux paiements</dt>
                <dd>À partir de ce montant, le directeur donne aussi son accord sur une facture qui dépasse sa commande ou n’en a pas, et sur un paiement au personnel par virement, chèque ou Mobile Money.</dd>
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
