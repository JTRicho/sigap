import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { formatFcfa, parseAmount } from '../components/money'
import { invoiceDuePath, isTicketError } from '../components/cashPaths'
import { useOpenEncounter } from '@/modules/queue/hooks/useQueues'
import { nightsText } from '../components/nights'
import { deliveryToForfait } from '../components/deliveryBilling'
import { emergencyToForfait } from '../components/emergencyBilling'
import { stayNights, stayToForfait } from '../components/stayBilling'
import { DeceasedNotice } from '../components/DeceasedNotice'
import { InstallmentChoice } from '../components/InstallmentChoice'
import { installmentError } from '../components/paymentDraft'
import { WaiverFields } from '../components/WaiverFields'
import { waiverDraftError, type WaiverDraft } from '../components/waiverDisplay'
import { useBillForfait, useCatalog, useDeliveriesToBill, useEmergenciesToBill, useImagingOrdersToBill, useLabOrdersToBill, useEncounterOpenInvoice, useForfaitAdvance, useInvoiceAndPay, useInvoiceQuote, useMyOpenSession, usePaymentMethods, useRequestWaiver, useStaysToBill, useSurgeriesToBill, useVisitBilling } from '../hooks/useCash'
import type { CatalogItem, DraftLine, EmergencyToBill, ForfaitToBill, PaymentMethod, StayToBill } from '../types'

const FORFAIT_TITLES: Record<ForfaitToBill['kind'], (n: string) => string> = {
  surgery: (n) => `Forfait de l’intervention ${n}`,
  delivery: (n) => `Forfait de l’accouchement ${n}`,
  imaging: (n) => `Examens de radiologie de la demande ${n}`,
  lab: (n) => `Examens de la demande ${n}`,
  stay: (n) => `Hospitalisation ${n}`,
  emergency: (n) => `Passage aux urgences ${n}`,
  complement: (n) => `Complément après réorientation : ${n}`,
}

/** Acte proposé d'office quand la venue n'a pas de type : la consultation générale. */
const DEFAULT_SERVICE_CODE = 'CONS-GEN'

/**
 * Identifiant de la demande. Depuis la file (un ticket = un passage à la caisse), il est gardé
 * le temps de l'onglet : après une coupure réseau ou un rechargement de page, le nouvel essai rend
 * la facture déjà enregistrée au lieu d'en créer une 2e. Hors file, il vit le temps de l'écran.
 */
function requestKey(userId: string, patientId: string, ticketId?: string, kind = 'pay'): string | null {
  return ticketId ? `sigap.cash.${kind === 'pay' ? 'request' : kind}:${userId}:${patientId}:${ticketId}` : null
}

function loadRequestId(key: string | null): string {
  if (!key) return crypto.randomUUID()
  try {
    const existing = sessionStorage.getItem(key)
    if (existing) return existing
    const created = crypto.randomUUID()
    sessionStorage.setItem(key, created)
    return created
  } catch {
    return crypto.randomUUID()
  }
}
function forgetRequestId(key: string | null) {
  if (!key) return
  try {
    sessionStorage.removeItem(key)
  } catch {
    // stockage indisponible : rien à effacer
  }
}


interface FormProps {
  userId: string
  patientId: string
  facilityId: string
  encounterId?: string
  ticketId?: string
  nextName: string | null
  catalog: CatalogItem[]
  methods: PaymentMethod[]
  backTo: string
  /** Forfait du bloc ou d'accouchement : une seule ligne, fixe (ni ajout, ni retrait, ni quantité). */
  forfait?: ForfaitToBill
  /** Type de la venue et son acte, proposé d'office. */
  visitType?: { name: string; serviceId: string | null }
  /** Séjour, passage ou demande d'examens : relire quand la base dit que le total a changé (soin noté, examen non réalisé…). */
  onReload?: (kept: KeptEntry) => void
  /** Saisie gardée après cette relecture. */
  kept?: KeptEntry | null
  reloadError?: string | null
}

/** Ce que le caissier a déjà saisi, repris après une relecture du séjour ou du passage. */
interface KeptEntry {
  mode: 'pay' | 'waiver'
  waiver: WaiverDraft
  methodId: string
  reference: string
  previousToPay: number
}

function InvoiceForm({ userId, patientId, facilityId, encounterId, ticketId, nextName, catalog, methods, backTo, forfait, visitType, onReload, kept, reloadError }: FormProps) {
  const navigate = useNavigate()
  const pay = useInvoiceAndPay()
  const defaultItem = visitType
    ? catalog.find((c) => c.id === visitType.serviceId)
    : catalog.find((c) => c.code === DEFAULT_SERVICE_CODE)
  const [lines, setLines] = useState<DraftLine[]>(
    forfait ? forfait.serviceIds.map((serviceId) => ({ serviceId, quantity: forfait.quantities?.[serviceId] ?? 1 })) : defaultItem ? [{ serviceId: defaultItem.id, quantity: 1 }] : [],
  )
  const [methodId, setMethodId] = useState(kept?.methodId ?? methods.find((m) => m.method_type === 'CASH')?.id ?? methods[0]?.id ?? '')
  const [receivedText, setReceivedText] = useState('')
  const [reference, setReference] = useState(kept?.reference ?? '')
  const [withoutTicket, setWithoutTicket] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [toAdd, setToAdd] = useState('')
  // Forfait : identifiant le temps de l'écran seulement (la base refuse de toute façon une 2e
  // facture pour la même intervention ou le même accouchement, et une facture annulée ne doit pas être rejouée).
  const storageKey = forfait ? null : requestKey(userId, patientId, ticketId)
  // Un identifiant par demande : double clic, coupure réseau ou rechargement ne facturent qu'une fois.
  const [requestId] = useState(() => loadRequestId(storageKey))
  // Dispense : identifiant distinct (une autre fonction de la base, un autre résultat).
  const waiverKey = forfait ? null : requestKey(userId, patientId, ticketId, 'waiver')
  const [waiverRequestId] = useState(() => loadRequestId(waiverKey))
  const askWaiver = useRequestWaiver()
  const [mode, setMode] = useState<'pay' | 'waiver'>(kept?.mode ?? 'pay')
  const [waiver, setWaiver] = useState<WaiverDraft>(kept?.waiver ?? { reason: '', comment: '' })

  const method = methods.find((m) => m.id === methodId)
  const isCash = method?.method_type === 'CASH'
  // Prix, taux et parts calculés par la base (tarif assuré si la carte est valide aujourd'hui).
  const quote = useInvoiceQuote(patientId, facilityId, lines, forfait?.kind === 'complement' ? forfait.id : undefined)
  const q = quote.data
  const quoteReady = q !== undefined && !quote.isPlaceholderData && !quote.isFetching && q.lines.length === lines.length
  const insured = q?.insurance ?? null
  const total = q?.total_amount ?? 0
  const toPay = q?.patient_amount ?? 0
  // Forfait du bloc ou d'accouchement : avance déjà versée déduite, et paiement possible en plusieurs fois.
  const splitKind = forfait?.kind === 'surgery' || forfait?.kind === 'delivery' ? forfait.kind : undefined
  const billForfait = useBillForfait()
  const advanceQuery = useForfaitAdvance(splitKind, forfait?.id ?? '')
  const [split, setSplit] = useState(false)
  const [splitText, setSplitText] = useState('')
  const advance = Math.min(advanceQuery.data ?? 0, toPay)
  const due = toPay - advance
  const payNow = split ? (parseAmount(splitText) ?? 0) : due
  const ready = quoteReady && (!splitKind || (advanceQuery.isSuccess && !advanceQuery.isFetching))
  const sending = pay.isPending || billForfait.isPending
  // L'assurance prend tout alors qu'une avance a été versée : l'avance doit d'abord être rendue.
  const advanceToReturn = ready && toPay === 0 && (advanceQuery.data ?? 0) > 0
  const received = parseAmount(receivedText)
  // Les forfaits et les examens se facturent seulement depuis leur intervention, accouchement ou demande.
  const available = forfait ? [] : catalog.filter((c) => !c.forfait && !lines.some((l) => l.serviceId === c.id))
  const useTicket = ticketId !== undefined && !withoutTicket

  function setQuantity(serviceId: string, quantity: number) {
    setLines((ls) => ls.map((l) => (l.serviceId === serviceId ? { ...l, quantity: Math.min(100, Math.max(1, quantity)) } : l)))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    // Un acte retiré du catalogue entre-temps disparaît de la facture.
    const known = lines.filter((l) => catalog.some((c) => c.id === l.serviceId))
    if (known.length !== lines.length) {
      setLines(known)
      return setLocalError('Un acte n’est plus proposé et a été retiré : vérifiez le total.')
    }
    if (lines.length === 0) return setLocalError('Ajoutez au moins un acte.')
    if (!quoteReady) return setLocalError('Calcul du montant en cours : réessayez dans un instant.')
    if (!ready) return setLocalError('Lecture de l’avance en cours : réessayez dans un instant.')
    if (!method) return setLocalError('Choisissez le mode de paiement.')
    const splitError = split && due > 0 ? installmentError(splitText, due) : null
    if (splitError) return setLocalError(splitError)
    if (payNow > 0 && isCash && (received === null || received < payNow)) {
      return setLocalError(`Saisissez le montant remis par le patient (au moins ${formatFcfa(payNow)}).`)
    }
    if (payNow > 0 && method.requires_reference && !reference.trim()) {
      return setLocalError(`Saisissez la référence de la transaction ${method.name}.`)
    }
    setLocalError(null)
    if (forfait && splitKind && (split || advance > 0)) {
      billForfait
        .mutateAsync({
          kind: splitKind,
          id: forfait.id,
          expectedTotal: total,
          expectedPatientAmount: toPay,
          expectedAdvance: advance,
          requestId,
          paymentMethodId: method.id,
          installment: payNow,
          amountReceived: isCash && payNow > 0 ? (received ?? undefined) : undefined,
          reference: method.requires_reference && payNow > 0 ? reference : undefined,
        })
        .then((r) => navigate(`/caisse/recu/${r.invoice_id}?retour=${encodeURIComponent(backTo)}`, { replace: true }))
        .catch(() => undefined) // le refus s'affiche via billForfait.error
      return
    }
    // mutateAsync : le reçu s'affiche même si l'écran a été rafraîchi pendant l'envoi.
    pay
      .mutateAsync({
        patientId,
        facilityId,
        encounterId,
        ticketId: useTicket ? ticketId : undefined,
        lines,
        paymentMethodId: method.id,
        amountReceived: isCash && toPay > 0 ? (received ?? undefined) : undefined,
        reference: method.requires_reference && toPay > 0 ? reference : undefined,
        expectedTotal: total,
        expectedPatientAmount: toPay,
        requestId,
        surgeryId: forfait?.kind === 'surgery' ? forfait.id : undefined,
        deliveryId: forfait?.kind === 'delivery' ? forfait.id : undefined,
        labOrderId: forfait?.kind === 'lab' ? forfait.id : undefined,
        imagingOrderId: forfait?.kind === 'imaging' ? forfait.id : undefined,
        stay: forfait?.stay ? { ...forfait.stay, admissionId: forfait.id } : undefined,
        emergency: forfait?.kind === 'emergency' ? { visitId: forfait.id, until: forfait.emergencyUntil } : undefined,
        complementEncounterId: forfait?.kind === 'complement' ? forfait.id : undefined,
      })
      .then((r) => {
        forgetRequestId(storageKey)
        navigate(`/caisse/recu/${r.invoice_id}?retour=${encodeURIComponent(backTo)}`, { replace: true })
      })
      .catch(() => undefined) // le refus s'affiche via pay.error
  }

  function submitWaiver(e: FormEvent) {
    e.preventDefault()
    const known = lines.filter((l) => catalog.some((c) => c.id === l.serviceId))
    if (known.length !== lines.length) {
      setLines(known)
      return setLocalError('Un acte n’est plus proposé et a été retiré : vérifiez le total.')
    }
    if (lines.length === 0) return setLocalError('Ajoutez au moins un acte.')
    if (!quoteReady) return setLocalError('Calcul du montant en cours : réessayez dans un instant.')
    const draftError = waiverDraftError(waiver)
    if (draftError || !waiver.reason) return setLocalError(draftError)
    setLocalError(null)
    askWaiver
      .mutateAsync({
        patientId,
        facilityId,
        encounterId,
        lines,
        reason: waiver.reason,
        comment: waiver.comment,
        expectedTotal: total,
        expectedPatientAmount: toPay,
        requestId: waiverRequestId,
        surgeryId: forfait?.kind === 'surgery' ? forfait.id : undefined,
        deliveryId: forfait?.kind === 'delivery' ? forfait.id : undefined,
        labOrderId: forfait?.kind === 'lab' ? forfait.id : undefined,
        imagingOrderId: forfait?.kind === 'imaging' ? forfait.id : undefined,
        stay: forfait?.stay ? { ...forfait.stay, admissionId: forfait.id } : undefined,
        emergency: forfait?.kind === 'emergency' ? { visitId: forfait.id, until: forfait.emergencyUntil } : undefined,
        complementEncounterId: forfait?.kind === 'complement' ? forfait.id : undefined,
      })
      .then((r) => {
        forgetRequestId(waiverKey)
        navigate(invoiceDuePath(r.invoice_id, ticketId, nextName, backTo), { replace: true })
      })
      .catch(() => undefined) // le refus s'affiche via askWaiver.error
  }

  function switchMode(next: 'pay' | 'waiver') {
    setLocalError(null)
    pay.reset()
    billForfait.reset()
    askWaiver.reset()
    setMode(next)
  }

  function addLine() {
    if (!toAdd) return
    setLines((ls) => (ls.some((l) => l.serviceId === toAdd) ? ls : [...ls, { serviceId: toAdd, quantity: 1 }]))
    setToAdd('')
  }

  const serverError = pay.error?.message ?? billForfait.error?.message ?? quote.error?.message ?? advanceQuery.error?.message
  const refused = pay.error ?? askWaiver.error
  // Un autre soin noté, corrigé ou déjà facturé : la liste gardée à l'écran est dépassée.
  const reload = onReload && refused instanceof ServiceError && (refused.code === '40001' || /^(Rien à facturer|Aucun prix|Tous les examens)/.test(refused.message)) && (
    <>
      <Button variant="outline" onClick={() => onReload({ mode, waiver, methodId, reference, previousToPay: toPay })}>Relire {forfait?.kind === 'emergency' ? 'le passage' : forfait?.kind === 'stay' ? 'le séjour' : 'la demande'} et recommencer</Button>
      {reloadError && <p role="alert" className="text-sm text-red-800">{reloadError}</p>}
    </>
  )
  const submitLabel = useTicket ? (nextName ? `Encaisser et envoyer à : ${nextName}` : 'Encaisser et terminer le passage') : 'Encaisser'
  return (
    <form onSubmit={mode === 'pay' ? submit : submitWaiver} noValidate className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <section aria-labelledby="actes" className="space-y-3">
        <h3 id="actes" className="font-semibold text-(--mod)">{forfait ? FORFAIT_TITLES[forfait.kind](forfait.number) : 'Actes facturés'}</h3>
        {insured ? (
          <p className="rounded-sm border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
            Assuré(e) : <strong>{insured.insurer_name}</strong> ({insured.insurer_code}), carte <span className="font-mono">{insured.card_number}</span>.
            Tarif assuré appliqué ; le patient paie sa part.
          </p>
        ) : q?.insured_without_valid_card ? (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Patient assuré sans carte valide aujourd’hui : <strong>tarif non assuré appliqué</strong>. S’il a une nouvelle carte, l’accueil peut la saisir sur sa fiche.
          </p>
        ) : null}
        {visitType && !forfait && !(visitType.serviceId && lines.some((l) => l.serviceId === visitType.serviceId)) && (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Ce patient vient pour « {visitType.name} » : {visitType.serviceId && defaultItem ? 'cet acte n’est pas dans la facture.' : 'son acte n’est plus au catalogue des prix. Choisissez l’acte, et prévenez le directeur financier.'}
          </p>
        )}
        {lines.length === 0 ? (
          <p className="text-slate-600">Aucun acte : ajoutez-en un ci-dessous.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Acte</th>
                <th className="py-1.5 pr-3 text-right font-medium">Prix</th>
                <th className="py-1.5 pr-3 text-center font-medium">Quantité</th>
                <th className="py-1.5 pr-3 text-right font-medium">Total</th>
                {insured && <th className="py-1.5 pr-3 text-right font-medium">Prise en charge</th>}
                {insured && <th className="py-1.5 pr-3 text-right font-medium">Part patient</th>}
                <th className="py-1.5"><span className="sr-only">Retirer</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((line) => {
                const item = catalog.find((c) => c.id === line.serviceId)
                if (!item) return null
                const priced = q?.lines.find((l) => l.service_id === line.serviceId && l.quantity === line.quantity)
                return (
                  <tr key={line.serviceId}>
                    <td className="py-1.5 pr-3">
                      {item.name}
                      {forfait?.details?.[line.serviceId] && <span className="block text-xs text-slate-600">{forfait.details[line.serviceId]}</span>}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono">{priced ? formatFcfa(priced.unit_price) : '…'}</td>
                    <td className="py-1.5 pr-3">
                      {forfait ? <p className="text-center font-mono">{line.quantity}</p> : (
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" aria-label={`Une de moins : ${item.name}`} disabled={line.quantity <= 1}
                          onClick={() => setQuantity(line.serviceId, line.quantity - 1)}
                          className="size-9 rounded-sm border border-slate-300 font-semibold disabled:opacity-40">−</button>
                        <output className="w-8 text-center font-mono" aria-live="polite" aria-label={`Quantité ${item.name}`}>{line.quantity}</output>
                        <button type="button" aria-label={`Une de plus : ${item.name}`} disabled={line.quantity >= 100}
                          onClick={() => setQuantity(line.serviceId, line.quantity + 1)}
                          className="size-9 rounded-sm border border-slate-300 font-semibold disabled:opacity-40">+</button>
                      </div>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono">{priced ? formatFcfa(priced.line_total) : '…'}</td>
                    {insured && <td className="py-1.5 pr-3 text-right font-mono">{priced ? `${priced.coverage_rate} %` : '…'}</td>}
                    {insured && <td className="py-1.5 pr-3 text-right font-mono">{priced ? formatFcfa(priced.patient_amount) : '…'}</td>}
                    <td className="py-1.5 text-right">
                      {!forfait && (
                      <button type="button" onClick={() => setLines((ls) => ls.filter((l) => l.serviceId !== line.serviceId))}
                        className="rounded-sm px-1.5 text-xs font-medium text-(--mod) underline hover:bg-slate-100">
                        Retirer<span className="sr-only"> {item.name}</span>
                      </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {available.length > 0 && (
          // Choix puis bouton : les flèches du clavier dans la liste n'ajoutent rien par erreur.
          <div className="flex max-w-lg items-end gap-2">
            <SelectField
              label="Ajouter un acte"
              className="flex-1"
              value={toAdd}
              onChange={(e) => setToAdd(e.target.value)}
              options={available.map((c) => ({ value: c.id, label: `${c.name} — ${formatFcfa(insured ? c.insured_price : c.unit_price)}` }))}
              placeholder="— choisir un acte —"
            />
            <Button variant="dark" disabled={!toAdd} onClick={addLine}>Ajouter</Button>
          </div>
        )}
        {kept && quoteReady && (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            {forfait?.kind === 'emergency' ? 'Passage relu' : forfait?.kind === 'stay' ? 'Séjour relu' : 'Demande relue'} : le montant à payer {toPay === kept.previousToPay ? `reste ${formatFcfa(toPay)}` : `passe de ${formatFcfa(kept.previousToPay)} à ${formatFcfa(toPay)}`}.
            {kept.reference && ' Si le patient a déjà payé l’ancien montant par téléphone ou par carte, prévenez le directeur financier avant de continuer.'}
          </p>
        )}
        {forfait?.left && (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Cette facture ne couvre pas tout : il restera à encaisser {forfait.left}.
          </p>
        )}
        <p className="text-xs text-slate-600">Les prix viennent du catalogue de la clinique et ne se modifient pas ici{insured ? ' (tarif assuré)' : ''}.</p>
      </section>

      {mode === 'waiver' ? (
        <section aria-labelledby="dispense" className="space-y-4 rounded-sm border border-slate-200 p-4">
          <h3 id="dispense" className="font-semibold text-(--mod)">Demander une dispense</h3>
          <div>
            <p className="text-sm text-slate-600">{insured ? 'Part du patient' : 'Montant de la facture'}</p>
            <p className="text-3xl font-semibold text-slate-900" aria-live="polite">{quoteReady ? formatFcfa(toPay) : 'Calcul…'}</p>
          </div>
          {advance > 0 && <p className="text-sm text-slate-700">L’avance de {formatFcfa(advance)} déjà versée est déduite : la dispense porte sur {formatFcfa(due)}.</p>}
          <p className="text-sm text-slate-700">
            La facture est enregistrée sans encaissement. Un responsable (directeur ou directeur
            financier) accorde tout ou partie, ou refuse. Le patient attend sa décision.
          </p>
          <WaiverFields draft={waiver} onChange={setWaiver} disabled={askWaiver.isPending} forSurgery={forfait?.kind === 'surgery'} />
          {(localError ?? askWaiver.error?.message) && (
            <p role="alert" className="text-sm text-red-800">{localError ?? askWaiver.error?.message}</p>
          )}
          <div className="flex flex-col gap-2">
            {reload}
            <Button type="submit" variant="module" disabled={askWaiver.isPending || lines.length === 0 || !quoteReady}>
              {askWaiver.isPending ? 'Envoi en cours…' : 'Envoyer la demande au responsable'}
            </Button>
            {!askWaiver.isPending && <Button variant="outline" onClick={() => switchMode('pay')}>Revenir au paiement</Button>}
          </div>
        </section>
      ) : (
      <section aria-labelledby="paiement" className="space-y-4 rounded-sm border border-slate-200 p-4">
        <h3 id="paiement" className="sr-only">Paiement</h3>
        {insured && quoteReady && (
          <dl className="grid grid-cols-[1fr_auto] gap-y-0.5 text-sm">
            <dt>Total de la facture</dt><dd className="text-right font-mono">{formatFcfa(total)}</dd>
            <dt>Part assureur ({insured.insurer_code})</dt><dd className="text-right font-mono">− {formatFcfa(q.insurer_amount)}</dd>
          </dl>
        )}
        {advance > 0 && ready && (
          <dl className="grid grid-cols-[1fr_auto] gap-y-0.5 text-sm">
            <dt>{insured ? 'Part du patient' : 'Total du forfait'}</dt><dd className="text-right font-mono">{formatFcfa(toPay)}</dd>
            <dt>Avance déjà versée</dt><dd className="text-right font-mono">− {formatFcfa(advance)}</dd>
          </dl>
        )}
        <div>
          <p className="text-sm text-slate-600">{advance > 0 ? 'Reste à payer' : insured ? 'Part du patient à payer' : 'Total à payer'}</p>
          <p className="text-3xl font-semibold text-slate-900" aria-live="polite">{lines.length === 0 ? formatFcfa(0) : ready ? formatFcfa(due) : 'Calcul…'}</p>
        </div>
        {advanceToReturn ? (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            L’assurance prend tout en charge, mais une avance de {formatFcfa(advanceQuery.data)} a été versée. Demandez au directeur financier de la faire rembourser, puis revenez facturer.
          </p>
        ) : ready && toPay === 0 && lines.length > 0 ? (
          <p className="text-sm text-slate-700">Prise en charge à 100 % : rien à encaisser. Validez pour enregistrer la facture.</p>
        ) : ready && due === 0 && lines.length > 0 ? (
          <p className="text-sm text-slate-700">L’avance couvre tout : rien à encaisser. Validez pour enregistrer la facture.</p>
        ) : (
        <>
        {splitKind && ready && due > 1 && <InstallmentChoice due={due} split={split} amountText={splitText} onSplit={(s) => { setSplit(s); setLocalError(null) }} onAmount={setSplitText} />}
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-(--mod)">Mode de paiement</legend>
          <div className="space-y-1">
            {methods.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name="method" value={m.id} checked={m.id === methodId}
                  onChange={() => setMethodId(m.id)} className="accent-(--mod)" />
                {m.name}
              </label>
            ))}
          </div>
        </fieldset>
        {isCash ? (
          <div className="space-y-1">
            <TextField label="Montant remis (FCFA)" inputMode="numeric" autoComplete="off" value={receivedText}
              onChange={(e) => setReceivedText(e.target.value)} />
            <p aria-live="polite" className={`min-h-5 text-sm font-semibold ${received === null || received >= payNow ? 'text-slate-900' : 'text-amber-900'}`}>
              {received === null || !ready || (split && payNow === 0) ? '' : received >= payNow ? `Monnaie à rendre : ${formatFcfa(received - payNow)}` : `Il manque ${formatFcfa(payNow - received)}.`}
            </p>
          </div>
        ) : method?.requires_reference ? (
          <TextField label="Référence de la transaction" autoComplete="off" maxLength={100} value={reference}
            onChange={(e) => setReference(e.target.value)} />
        ) : null}
        </>
        )}

        {(localError ?? serverError) && <p role="alert" className="text-sm text-red-800">{localError ?? serverError}</p>}
        <div className="flex flex-col gap-2">
          {reload}
          <Button type="submit" variant="module" disabled={sending || lines.length === 0 || !ready || advanceToReturn}>
            {sending ? 'Encaissement en cours…' : submitLabel}
          </Button>
          {/* Le passage n'a pas pu être terminé (patient remis en attente…) : on peut encaisser sans toucher à la file. */}
          {useTicket && isTicketError(serverError) && (
            <Button variant="outline" onClick={() => { pay.reset(); setWithoutTicket(true) }}>Encaisser sans terminer le passage</Button>
          )}
          {!sending && !(ready && due === 0) && (
            <Button variant="outline" onClick={() => switchMode('waiver')}>{forfait?.kind === 'delivery' ? 'La patiente' : 'Le patient'} ne peut pas payer : demander une dispense</Button>
          )}
          {!sending && <Link to={backTo} className="text-center text-sm text-slate-700 underline">Annuler</Link>}
        </div>
      </section>
      )}
    </form>
  )
}

/**
 * Facturation d'un patient et encaissement.
 * Depuis la file : ?patient=…&venue=…&ticket=…&suite=Consultation → encaisse et envoie à la suite.
 * Forfait du bloc : ?patient=…&intervention=… → une seule ligne, le forfait de l'intervention.
 * Forfait d'accouchement : ?patient=…&accouchement=… → le forfait du mode d'accouchement.
 * Examens : ?patient=…&examens=… → un acte par examen de la demande.
 * Séjour : ?patient=…&sejour=…(&partie=nuits|soins)(&jusqu=AAAA-MM-JJ) → ses nuits (jusqu'à cette date) et ses soins pas encore facturés.
 * Complément : ?patient=…&complement=<venue>(&ticket=…) → l'écart de prix après une réorientation.
 * Urgences : ?patient=…&urgence=… → la consultation et les soins du passage pas encore facturés.
 */
export function InvoiceNewPage() {
  const [params, setParams] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const encounterId = params.get('venue') ?? undefined
  const ticketId = params.get('ticket') ?? undefined
  const nextName = params.get('suite')
  const complementId = params.get('complement') ?? ''
  const surgeryId = complementId ? '' : (params.get('intervention') ?? '')
  const deliveryId = complementId || surgeryId ? '' : (params.get('accouchement') ?? '')
  const labOrderId = complementId || surgeryId || deliveryId ? '' : (params.get('examens') ?? '')
  const imagingOrderId = complementId || surgeryId || deliveryId || labOrderId ? '' : (params.get('radiologie') ?? '')
  const stayId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId ? '' : (params.get('sejour') ?? '')
  const partParam = params.get('partie')
  const stayPart = partParam === 'nuits' ? 'nights' : partParam === 'soins' ? 'cares' : 'all'
  const stayUntil = params.get('jusqu') ?? undefined
  const emergencyId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId || stayId ? '' : (params.get('urgence') ?? '')
  // Séjour ou passage : des soins peuvent s'ajouter pendant l'encaissement, la liste se relit.
  const liveId = stayId || emergencyId
  const forfaitId = complementId || surgeryId || deliveryId || labOrderId || imagingOrderId || liveId
  const { user } = useAuth()
  const session = useMyOpenSession(user?.userId ?? '')
  // Liste de l'établissement de la session de caisse (c'est là que la base facture).
  const sessionFacility = session.data?.facility_id ?? ''
  const surgeries = useSurgeriesToBill(surgeryId ? sessionFacility : '')
  const deliveries = useDeliveriesToBill(deliveryId ? sessionFacility : '')
  const labOrders = useLabOrdersToBill(labOrderId ? sessionFacility : '')
  const imagingOrders = useImagingOrdersToBill(imagingOrderId ? sessionFacility : '')
  const stays = useStaysToBill(stayId ? sessionFacility : '')
  const emergencies = useEmergenciesToBill(emergencyId ? sessionFacility : '')
  // Acte du type de venue (proposé d'office), ou complément dû après une réorientation.
  const complementBilling = useVisitBilling(complementId)
  const complementDue = complementBilling.data?.complement
  const toBill = complementId ? complementBilling : surgeryId ? surgeries : deliveryId ? deliveries : stayId ? stays : emergencyId ? emergencies : imagingOrderId ? imagingOrders : labOrders
  const emergencyFound = emergencies.data?.find((t) => t.visit_id === emergencyId && t.patient_id === patientId)
  const stayFound = stays.data?.find((t) => t.admission_id === stayId && t.patient_id === patientId)
  const surgeryFound = surgeries.data?.find((t) => t.surgery_id === surgeryId && t.patient_id === patientId)
  const deliveryFound = deliveries.data?.find((t) => t.delivery_id === deliveryId && t.patient_id === patientId)
  const labFound = labOrders.data?.find((t) => t.lab_order_id === labOrderId && t.patient_id === patientId)
  const imagingFound = imagingOrders.data?.find((t) => t.imaging_order_id === imagingOrderId && t.patient_id === patientId)
  const foundRow: ForfaitToBill | undefined = complementDue
    ? { kind: 'complement', id: complementId, number: complementBilling.data?.visit_type_name ?? '', serviceIds: [complementDue.service_id] }
    : surgeryFound
    ? { kind: 'surgery', id: surgeryFound.surgery_id, number: surgeryFound.surgery_number, serviceIds: surgeryFound.service_id ? [surgeryFound.service_id] : [] }
    : deliveryFound
      ? deliveryToForfait(deliveryFound)
      : labFound
        ? { kind: 'lab', id: labFound.lab_order_id, number: labFound.order_number, serviceIds: labFound.items.map((i) => i.service_id) }
        : imagingFound
          ? {
              kind: 'imaging', id: imagingFound.imaging_order_id, number: imagingFound.order_number,
              serviceIds: imagingFound.items.map((i) => i.service_id),
              quantities: Object.fromEntries(imagingFound.items.map((i) => [i.service_id, i.quantity])),
              details: Object.fromEntries(imagingFound.items.filter((i) => i.quantity > 1).map((i) => [i.service_id, 'les deux côtés'])),
            }
          : undefined
  // Gardée une fois trouvée : la ligne ne disparaît pas de l'écran quand la liste est rafraîchie
  // (pendant l'encaissement) ; si un autre poste l'a facturée entre-temps, la base le dira.
  const [keptRow, setKeptRow] = useState<ForfaitToBill | undefined>(undefined)
  // Complément : le patient a pu être réorienté de nouveau, vers un autre acte.
  if (foundRow && (foundRow.id !== keptRow?.id || (foundRow.kind === 'complement' && foundRow.serviceIds[0] !== keptRow.serviceIds[0]))) setKeptRow(foundRow)
  // Séjour ou passage aux urgences : même règle, avec une relecture demandée par le caissier quand la base refuse un total dépassé.
  // « count » fait repartir le formulaire des lignes à jour ; « entry » lui rend ce qui était déjà saisi.
  const [keptStay, setKeptStay] = useState<StayToBill | undefined>(undefined)
  const [reread, setReread] = useState<{ id: string; count: number; entry: KeptEntry | null; error: string | null }>({ id: '', count: 0, entry: null, error: null })
  if (stayFound && stayFound.admission_id !== keptStay?.admission_id && reread.id !== stayId) setKeptStay(stayFound)
  const [keptEmergency, setKeptEmergency] = useState<EmergencyToBill | undefined>(undefined)
  if (emergencyFound && emergencyFound.visit_id !== keptEmergency?.visit_id && reread.id !== emergencyId) setKeptEmergency(emergencyFound)
  const emergencyRow = keptEmergency?.visit_id === emergencyId && emergencyId !== '' ? keptEmergency : undefined
  const stayRow = keptStay?.admission_id === stayId && stayId !== '' ? keptStay : undefined
  const reloadLive = (entry: KeptEntry) => {
    const failed = (error: Error) => setReread((r) => ({ ...r, error: error.message }))
    const done = () => setReread((r) => ({ id: liveId, count: r.count + 1, entry, error: null }))
    if (emergencyId) {
      void emergencies.refetch().then(({ data, error }) => {
        if (error) return failed(error)
        setKeptEmergency(data?.find((t) => t.visit_id === emergencyId && t.patient_id === patientId))
        done()
      })
      return
    }
    void stays.refetch().then(({ data, error }) => {
      if (error) return failed(error)
      setKeptStay(data?.find((t) => t.admission_id === stayId && t.patient_id === patientId))
      done()
    })
  }
  // Demande d'examens : un examen a pu être noté non réalisé (il n'est plus facturé).
  const orderId = labOrderId || imagingOrderId
  const reloadOrder = (entry: KeptEntry) => {
    void (labOrderId ? labOrders : imagingOrders).refetch().then(({ error }) => {
      if (error) return setReread((r) => ({ ...r, error: error.message }))
      setKeptRow(undefined)
      setReread((r) => ({ id: orderId, count: r.count + 1, entry, error: null }))
    })
  }
  const nights = stayRow && stayPart !== 'cares' ? stayNights(stayRow) : []
  const forfaitRow = stayRow ? stayToForfait(stayRow, stayPart, stayUntil) : emergencyRow ? emergencyToForfait(emergencyRow) : keptRow?.id === forfaitId && forfaitId !== '' ? keptRow : foundRow
  const patientQuery = usePatient(patientId)
  const catalog = useCatalog()
  const methods = usePaymentMethods()
  const backTo = ticketId ? '/file-attente' : forfaitId || !patientId ? '/caisse' : `/patients/${patientId}`
  const patient = patientQuery.data?.patient
  // La venue a déjà une facture à payer (dispense en attente, reste à payer) : on la reprend.
  // Hors file (fiche patient) : la venue en cours du patient, comme le fait la base.
  // Forfait : jamais rattaché à une venue, donc pas de reprise d'une facture de venue.
  const openEncounter = useOpenEncounter(encounterId || forfaitId ? '' : patientId)
  // Le complément, lui, appartient à la venue.
  const lookupEncounter = complementId ? complementId : forfaitId ? '' : (encounterId ?? openEncounter.data?.encounter.id ?? '')
  const openInvoice = useEncounterOpenInvoice(lookupEncounter)
  const visitBilling = useVisitBilling(forfaitId ? '' : lookupEncounter)
  const loadError = (visitBilling.data ? null : visitBilling.error) ?? patientQuery.error ?? session.error ?? catalog.error ?? methods.error ?? openInvoice.error ?? (openEncounter.data === undefined ? openEncounter.error : null)
    // Une relecture automatique ratée ne ferme pas un encaissement commencé.
    ?? (forfaitRow ? null : toBill.error)
  // Relue à l'ouverture de l'écran : une facture annulée entre-temps ne renvoie pas vers elle.
  if (openInvoice.data && openInvoice.isFetchedAfterMount) {
    return <Navigate to={invoiceDuePath(openInvoice.data, ticketId, nextName, backTo)} replace />
  }

  // Déjà payé puis réorienté : seulement la différence, d'où que vienne le caissier (fiche patient, facture annulée…).
  if (!forfaitId && visitBilling.data?.complement) {
    const next = new URLSearchParams(params)
    next.set('patient', patientId)
    next.set('complement', lookupEncounter)
    return <Navigate to={`/caisse/facturer?${next.toString()}`} replace />
  }

  return (
    <ModulePage color="cash" title="Facturer et encaisser" icon="cash">
      {!patientId ? (
        <p className="text-slate-700">Aucun patient choisi. <Link to="/file-attente" className="underline">Aller à la file d’attente</Link></p>
      ) : !user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : loadError ? (
        <p role="alert" className="text-red-800">{loadError.message}</p>
      ) : patientQuery.isPending || session.isPending || catalog.isPending || methods.isPending || (!encounterId && !forfaitId && patientId !== '' && openEncounter.isPending)
        || (lookupEncounter !== '' && !openInvoice.isFetchedAfterMount) || (!forfaitId && lookupEncounter !== '' && visitBilling.isPending) || (forfaitId !== '' && session.data && toBill.isPending) ? (
        <p className="text-slate-600">Chargement…</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : !session.data ? (
        <p className="text-slate-700">
          Votre session de caisse n’est pas ouverte. <Link to="/caisse" className="font-medium text-(--mod) underline">Ouvrir ma session</Link>, puis revenez facturer depuis la file d’attente.
        </p>
      ) : forfaitId && !forfaitRow ? (
        <p className="text-slate-700">
          {complementId ? 'Il n’y a pas (ou plus) de complément à encaisser pour cette venue.'
            : surgeryId ? 'Cette intervention n’est plus à facturer (déjà facturée ou annulée).'
            : deliveryId ? 'Cet accouchement n’est pas (ou plus) à facturer dans votre établissement.'
              : stayId ? 'Cette hospitalisation n’a rien à encaisser pour l’instant.'
              : emergencyId ? 'Ce passage aux urgences n’a rien à encaisser pour l’instant.'
              : 'Ces examens ne sont pas (ou plus) à encaisser dans votre établissement (déjà facturés ou demande annulée).'}{' '}
          <Link to="/caisse" className="font-medium text-(--mod) underline">Revenir à la caisse</Link>
        </p>
      ) : forfaitRow && (forfaitRow.serviceIds.length === 0 || !forfaitRow.serviceIds.every((id) => catalog.data?.some((c) => c.id === id))) ? (
        <p className="text-slate-700">
          {forfaitRow.kind === 'lab' || forfaitRow.kind === 'imaging'
            ? 'Un examen de cette demande n’est plus au catalogue des prix'
            : forfaitRow.kind === 'stay' ? 'Une nuit ou un soin de ce séjour n’a pas de prix au catalogue'
            : forfaitRow.kind === 'emergency' ? 'La consultation ou un soin de ce passage n’a pas de prix au catalogue'
            : forfaitRow.kind === 'complement' ? 'Cette consultation n’est plus au catalogue des prix'
            : `Le forfait ${forfaitRow.kind === 'surgery' ? 'de cette intervention' : 'de cet accouchement'} n’est plus au catalogue des prix`} : prévenez le directeur financier.
        </p>
      ) : (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          {patient.status === 'DECEASED' && <DeceasedNotice patientId={patientId} />}
          {nights.length > 1 && (
            <SelectField label="Nuits à payer maintenant" className="max-w-md" value={stayUntil && nights.includes(stayUntil) ? stayUntil : nights.at(-1)}
              options={nights.map((n, i) => ({ value: n, label: `${i + 1} nuit${i > 0 ? 's' : ''} sur ${nights.length}, ${nightsText(nights.slice(0, i + 1))}` }))}
              onChange={(e) => {
                const next = new URLSearchParams(params)
                next.set('jusqu', e.target.value)
                setReread((r) => ({ ...r, entry: null }))
                setParams(next, { replace: true })
              }} />
          )}
          <InvoiceForm
            // Un autre forfait (lien suivi sans quitter la page) : formulaire neuf, avec sa ligne et ses identifiants.
            key={forfaitRow ? `${forfaitRow.kind}:${forfaitRow.id}:${forfaitRow.kind === 'complement' ? forfaitRow.serviceIds[0] : ''}:${stayPart}:${stayUntil ?? ''}:${reread.count}` : 'actes'}
            onReload={liveId ? reloadLive : orderId ? reloadOrder : undefined}
            kept={reread.id === (liveId || orderId) ? reread.entry : null}
            reloadError={reread.error}
            userId={user.userId}
            patientId={patientId}
            facilityId={user.facilityId}
            encounterId={encounterId}
            ticketId={ticketId}
            nextName={nextName}
            catalog={catalog.data ?? []}
            methods={methods.data ?? []}
            backTo={backTo}
            forfait={forfaitRow}
            visitType={visitBilling.data?.visit_type_name ? { name: visitBilling.data.visit_type_name, serviceId: visitBilling.data.service_id } : undefined}
          />
        </div>
      )}
    </ModulePage>
  )
}
