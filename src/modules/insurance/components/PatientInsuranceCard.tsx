import { useId, useRef, useState, type FormEvent } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { CATALOG_CATEGORIES } from '@/modules/finance/types'
import type { Patient } from '@/modules/patients/types'
import {
  useAddCard,
  useCancelCard,
  useInsuranceStatus,
  useInsurers,
  usePatientCards,
  useRecordAttestation,
  useSetInsuranceType,
  useUpdateCard,
} from '../hooks/useInsurance'
import { CARD_STATUS_LABELS, EMPTY_CARD_DRAFT, type CardDraft, type PatientCard, type Rates } from '../types'
import { CardFields } from './CardFields'
import { ratesToDraft } from './cardDraft'
import { InsuranceStatusBanner } from './InsuranceStatusBanner'
import { validateCard, type CardField } from './validateCard'

/** Carte non enregistrée à la création du dossier : l'écran la reprend avec le message d'erreur. */
export interface PendingCard {
  draft: CardDraft
  error: string
}

type Mode =
  | { kind: 'view' }
  | { kind: 'add' }
  | { kind: 'edit'; card: PatientCard }
  | { kind: 'cancel'; card: PatientCard }
  | { kind: 'uninsure' }
  | { kind: 'attest'; card: PatientCard }

/** N° de carte comparé sans espaces ni tirets (comme la base pour les doublons). */
const normalize = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]/g, '')

function ratesText(rates: Rates): string {
  // Ordre du catalogue (consultation, soins, actes…), catégories couvertes seulement.
  const parts = CATALOG_CATEGORIES.filter((c) => rates[c.value]).map((c) => `${c.label} ${rates[c.value]} %`)
  return parts.length ? parts.join(' · ') : '—'
}

/** Date ISO + n jours (calcul en UTC, sans décalage d'heure). */
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function cardToDraft(card: PatientCard): CardDraft {
  return {
    insurerId: card.insurer_id,
    cardNumber: card.card_number,
    policyNumber: card.policy_number ?? '',
    subscriberName: card.subscriber_name ?? '',
    validFrom: card.valid_from,
    validTo: card.valid_to,
    rates: ratesToDraft(card.rates),
  }
}

/** Encadré « Assurance » de la fiche patient : état de la carte, saisie, renouvellement, historique. */
export function PatientInsuranceCard({ patient, pending }: { patient: Patient; pending?: PendingCard | null }) {
  const canUpdate = useCan('patient.update')
  const status = useInsuranceStatus(patient.id)
  const cards = usePatientCards(patient.id)
  const editable = canUpdate && patient.status !== 'DECEASED'
  const [rawMode, setMode] = useState<Mode>(pending && editable ? { kind: 'add' } : { kind: 'view' })
  // L'utilisateur a ouvert lui-même un formulaire depuis l'arrivée sur la fiche.
  const [opened, setOpened] = useState(false)
  const insurers = useInsurers(editable)
  const [draft, setDraft] = useState<CardDraft>(pending?.draft ?? EMPTY_CARD_DRAFT)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<{ field: CardField | null; message: string } | null>(
    pending
      ? { field: null, message: `La carte n’a pas été enregistrée : ${pending.error} Le patient reste non assuré tant que sa carte n’est pas enregistrée.` }
      : null,
  )
  const formRef = useRef<HTMLFormElement>(null)
  const errorId = useId()
  const add = useAddCard(patient.id)
  const update = useUpdateCard(patient.id)
  const cancel = useCancelCard(patient.id)
  const setType = useSetInsuranceType(patient.id)
  const attest = useRecordAttestation(patient.id)
  const [attestation, setAttestation] = useState({ reference: '', date: '' })

  const active = cards.data?.find((c) => c.status === 'ACTIVE') ?? null
  const others = cards.data?.filter((c) => c.status !== 'ACTIVE') ?? []
  const insured = patient.insurance_type === 'INSURED'
  const busy = add.isPending || update.isPending || cancel.isPending || setType.isPending || attest.isPending
  const mutationError = [add.error, update.error, cancel.error, setType.error, attest.error].find((e) => e) ?? null

  // Carte reprise après une coupure réseau alors qu'elle avait bien été enregistrée : pas de second envoi.
  const savedAnyway = pending && active && active.insurer_id === pending.draft.insurerId
    && normalize(active.card_number) === normalize(pending.draft.cardNumber)
  const skipPending = Boolean(savedAnyway) && !opened
  const mode: Mode = skipPending && rawMode.kind === 'add' ? { kind: 'view' } : rawMode
  const shownInfo = skipPending ? 'La carte a bien été enregistrée.' : null

  function reset() {
    add.reset()
    update.reset()
    cancel.reset()
    setType.reset()
    attest.reset()
    setProblem(null)
  }

  function open(next: Mode) {
    reset()
    setOpened(true)
    setMode(next)
    if (next.kind === 'add') {
      // Même assureur et mêmes taux que la carte en cours (sauf assureur suspendu) ; n° et dates à ressaisir.
      const sameInsurer = active && insurers.data?.find((i) => i.id === active.insurer_id)?.is_active !== false
      setDraft(active && sameInsurer ? { ...cardToDraft(active), cardNumber: '', validFrom: '', validTo: '' } : EMPTY_CARD_DRAFT)
    }
    if (next.kind === 'edit') setDraft(cardToDraft(next.card))
    if (next.kind === 'cancel') setReason('')
    if (next.kind === 'attest') setAttestation({ reference: '', date: todayIso() })
  }

  function submitAttestation(e: FormEvent) {
    e.preventDefault()
    if (mode.kind !== 'attest') return
    if (!attestation.reference.trim()) return setProblem({ field: null, message: 'Indiquez la référence de l’attestation.' })
    if (!attestation.date || attestation.date > todayIso()) {
      return setProblem({ field: null, message: 'Indiquez la date de l’attestation (pas dans le futur).' })
    }
    attest.mutate({ insuranceId: mode.card.id, reference: attestation.reference, attestedOn: attestation.date },
      { onSuccess: () => setMode({ kind: 'view' }) })
  }

  function submitCard(e: FormEvent) {
    e.preventDefault()
    // Correction d'une carte déjà expirée (faute de frappe) : la date passée est acceptée.
    const found = validateCard(draft, todayIso(), { allowExpired: mode.kind === 'edit' })
    setProblem(found)
    if (found) {
      formRef.current?.querySelector<HTMLElement>(`[name="card.${found.field}"]`)?.focus()
      return
    }
    const done = () => setMode({ kind: 'view' })
    if (mode.kind === 'edit') update.mutate({ card: mode.card, draft }, { onSuccess: done, onError: backOnConflict })
    else add.mutate({ draft, replacesId: active?.id }, { onSuccess: done })
  }

  function submitCancel(e: FormEvent) {
    e.preventDefault()
    if (mode.kind !== 'cancel') return
    if (!reason.trim()) return setProblem({ field: null, message: 'Indiquez pourquoi la carte est annulée.' })
    cancel.mutate({ card: mode.card, reason }, { onSuccess: () => setMode({ kind: 'view' }), onError: backOnConflict })
  }

  // Carte modifiée ailleurs entre-temps : retour à la carte rechargée (sinon chaque essai serait refusé).
  function backOnConflict(e: Error) {
    if (e instanceof ServiceError && e.code === '40001') setMode({ kind: 'view' })
  }

  // Dérogation possible : carte active qui expire dans 15 jours au plus, ou expirée depuis 30 jours au plus,
  // sans attestation ni nouvelle carte déjà saisie (la base refait les mêmes contrôles).
  const st = status.data
  const canAttest = Boolean(active && st && st.patient_insurance_id === active.id && !st.attestation_id && !st.attestation_withdrawn && !st.next_valid_from
    && (st.state === 'EXPIRING' || (st.state === 'EXPIRED' && (st.days_left ?? -999) >= -30)))

  const error = (skipPending ? null : problem?.message) ?? mutationError?.message ?? null
  const conflict = mutationError instanceof ServiceError && mutationError.code === '40001'

  return (
    <section aria-labelledby="insurance-title" className="space-y-3 rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="insurance-title" className="text-base font-semibold text-slate-800">Assurance</h3>
        <span className="rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">
          {insured ? 'Assuré(e)' : 'Non assuré(e)'}
        </span>
        {editable && mode.kind === 'view' && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button type="button" variant="dark" onClick={() => open({ kind: 'add' })}>
              {active ? 'Nouvelle carte' : 'Saisir une carte'}
            </Button>
            {active && canAttest && (
              <Button type="button" variant="outline" onClick={() => open({ kind: 'attest', card: active })}>
                Attestation de renouvellement
              </Button>
            )}
            {active && (
              <Button type="button" variant="outline" onClick={() => open({ kind: 'edit', card: active })}>Corriger la carte</Button>
            )}
            {active && (
              <Button type="button" variant="outline" onClick={() => open({ kind: 'cancel', card: active })}>Annuler la carte</Button>
            )}
            {insured && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => open({ kind: 'uninsure' })}>
                Passer en non assuré
              </Button>
            )}
            {!insured && active && (
              <Button type="button" variant="outline" disabled={busy}
                onClick={() => { reset(); setType.mutate({ expectedUpdatedAt: patient.updated_at, type: 'INSURED' }) }}>
                Repasser en assuré
              </Button>
            )}
          </div>
        )}
      </div>

      {status.data && <InsuranceStatusBanner status={status.data} />}
      {status.isError && <p role="alert" className="text-sm text-red-800">{status.error.message}</p>}

      {mode.kind === 'view' && active && (
        <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
          <div><dt className="text-xs font-semibold text-(--mod)">Assureur</dt><dd>{active.insurer ? `${active.insurer.name} (${active.insurer.code})` : '—'}</dd></div>
          <div><dt className="text-xs font-semibold text-(--mod)">N° de carte</dt><dd className="font-mono">{active.card_number}</dd></div>
          <div><dt className="text-xs font-semibold text-(--mod)">N° de police</dt><dd className="font-mono">{active.policy_number ?? '—'}</dd></div>
          <div><dt className="text-xs font-semibold text-(--mod)">Entité souscriptrice</dt><dd>{active.subscriber_name ?? '—'}</dd></div>
          <div><dt className="text-xs font-semibold text-(--mod)">Validité</dt><dd>du {formatDate(active.valid_from)} au {formatDate(active.valid_to)}</dd></div>
          <div className="sm:col-span-2 xl:col-span-3"><dt className="text-xs font-semibold text-(--mod)">Prise en charge</dt><dd>{ratesText(active.rates)}</dd></div>
        </dl>
      )}
      {mode.kind === 'view' && active && (!active.policy_number || !active.subscriber_name) && (
        <p className="text-sm text-amber-800">
          N° de police ou entité souscriptrice manquant : ils sont désormais obligatoires. Complétez-les à la prochaine
          correction ou sur la prochaine carte.
        </p>
      )}

      {(mode.kind === 'add' || mode.kind === 'edit') && (
        <form ref={formRef} onSubmit={submitCard} noValidate className="space-y-4 border-t border-slate-200 pt-3">
          <p className="text-sm text-slate-700">
            {mode.kind === 'edit'
              ? 'Correction d’une erreur de saisie. Une carte déjà utilisée sur une facture ne se corrige plus : saisissez une nouvelle carte.'
              : active
                ? 'La nouvelle carte remplace la carte en cours. Si elle commence plus tard, l’ancienne reste appliquée jusque-là.'
                : 'Le patient devient assuré dès l’enregistrement de sa carte.'}
          </p>
          <CardFields draft={draft} onChange={setDraft} insurers={insurers.data ?? []} lockInsurer={mode.kind === 'edit'}
            invalidField={problem?.field ?? null} errorId={errorId} />
          {error && <p id={errorId} role="alert" className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="flex gap-3">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer la carte'}</Button>
            <Button type="button" variant="outline" onClick={() => { reset(); setMode({ kind: 'view' }) }}>Annuler</Button>
          </div>
        </form>
      )}

      {mode.kind === 'attest' && (
        <form onSubmit={submitAttestation} noValidate className="space-y-3 border-t border-slate-200 pt-3">
          <p className="text-sm text-slate-700">
            Le patient présente une attestation de renouvellement de sa carte : le tarif assuré est maintenu
            au plus 30 jours après la fin de la carte (jusqu’au {formatDate(addDays(mode.card.valid_to, 30))}), ou jusqu’à
            la nouvelle carte. Le directeur financier voit cette dérogation et peut la retirer.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField label="Référence de l’attestation *" value={attestation.reference} maxLength={50} autoComplete="off"
              onChange={(e) => setAttestation((a) => ({ ...a, reference: e.target.value }))} />
            <TextField label="Date de l’attestation *" type="date" value={attestation.date} max={todayIso()}
              onChange={(e) => setAttestation((a) => ({ ...a, date: e.target.value }))} />
          </div>
          {error && <p role="alert" className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="flex gap-3">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer l’attestation'}</Button>
            <Button type="button" variant="outline" onClick={() => { reset(); setMode({ kind: 'view' }) }}>Retour</Button>
          </div>
        </form>
      )}

      {mode.kind === 'uninsure' && (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <p className="text-sm text-slate-700">
            Le patient paiera le tarif non assuré. Sa carte reste enregistrée mais ne sera plus appliquée.
          </p>
          <div className="flex gap-3">
            <Button type="button" variant="module" disabled={busy}
              onClick={() => setType.mutate({ expectedUpdatedAt: patient.updated_at, type: 'UNINSURED' }, { onSettled: () => setMode({ kind: 'view' }) })}>
              Confirmer : non assuré
            </Button>
            <Button type="button" variant="outline" onClick={() => setMode({ kind: 'view' })}>Retour</Button>
          </div>
        </div>
      )}

      {mode.kind === 'cancel' && (
        <form onSubmit={submitCancel} noValidate className="space-y-3 border-t border-slate-200 pt-3">
          <p className="text-sm text-slate-700">
            Annuler une carte saisie par erreur. Si elle remplaçait une ancienne carte, celle-ci est de nouveau appliquée.
          </p>
          <TextField label="Motif *" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p role="alert" className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="flex gap-3">
            <Button type="submit" variant="module" disabled={busy}>Annuler la carte</Button>
            <Button type="button" variant="outline" onClick={() => { reset(); setMode({ kind: 'view' }) }}>Retour</Button>
          </div>
        </form>
      )}

      {mode.kind === 'view' && shownInfo && <p role="status" className="text-sm text-emerald-800">{shownInfo}</p>}

      {mode.kind === 'view' && error && (
        <p role="alert" className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}{conflict ? ' La fiche a été rechargée : réessayez.' : ''}
        </p>
      )}

      {others.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-700">Anciennes cartes ({others.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {others.map((c) => (
              <li key={c.id} className="py-1.5">
                <span className="font-mono">{c.card_number}</span> · {c.insurer?.code ?? '—'} · du {formatDate(c.valid_from)} au{' '}
                {formatDate(c.valid_to)} · <span className="text-slate-600">{CARD_STATUS_LABELS[c.status] ?? c.status}</span>
                {c.cancel_reason ? <span className="text-slate-600"> ({c.cancel_reason})</span> : null}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
