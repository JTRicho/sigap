import { useEffect, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { DocumentSheet } from '../components/DocumentSheet'
import { KIND_LABELS, PRINT_LABELS, documentPath, isRecent, isToday, issuePermission, newDocumentPath } from '../components/documentDisplay'
import { useCancelDocument, useDocument, useDocumentBilling, useRecordPrint, useWithdrawDuplicate } from '../hooks/useDocuments'
import type { DocumentBilling, DocumentDetail, PrintKind } from '../types'

function CancelForm({ id, onClose }: { id: string; onClose: () => void }) {
  const cancel = useCancelDocument()
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  function submit(e: FormEvent) {
    e.preventDefault()
    setMissing(!reason.trim())
    if (reason.trim()) cancel.mutate({ id, reason }, { onSuccess: onClose })
  }
  const message = missing ? 'Indiquez le motif de l’annulation.' : cancel.error?.message
  return (
    <form noValidate onSubmit={submit} className="max-w-lg space-y-2">
      <p className="text-sm text-slate-700">Le document reste dans le dossier avec la mention « annulé » et ne s’imprime plus. Reprenez la feuille déjà remise si vous le pouvez.</p>
      <TextField label="Motif de l’annulation" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={cancel.isPending}>Annuler ce document</Button>
        <Button variant="outline" onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

const PAID = ['PAID', 'WAIVED']

/** Où en est le paiement, en mots simples et sans montant. */
function billingText(billing: DocumentBilling, issued: boolean): string[] {
  const texts = (duplicate: boolean) => {
    const charges = billing.charges.filter((c) => c.is_duplicate === duplicate)
    if (charges.length === 0) return []
    const name = duplicate ? (charges.length > 1 ? 'Duplicatas' : 'Duplicata') : 'Document'
    if (!issued) {
      return charges.some((c) => c.status === 'PAID') ? [`Si le patient a payé ${duplicate ? 'le duplicata' : 'ce document'}, adressez-le au directeur financier pour le remboursement.`] : []
    }
    if (charges.every((c) => PAID.includes(c.status))) return [`${name} : payé${charges.length > 1 ? 's' : ''}.`]
    if (charges.some((c) => c.status === 'WAIVER_PENDING')) return [`${name} : dispense de paiement demandée.`]
    return [duplicate ? 'Duplicata à payer à la caisse.' : 'À payer à la caisse. Remettez le document sans attendre le paiement.']
  }
  return [...texts(false), ...texts(true)]
}

function Content({ detail }: { detail: DocumentDetail }) {
  const { document: d, prints, replacedBy } = detail
  const { user } = useAuth()
  const canCancelAny = useCan('document.cancel_any')
  const canIssue = useCan(issuePermission(d.kind))
  const billingQuery = useDocumentBilling(d.id)
  const billing = billingQuery.data
  const record = useRecordPrint()
  const withdraw = useWithdrawDuplicate()
  // Un duplicata payant se confirme : le patient aura à le régler.
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  // Une impression n'existe qu'après sa trace : la feuille n'est imprimable qu'entre les deux.
  const [printing, setPrinting] = useState<PrintKind | null>(null)
  useEffect(() => {
    const done = () => setPrinting(null)
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [])
  // Certains téléphones n'annoncent pas la fin de l'impression.
  useEffect(() => {
    if (!printing) return
    const timer = setTimeout(() => setPrinting(null), 120_000)
    return () => clearTimeout(timer)
  }, [printing])

  const issued = d.status === 'ISSUED'
  const mine = d.signed_by === user?.userId
  const canChange = issued && (mine || canCancelAny)
  // Un certificat dit ce que son signataire a constaté : personne d'autre ne le récrit.
  const canReplace = canIssue && issued && (mine || (canCancelAny && d.kind !== 'GENERAL' && d.kind !== 'REST'))
  const last = prints.at(-1)
  const toWithdraw = issued && last?.kind === 'DUPLICATE' && (last.printed_by === user?.userId || canCancelAny)
    ? billing?.charges.find((c) => c.is_duplicate && c.status === 'NOT_BILLED') : undefined
  const canReprint = issued && last !== undefined && ((mine && isToday(d.signed_at))
    || (last.printed_by === user?.userId && last.kind !== 'DUPLICATE' && isRecent(last.printed_at)))
  function print(spoiled: boolean) {
    if (record.isPending) return
    record.mutate({ id: d.id, spoiled }, {
      onSuccess: (p) => {
        flushSync(() => setPrinting(p.kind))
        window.print()
      },
    })
  }

  return (
    <div className="space-y-4">
      <div className="mx-auto max-w-2xl space-y-3">
        <p className="text-sm">
          <Link to={`/patients/${d.patient_id}`} className="font-medium text-(--mod) underline">
            Dossier de {patientFullName({ ...d.content.patient, middle_name: d.content.patient.middle_name ?? null })}
          </Link>
        </p>
        {!issued && (
          <div role="status" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <p><strong>Document annulé</strong>{d.cancelled_at && ` le ${formatFullDayTime(d.cancelled_at)}`}. Motif : {d.cancel_reason}</p>
            {replacedBy && <p>Remplacé par <Link to={documentPath(replacedBy.id)} className="font-mono underline">{replacedBy.document_number}</Link>.</p>}
          </div>
        )}
        {issued && prints.length === 0 && (
          <p role="status" className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
            Document délivré. Imprimez-le, signez-le à la main et mettez le cachet avant de le remettre.
          </p>
        )}
        {billing && billingText(billing, issued).map((t) => <p key={t} className="text-sm text-slate-800">{t}</p>)}
        {toWithdraw && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-800">
            Imprimé par erreur ?
            <Button variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(toWithdraw.id)}>Ne pas facturer ce duplicata</Button>
          </p>
        )}
        {withdraw.error && <p role="alert" className="text-sm text-red-800">{withdraw.error.message}</p>}
        {confirming && (
          <div role="group" aria-label="Duplicata payant" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>Le patient aura à payer ce duplicata à la caisse.{canReprint && ' Si la première feuille est ratée, choisissez plutôt «\u00a0Refaire une feuille ratée\u00a0», gratuit.'}</p>
            <div className="flex gap-2">
              <Button variant="module" autoFocus disabled={record.isPending} onClick={() => { setConfirming(false); print(false) }}>Imprimer le duplicata payant</Button>
              <Button variant="outline" onClick={() => setConfirming(false)}>Retour</Button>
            </div>
          </div>
        )}
        {record.error && <p role="alert" className="text-sm text-red-800">{record.error.message}</p>}
        {cancelling && canChange ? <CancelForm id={d.id} onClose={() => setCancelling(false)} /> : (
          <div className="flex flex-wrap gap-2 empty:hidden">
            {issued && <Button variant="module" disabled={record.isPending || confirming || (prints.length > 0 && billing === undefined && !billingQuery.isError)}
              onClick={() => (prints.length > 0 && billing?.duplicate_charged ? setConfirming(true) : print(false))}>{prints.length === 0 ? 'Imprimer' : `Imprimer un duplicata${billing?.duplicate_charged ? ' (payant)' : ''}`}</Button>}
            {canReprint && (
              <Button variant="outline" disabled={record.isPending} onClick={() => print(true)}>Refaire une feuille ratée</Button>
            )}
            {canReplace && (
              <Link to={newDocumentPath(d.patient_id, { remplace: d.id })} className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                Corriger et remplacer
              </Link>
            )}
            {canChange && <Button variant="outline" className="text-red-800" onClick={() => setCancelling(true)}>Annuler…</Button>}
          </div>
        )}
      </div>
      <DocumentSheet document={d} printKind={printing} printing={printing !== null} />
      {/* Impression par le menu du navigateur : sans trace, donc sans document. */}
      {printing === null && <p className="sigap-print hidden print:block">Ce document s’imprime avec les boutons de SIGAP, pas avec le menu du navigateur.</p>}
      <section aria-labelledby="prints-title" className="mx-auto max-w-2xl text-sm">
        <h3 id="prints-title" className="font-semibold text-slate-800">Impressions</h3>
        {prints.length === 0 ? <p className="text-slate-600">Pas encore imprimé.</p> : (
          <ul className="divide-y divide-slate-100">
            {prints.map((p) => <li key={p.id} className="py-1">{formatFullDayTime(p.printed_at)} · {PRINT_LABELS[p.kind]}{p.printedByName && ` · ${p.printedByName}`}</li>)}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Un document délivré : le lire, l'imprimer, l'annuler ou le remplacer. */
export function DocumentPage() {
  const { documentId = '' } = useParams()
  const { data, isPending, isError, error } = useDocument(documentId)
  return (
    <ModulePage color="patients" title={data ? KIND_LABELS[data.document.kind] : 'Document'} icon="folder">
      {isPending ? <p className="text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="text-red-800">{error.message}</p>
        : !data ? <p className="text-slate-700">Ce document est introuvable, ou votre profil ne permet pas de le lire.</p>
        : <Content key={documentId} detail={data} />}
    </ModulePage>
  )
}
