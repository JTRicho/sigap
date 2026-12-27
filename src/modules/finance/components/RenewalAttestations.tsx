import { useState, type FormEvent } from 'react'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { useRenewalAttestations, useWithdrawAttestation } from '../hooks/useFinance'
import type { RenewalAttestation } from '../types'

function WithdrawForm({ item, onDone, onCancel }: { item: RenewalAttestation; onDone: () => void; onCancel: () => void }) {
  const withdraw = useWithdrawAttestation()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif du retrait.')
    setLocalError(null)
    withdraw.mutate({ id: item.id, reason }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} noValidate className="mt-2 space-y-2 rounded-sm border border-slate-200 p-3">
      <p className="text-slate-700">
        Les prochaines factures de ce patient seront au tarif non assuré. Les factures déjà émises ne changent pas.
      </p>
      <TextField label="Motif du retrait *" value={reason} maxLength={200} autoFocus onChange={(e) => setReason(e.target.value)} />
      {(localError ?? withdraw.error?.message) && <p role="alert" className="text-red-800">{localError ?? withdraw.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={withdraw.isPending}>{withdraw.isPending ? 'Retrait…' : 'Retirer la dérogation'}</Button>
        <Button variant="outline" onClick={onCancel} disabled={withdraw.isPending}>Retour</Button>
      </div>
    </form>
  )
}

/** Dérogations sur attestation de renouvellement (n°55) : en cours, ou des 90 derniers jours ; retrait. */
export function RenewalAttestations() {
  const [all, setAll] = useState(false)
  const { data, isPending, isError, error } = useRenewalAttestations(!all)
  const today = todayIso()
  const [withdrawing, setWithdrawing] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <section aria-labelledby="attestations-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="attestations-title" className="text-base font-semibold text-slate-800">Dérogations sur attestation de renouvellement</h2>
        <label className="ml-auto flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4 accent-(--mod)" />
          Voir aussi les dérogations terminées ou retirées (90 derniers jours)
        </label>
      </div>
      <p className="text-xs text-slate-600">
        Carte expirée, attestation notée par l’accueil : tarif assuré maintenu 30 jours au plus après la fin de la carte.
      </p>
      <div role="status" aria-live="polite">{notice && <p className="text-sm text-emerald-800">{notice}</p>}</div>
      {isError && error instanceof ServiceError && error.code === '42501' ? null : isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-slate-600">{all ? 'Aucune dérogation sur les 90 derniers jours.' : 'Aucune dérogation en cours.'}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200 text-sm">
          {data.map((a) => {
            const ended = a.status === 'ACTIVE' && a.grace_until < today
            const active = a.status === 'ACTIVE' && !ended
            return (
              <li key={a.id} className={`p-3 ${active ? '' : 'text-slate-500'}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-semibold text-slate-900">
                      {a.patient_name} <span className="font-mono font-normal text-slate-600">{a.patient_number}</span>
                      {ended && <span className="ml-2 rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">terminée</span>}
                      {a.status === 'WITHDRAWN' && <span className="ml-2 rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">retirée</span>}
                    </p>
                    <p>
                      {a.insurer_code} · carte <span className="font-mono">{a.card_number}</span>, fin le {formatDate(a.card_valid_to)} ·
                      attestation n° <span className="font-mono">{a.reference}</span> du {formatDate(a.attested_on)}
                    </p>
                    <p>
                      Tarif assuré jusqu’au <span className="font-semibold">{formatDate(a.grace_until)}</span> · notée le {formatDayTime(a.recorded_at)}
                      {a.recorded_by_name ? ` par ${a.recorded_by_name}` : ''}
                    </p>
                    <p className="text-slate-700">
                      {a.invoice_count === 0
                        ? 'Aucune facture émise sous dérogation.'
                        : `${a.invoice_count} facture${a.invoice_count > 1 ? 's' : ''} sous dérogation, part assureur ${formatFcfa(a.insurer_amount)}.`}
                    </p>
                    {!active && a.withdrawn_at && (
                      <p>Retirée le {formatDayTime(a.withdrawn_at)}{a.withdrawn_by_name ? ` par ${a.withdrawn_by_name}` : ''} : {a.withdraw_reason}</p>
                    )}
                  </div>
                  {active && withdrawing !== a.id && (
                    <Button variant="outline" onClick={() => { setNotice(null); setWithdrawing(a.id) }} aria-label={`Retirer la dérogation de ${a.patient_name}`}>
                      Retirer
                    </Button>
                  )}
                </div>
                {withdrawing === a.id && (
                  <WithdrawForm item={a} onCancel={() => setWithdrawing(null)}
                    onDone={() => { setWithdrawing(null); setNotice(`Dérogation de ${a.patient_name} retirée.`) }} />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
