import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { ChangeHistory } from '../components/ChangeHistory'
import { FinanceTabs } from '../components/FinanceTabs'
import { Notice } from '../components/Notice'
import { RenewalAttestations } from '../components/RenewalAttestations'
import { useInsurerHistory, useInsurerList, useInsurerReceivables, useSaveInsurer } from '../hooks/useFinance'
import { CATALOG_CATEGORIES, type Insurer } from '../types'

function ratesSummary(rates: Record<string, number>): string {
  const parts = CATALOG_CATEGORIES.filter((c) => rates[c.value]).map((c) => `${c.label} ${String(rates[c.value]).replace('.', ',')} %`)
  return parts.length ? parts.join(' · ') : 'aucun taux'
}

/** Taux saisi : vide (non couvert) ou 0 à 100 avec 2 décimales au plus. */
function parseRate(text: string): number | null | 'invalid' {
  const cleaned = text.trim().replace(',', '.')
  if (cleaned === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned) || Number(cleaned) > 100) return 'invalid'
  return Number(cleaned)
}

function InsurerForm({ insurer, onDone, onCancel }: { insurer: Insurer | null; onDone: (text: string) => void; onCancel: () => void }) {
  const save = useSaveInsurer()
  const [v, setV] = useState({
    code: insurer?.code ?? '',
    name: insurer?.name ?? '',
    correspondentName: insurer?.correspondent_name ?? '',
    correspondentPhone: insurer?.correspondent_phone ?? '',
    correspondentEmail: insurer?.correspondent_email ?? '',
    address: insurer?.address ?? '',
    phone: insurer?.phone ?? '',
    email: insurer?.email ?? '',
    isActive: insurer?.is_active ?? true,
  })
  const [rates, setRates] = useState<Record<string, string>>(
    Object.fromEntries(CATALOG_CATEGORIES.map((c) => [c.value, insurer?.rates[c.value] ? String(insurer.rates[c.value]).replace('.', ',') : ''])),
  )
  const [localError, setLocalError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  function set<K extends keyof typeof v>(key: K, value: (typeof v)[K]) {
    setV((prev) => ({ ...prev, [key]: value }))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!v.code.trim()) return setLocalError('Indiquez le code ou sigle de l’assureur (ex. ASD).')
    if (!v.name.trim()) return setLocalError('Indiquez le nom complet de l’assureur.')
    const parsed: Record<string, number> = {}
    for (const c of CATALOG_CATEGORIES) {
      const r = parseRate(rates[c.value] ?? '')
      if (r === 'invalid') return setLocalError(`Taux « ${c.label} » : entre 0 et 100 %, 2 décimales au plus.`)
      if (r !== null && r > 0) parsed[c.value] = r
    }
    setLocalError(null)
    save
      .mutateAsync({ ...v, id: insurer?.id, rates: parsed, expectedUpdatedAt: insurer?.updated_at })
      .then(() => onDone(insurer ? `« ${v.name.trim()} » enregistré.` : `« ${v.name.trim()} » ajouté à la liste des assureurs.`))
      .catch(() => undefined) // le refus s'affiche sous le formulaire
  }

  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  const serverError = conflict
    ? 'Cet assureur vient d’être modifié par quelqu’un d’autre (la version à jour est dans la liste ci-dessous). Vos saisies sont gardées : vérifiez-les, puis cliquez à nouveau sur « Enregistrer » pour les appliquer.'
    : save.error?.message

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-3 rounded-sm border border-slate-200 p-4">
      <h2 className="font-semibold text-(--mod)">{insurer ? `Modifier « ${insurer.name} »` : 'Nouvel assureur'}</h2>
      <div className="grid gap-3 md:grid-cols-[10rem_1fr]">
        <TextField label="Code / sigle" autoFocus value={v.code} maxLength={20} autoComplete="off"
          onChange={(e) => set('code', e.target.value.toUpperCase())} />
        <TextField label="Nom complet" value={v.name} maxLength={150} autoComplete="off" onChange={(e) => set('name', e.target.value)} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <TextField label="Médecin correspondant" value={v.correspondentName} onChange={(e) => set('correspondentName', e.target.value)} />
        <TextField label="Téléphone du correspondant" type="tel" value={v.correspondentPhone} onChange={(e) => set('correspondentPhone', e.target.value)} />
        <TextField label="E-mail du correspondant" type="email" value={v.correspondentEmail} onChange={(e) => set('correspondentEmail', e.target.value)} />
        <TextField label="Adresse" value={v.address} onChange={(e) => set('address', e.target.value)} />
        <TextField label="Téléphone" type="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} />
        <TextField label="E-mail" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} />
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-(--mod)">Taux habituels de prise en charge (%)</legend>
        <p className="text-xs text-slate-600">Proposés à l’accueil pour chaque nouvelle carte (modifiables carte par carte). Vide = non couvert.</p>
        <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {CATALOG_CATEGORIES.map((c) => (
            <TextField key={c.value} label={c.label} inputMode="decimal" value={rates[c.value] ?? ''}
              onChange={(e) => setRates((r) => ({ ...r, [c.value]: e.target.value }))} />
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={v.isActive} onChange={(e) => set('isActive', e.target.checked)} className="size-4 accent-(--mod)" />
        Assureur actif (décochez pour le suspendre : ses patients paient alors le tarif non assuré)
      </label>
      {(localError ?? serverError) && <p role="alert" className="text-sm text-red-800">{localError ?? serverError}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
        <Button variant="outline" onClick={onCancel}>Fermer sans enregistrer</Button>
      </div>
    </form>
  )
}

/** Montants dus par chaque assureur sur une période (factures non annulées). */
function Receivables() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const reversed = from !== '' && to !== '' && from > to
  const { data, isPending, isError, error } = useInsurerReceivables(from, to, !reversed)
  const total = (data ?? []).reduce((s, r) => s + Number(r.remaining_amount), 0)
  return (
    <section aria-labelledby="receivables-title" className="space-y-3">
      <h2 id="receivables-title" className="text-base font-semibold text-slate-800">Montants dus par les assureurs</h2>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Du" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="Au" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <p className="pb-2 text-xs text-slate-600">Dates des factures (vide = depuis le début). Factures annulées exclues. « Déjà réglé » comprend ce que la clinique a abandonné.</p>
      </div>
      {reversed ? (
        <p role="alert" className="text-sm text-red-800">La date « Du » doit précéder la date « Au ».</p>
      ) : isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-slate-600">Aucune facture prise en charge sur cette période.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Assureur</th>
              <th className="py-1.5 pr-3 text-right font-medium">Factures</th>
              <th className="py-1.5 pr-3 text-right font-medium">Total facturé</th>
              <th className="py-1.5 pr-3 text-right font-medium">Part patients</th>
              <th className="py-1.5 pr-3 text-right font-medium">Part de l’assureur</th>
              <th className="py-1.5 pr-3 text-right font-medium">Déjà réglé</th>
              <th className="py-1.5 text-right font-medium">Reste dû</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((r) => (
              <tr key={r.insurer_id}>
                <td className="py-1.5 pr-3">{r.insurer_name} <span className="font-mono text-slate-600">({r.insurer_code})</span></td>
                <td className="py-1.5 pr-3 text-right">{r.invoice_count}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(Number(r.total_amount))}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(Number(r.patient_amount))}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(Number(r.insurer_amount))}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(Number(r.settled_amount))}</td>
                <td className="py-1.5 text-right font-mono font-semibold">{formatFcfa(Number(r.remaining_amount))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-300">
            <tr>
              <td colSpan={6} className="py-1.5 pr-3 font-semibold">Total dû</td>
              <td className="py-1.5 text-right font-mono font-semibold">{formatFcfa(total)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}

/** Assureurs : liste, fiche (correspondant, contacts, taux habituels), historique et montants dus. */
export function InsurersPage() {
  const canManage = useCan('insurance.manage')
  const { data, isPending, isError, error } = useInsurerList(canManage)
  const [editing, setEditing] = useState<Insurer | 'new' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [historyOf, setHistoryOf] = useState<Insurer | null>(null)
  const history = useInsurerHistory(historyOf?.id ?? null)
  const current = editing && editing !== 'new' ? (data?.find((i) => i.id === editing.id) ?? editing) : null

  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-6">
        {canManage && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <p className="text-slate-700">Compagnies d’assurance proposées à l’accueil. Chaque modification est enregistrée.</p>
              {editing === null && (
                <Button variant="module" className="ml-auto" onClick={() => { setNotice(null); setEditing('new') }}>Ajouter un assureur</Button>
              )}
            </div>
            <Notice text={notice} />
            {editing !== null && (
              <InsurerForm
                key={editing === 'new' ? 'new' : current?.id}
                insurer={editing === 'new' ? null : current}
                onCancel={() => setEditing(null)}
                onDone={(text) => { setEditing(null); setNotice(text) }}
              />
            )}
            {historyOf && (
              <ChangeHistory title={`Historique : ${historyOf.name}`} entries={history.data}
                isPending={history.isPending} error={history.error} onClose={() => setHistoryOf(null)} />
            )}
            {isPending ? (
              <p className="text-slate-600">Chargement…</p>
            ) : isError ? (
              <p role="alert" className="text-red-800">{error.message}</p>
            ) : data.length === 0 ? (
              <p className="text-slate-600">Aucun assureur enregistré.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200">
                {data.map((i) => (
                  <li key={i.id} className={`flex flex-wrap items-start gap-3 p-3 text-sm ${i.is_active ? '' : 'text-slate-500'}`}>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        {i.name} <span className="font-mono font-normal text-slate-600">({i.code})</span>
                        {!i.is_active && <span className="ml-2 rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">suspendu</span>}
                      </p>
                      <p>
                        Correspondant : {i.correspondent_name ?? '—'}
                        {i.correspondent_phone ? ` · ${i.correspondent_phone}` : ''}
                        {i.correspondent_email ? ` · ${i.correspondent_email}` : ''}
                      </p>
                      <p className="text-slate-600">{[i.address, i.phone, i.email].filter(Boolean).join(' · ') || 'Pas de coordonnées'}</p>
                      <p className="text-slate-700">Taux habituels : {ratesSummary(i.rates)}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={() => { setNotice(null); setEditing(i) }} aria-label={`Modifier ${i.name}`}>Modifier</Button>
                      <Button variant="outline" onClick={() => setHistoryOf(i)} aria-label={`Historique de ${i.name}`}>Historique</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {canManage && <RenewalAttestations />}
        {canManage && <Receivables />}
      </div>
    </ModulePage>
  )
}
