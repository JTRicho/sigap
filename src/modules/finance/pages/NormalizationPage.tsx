import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { InvoicesToNormalize } from '@/modules/cash/components/Normalization'
import { useFiscalSettings, useNormalizationsToDo, useResolveNormalization, useSetFiscalSettings } from '@/modules/cash/hooks/useNormalization'
import type { FiscalEnvironment, FiscalSettings, NormalizationToDo } from '@/modules/cash/services/normalizationService'
import { FinanceTabs } from '../components/FinanceTabs'
import { Notice } from '../components/Notice'

function SettingsForm({ settings, taxId, onDone }: { settings: FiscalSettings | null; taxId: string; onDone: (text: string) => void }) {
  const save = useSetFiscalSettings()
  const [number, setNumber] = useState(taxId)
  const [environment, setEnvironment] = useState((settings?.environment ?? 'TEST') as FiscalEnvironment)
  const [enabled, setEnabled] = useState(settings?.is_enabled ?? false)
  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutateAsync({ taxId: number, environment, enabled }).then(() => onDone('Réglages enregistrés.')).catch(() => undefined)
  }
  return (
    <form noValidate aria-label="Réglages de la normalisation" onSubmit={submit} className="max-w-xl space-y-3 text-sm">
      <TextField label="Numéro IFU de la clinique (13 chiffres)" inputMode="numeric" value={number} maxLength={20} onChange={(e) => setNumber(e.target.value)} />
      <fieldset className="space-y-1">
        <legend className="font-semibold text-(--mod)">Service de l’administration</legend>
        <label className="flex gap-2"><input type="radio" name="environment" checked={environment === 'TEST'} onChange={() => setEnvironment('TEST')} /> Essai : les codes n’ont aucune valeur fiscale</label>
        <label className="flex gap-2"><input type="radio" name="environment" checked={environment === 'PRODUCTION'} onChange={() => setEnvironment('PRODUCTION')} /> Réel : chaque facture est déclarée à l’administration</label>
      </fieldset>
      <label className="flex gap-2"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Activer le bouton « Normaliser la facture »</label>
      <p className="text-slate-700">Activez-le seulement quand la clinique a reçu son accès e-MECeF et que le jeton est installé dans SIGAP.</p>
      {save.error && <p role="alert" className="text-red-800">{save.error.message}</p>}
      <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
    </form>
  )
}

function CheckRow({ row, onDone }: { row: NormalizationToDo; onDone: (text: string) => void }) {
  const resolve = useResolveNormalization()
  const [code, setCode] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const send = (value: string, text: string) => {
    setLocalError(null)
    resolve.mutateAsync({ id: row.normalization_id ?? '', code: value }).then(() => onDone(text)).catch(() => undefined)
  }
  const message = localError ?? resolve.error?.message
  return (
    <li className="space-y-2 py-3">
      <p>{row.kind === 'FA' ? 'Avoir de la facture' : 'Facture'} <Link className="font-mono text-(--mod) underline" to={`/caisse/recu/${row.invoice_id}?retour=/finances/normalisation`}>{row.invoice_number}</Link>, {row.patient_name}</p>
      <TextField label={`Code trouvé pour ${row.invoice_number}`} className="max-w-md" autoComplete="off" value={code} maxLength={40} onChange={(e) => setCode(e.target.value)} />
      {message && <p role="alert" className="text-red-800">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="module" disabled={resolve.isPending} onClick={() => (code.trim() ? send(code, `Code enregistré pour ${row.invoice_number}.`) : setLocalError('Recopiez le code, ou choisissez « Elle n’y est pas ».'))}>Enregistrer le code</Button>
        {confirming
          ? <Button variant="outline" disabled={resolve.isPending} onClick={() => send('', `${row.invoice_number} peut être envoyée à nouveau.`)}>Confirmer : j’ai vérifié, elle n’y est pas</Button>
          : <Button variant="outline" onClick={() => setConfirming(true)}>Elle n’y est pas</Button>}
      </div>
    </li>
  )
}

/** Normalisation des factures : réglages, réponses perdues à vérifier, factures en retard. */
export function NormalizationPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canSet = useCan('accounting.close')
  const canResolve = useCan('billing.cancel')
  const settings = useFiscalSettings()
  const toDo = useNormalizationsToDo(facilityId)
  const [notice, setNotice] = useState<string | null>(null)
  const lost = (toDo.data ?? []).filter((r) => r.status === 'TO_CHECK')
  return (
    <ModulePage color="finance" title="Normalisation des factures" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-6">
        <Notice text={notice} />
        {lost.length > 0 && canResolve && (
          <section aria-labelledby="a-verifier">
            <h2 id="a-verifier" className="font-semibold text-(--mod)">À vérifier ({lost.length})</h2>
            <p className="text-sm text-slate-700">La réponse s’est perdue. Cherchez la facture sur le site e-MECeF de l’administration : si elle y est, recopiez son code.</p>
            <ul className="divide-y divide-slate-100 text-sm">{lost.map((r) => <CheckRow key={r.normalization_id} row={r} onDone={setNotice} />)}</ul>
          </section>
        )}
        <InvoicesToNormalize facilityId={facilityId} backTo="/finances/normalisation" />
        {canSet && (
          <section aria-labelledby="reglages">
            <h2 id="reglages" className="mb-2 font-semibold text-(--mod)">Réglages</h2>
            {settings.isPending ? <p className="text-slate-600">Chargement…</p> : settings.isError ? <p role="alert" className="text-red-800">{settings.error.message}</p>
              : <SettingsForm settings={settings.data.settings} taxId={settings.data.taxId} onDone={setNotice} />}
          </section>
        )}
      </div>
    </ModulePage>
  )
}
