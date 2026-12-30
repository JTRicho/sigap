import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { SettingsPage } from '../components/SettingsParts'
import { ALERTS, daysText } from '../components/storeDisplay'
import { useAlerts, useSaveAlert } from '../hooks/useStoreSettings'
import type { AlertSetting } from '../types'

/** Ce que mesure le délai, quand l'alerte en a un. */
const DELAYS: Partial<Record<AlertSetting['alert_key'], { fields: number; most: number; least: number; label: (n: number) => string; text: (days: number[]) => string }>> = {
  EXPIRING: { fields: 3, least: 1, most: 730, label: (n) => `Délai ${n} (jours)`, text: (d) => `${daysText(d)} avant la péremption` },
  DELIVERY: { fields: 1, least: 0, most: 90, label: () => 'Jours de retard tolérés', text: (d) => (d[0] ? `après ${daysText(d)} de retard` : 'dès le lendemain de la date prévue') },
  PURCHASE: { fields: 1, least: 0, most: 90, label: () => 'Après combien de jours', text: (d) => (d[0] ? `après ${daysText(d)} sans réponse` : 'dès l’envoi') },
}

function AlertForm({ alert: a, facilityId, onDone }: { alert: AlertSetting; facilityId: string; onDone: () => void }) {
  const save = useSaveAlert()
  const spec = DELAYS[a.alert_key]
  const [expectedUpdatedAt] = useState(a.updated_at)
  const [active, setActive] = useState(a.is_active)
  const [delays, setDelays] = useState(() => Array.from({ length: spec?.fields ?? 0 }, (_, i) => String(a.delays[i] ?? '')))
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  const name = ALERTS[a.alert_key].label
  return (
    <form noValidate aria-label={`Régler : ${name}`} className="space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const days = delays.filter((d) => d.trim()).map(parseWhole)
      const problem = spec && (days.length === 0 || days.some((d) => d == null || d < spec.least || d > spec.most)) ? `Délai : entre ${spec.least} et ${spec.most} jours.`
        : a.is_active && !active && !reason.trim() ? 'Indiquez pourquoi cette alerte est désactivée.' : null
      setError(problem)
      if (!problem) save.mutate({ facilityId, key: a.alert_key, active, delays: days as number[], reason, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} disabled={busy} onChange={(e) => setActive(e.target.checked)} />Alerte activée</label>
      {spec && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          {delays.map((d, i) => <TextField key={i} label={spec.label(i + 1)} inputMode="numeric" value={d} disabled={busy} placeholder={i > 0 ? 'aucun' : undefined} onChange={(e) => setDelays((all) => all.map((x, n) => (n === i ? numberInput(e.target.value) : x)))} />)}
        </div>
      )}
      <TextField label={a.is_active && !active ? 'Pourquoi la désactiver' : 'Motif du changement (facult.)'} value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Alerts({ alerts, facilityId, editable }: { alerts: AlertSetting[]; facilityId: string; editable: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <ul className="max-w-4xl divide-y divide-slate-200 border-y border-slate-200">
      {alerts.map((a) => {
        const spec = DELAYS[a.alert_key]
        const { label, text } = ALERTS[a.alert_key]
        return (
          <li key={a.alert_key} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-64 flex-1">
                <strong>{label}</strong> {a.is_active ? <Badge tone="green">Activée</Badge> : <Badge tone="slate">Désactivée</Badge>}
                <p className="text-slate-700">{text}</p>
                {spec && <p>Signalée {spec.text(a.delays)}.</p>}
              </div>
              {a.locked ? <span className="text-xs text-slate-600">Toujours activée</span>
                : editable && open !== a.alert_key && <Button variant="outline" icon="edit" aria-label={`Régler l’alerte ${label}`} onClick={() => setOpen(a.alert_key)}>Régler</Button>}
            </div>
            {open === a.alert_key && <AlertForm alert={a} facilityId={facilityId} onDone={() => setOpen(null)} />}
          </li>
        )
      })}
    </ul>
  )
}

/** Alertes du magasin : lesquelles, et avec quels délais. */
export function StoreAlertsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const editable = useCan('store.manage_settings')
  const alerts = useAlerts(facilityId)
  return (
    <SettingsPage title="alertes">
      <p className="mb-4 max-w-4xl text-sm text-slate-700">Les alertes s’affichent sur le tableau de bord du magasinier. Celles des articles paraissent aussi dans l’état du stock, et les retards dans « Livraisons ». La rupture, le lot périmé et le lot bloqué restent toujours signalés.</p>
      <Loaded query={alerts}>{(rows) => <Alerts alerts={rows} facilityId={facilityId} editable={editable} />}</Loaded>
    </SettingsPage>
  )
}
