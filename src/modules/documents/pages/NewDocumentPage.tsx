import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import type { Patient } from '@/modules/patients/types'
import { DocumentForm } from '../components/DocumentForm'
import { DocumentSheet } from '../components/DocumentSheet'
import { draftFrom, draftProblem, examOptions, initialDraft, mustSayPresent, toIssueInput, unavailable } from '../components/documentDraft'
import { GROUPS, KINDS, documentPath, issuePermission } from '../components/documentDisplay'
import { useDocument, useDocumentSources, useIssueDocument, usePreviewDocument } from '../hooks/useDocuments'
import type { DocumentDraft, DocumentSources, MedicalDocument } from '../types'

function Editor({ patient, sources, replaces }: { patient: Patient; sources: DocumentSources; replaces: MedicalDocument | null }) {
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const deceased = patient.status === 'DECEASED'
  const canMedical = useCan('document.issue_medical')
  const permissions = useAuth().user?.permissions ?? []
  const preview = usePreviewDocument()
  const issue = useIssueDocument()
  const [draft, setDraft] = useState<DocumentDraft>(() => {
    const base = initialDraft(sources, {
      consultation: search.get('consultation'), sejour: search.get('sejour'), venue: search.get('venue'),
      accouchement: search.get('accouchement'), intervention: search.get('intervention'),
    }, todayIso())
    if (replaces) {
      const old = draftFrom(replaces, base)
      return examOptions(sources).some((x) => x.value === old.exam) ? old : { ...old, exam: '' }
    }
    // Parti d'une grossesse, d'un accouchement ou d'une intervention : le document est déjà choisi, s'il est possible.
    const kind = search.get('accouchement') ? 'DELIVERY' : search.get('grossesse') ? 'PREGNANCY' : search.get('intervention') ? 'OPERATIVE_REPORT' : null
    if (kind && permissions.includes(issuePermission(kind)) && !unavailable(kind, sources, deceased, false)) return { ...base, kind }
    return canMedical || permissions.includes('document.issue_maternity') ? base : { ...base, kind: 'PRESENCE' }
  })
  const [problem, setProblem] = useState<string | null>(null)
  // Le même numéro d'envoi tant que l'aperçu ne change pas : un double clic ne crée pas deux documents.
  const [ready, setReady] = useState<{ sheet: MedicalDocument; requestId: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  const blocker = useBlocker(({ nextLocation }) => dirty && !nextLocation.pathname.startsWith('/documents/'))
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const formRef = useRef<HTMLDivElement>(null)
  const reviewRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (ready) reviewRef.current?.focus() }, [ready])
  const today = todayIso()
  // Sans réponse du serveur, le document est peut-être déjà délivré : on renvoie le même, sans le changer.
  const unsure = issue.error instanceof ServiceError && issue.error.code === null
  const kinds = KINDS.filter((k) => permissions.includes(issuePermission(k.kind)) && (k.group !== 'Grossesse et accouchement' || patient.gender === 'F') && (!replaces || k.kind === replaces.kind))
  const blocked = draft.kind ? unavailable(draft.kind, sources, deceased, !!replaces) : null

  function set(change: Partial<DocumentDraft>) {
    setDraft((d) => ({ ...d, ...change }))
    setDirty(true)
    setProblem(null)
    preview.reset()
  }

  /** Choix à la souris ou au doigt : les champs, sous la liste, viennent à l'écran. Au clavier, la liste ne bouge pas. */
  function showForm() {
    requestAnimationFrame(() => formRef.current?.scrollIntoView?.({ block: 'nearest' }))
  }

  function review() {
    const found = blocked ?? draftProblem(draft, !!replaces)
      ?? (mustSayPresent(draft, sources, deceased, today) && !draft.stillPresent ? 'Dites si le patient est encore là.' : null)
    setProblem(found)
    if (found) return
    preview.mutate(toIssueInput(draft, patient.id, replaces?.id ?? null), {
      onSuccess: (sheet) => setReady({ sheet, requestId: crypto.randomUUID() }),
    })
  }

  function sign() {
    if (!ready || issue.isPending) return
    issue.mutate({ input: toIssueInput(draft, patient.id, replaces?.id ?? null), requestId: ready.requestId }, {
      onSuccess: (d) => navigate(documentPath(d.id), { replace: true }),
    })
  }

  const leaving = blocker.state === 'blocked' && (
    <Dialog title="Quitter sans délivrer ?" color="patients" onClose={() => blocker.reset()}>
      <p className="text-slate-800">Ce document n’est pas délivré : ce que vous avez écrit sera perdu.</p>
      <div className="mt-4 flex gap-2">
        <Button variant="module" data-autofocus onClick={() => blocker.reset()}>Rester ici</Button>
        <Button variant="outline" onClick={() => blocker.proceed()}>Quitter</Button>
      </div>
    </Dialog>
  )

  if (ready) {
    const { signer } = ready.sheet.content
    return (
      <div className="space-y-4">
        {leaving}
        <p ref={reviewRef} tabIndex={-1} className="mx-auto max-w-2xl text-sm text-slate-800 outline-none">
          Relisez le document. Une fois délivré, il ne se modifie plus : une erreur se corrige en le remplaçant.
        </p>
        <DocumentSheet document={ready.sheet} />
        <div className="mx-auto max-w-2xl space-y-3">
          {draft.kind !== 'PRESENCE' && !signer.license && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Votre numéro d’inscription à l’Ordre n’est pas dans votre dossier du personnel. Écrivez-le à la main sur la feuille, et demandez aux ressources humaines de l’ajouter.
            </p>
          )}
          {issue.error && <p role="alert" className="text-sm text-red-800">{unsure ? 'Pas de réponse du serveur. Appuyez sur « Réessayer » : le document ne sera pas délivré deux fois.' : issue.error.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="module" disabled={issue.isPending} onClick={sign}>{issue.isPending ? 'Envoi…' : unsure ? 'Réessayer' : 'Délivrer ce document'}</Button>
            {!unsure && <Button variant="outline" disabled={issue.isPending} onClick={() => { issue.reset(); setReady(null) }}>Modifier</Button>}
          </div>
        </div>
      </div>
    )
  }

  const message = problem ?? preview.error?.message
  return (
    <form noValidate className="max-w-3xl space-y-5" onSubmit={(e) => { e.preventDefault(); review() }}>
      {leaving}
      <div>
        <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
        <p className="text-sm text-slate-700"><span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}</p>
      </div>
      {replaces && (
        <p className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
          Vous remplacez le document <span className="font-mono">{replaces.document_number}</span>. Il sera annulé au moment où vous délivrerez le nouveau.
        </p>
      )}
      <fieldset disabled={preview.isPending} className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-(--mod)">Document à délivrer</legend>
          <div className="space-y-4">
            {GROUPS.filter((group) => kinds.some((k) => k.group === group)).map((group) => (
              <div key={group} role="group" aria-label={group}>
                {kinds.length > 1 && <p className="mb-1 text-sm text-slate-700">{group}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {kinds.filter((k) => k.group === group).map((k) => {
                    const reason = unavailable(k.kind, sources, deceased, !!replaces)
                    return (
                      <label key={k.kind} className={`flex items-start gap-2 rounded-sm border p-3 ${draft.kind === k.kind ? 'border-(--mod) bg-[color-mix(in_oklab,var(--mod)_6%,white)]' : 'border-slate-200'} ${reason ? 'text-slate-600' : 'cursor-pointer'}`}>
                        <input type="radio" name="kind" className="mt-1 size-4 accent-(--mod)" disabled={reason !== null} checked={draft.kind === k.kind} onChange={() => set({ kind: k.kind })}
                          onClick={(e) => { if (e.detail > 0) showForm() }} />
                        <span>
                          <span className="block font-semibold">{k.label}</span>
                          <span className="block text-sm">{reason ?? k.help}</span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <div ref={formRef}>{draft.kind && !blocked && <DocumentForm draft={draft} sources={sources} deceased={deceased} set={set} />}</div>
        {replaces && <TextField label="Motif du remplacement" maxLength={300} value={draft.replaceReason} onChange={(e) => set({ replaceReason: e.target.value })} />}
      </fieldset>
      {message && <p role="alert" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">{message}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="module" disabled={preview.isPending}>{preview.isPending ? 'Préparation…' : 'Voir le document'}</Button>
        <Link to={replaces ? documentPath(replaces.id) : `/patients/${patient.id}`} className="text-sm underline">Annuler</Link>
      </div>
    </form>
  )
}

/** Délivrer un document : choisir, compléter, relire, puis délivrer. */
export function NewDocumentPage() {
  const { patientId = '' } = useParams()
  const [search] = useSearchParams()
  const replacesId = search.get('remplace') ?? ''
  const patient = usePatient(patientId)
  const sources = useDocumentSources(patientId)
  const replaced = useDocument(replacesId)
  const old = replaced.data?.document ?? null
  const error = patient.error ?? sources.error ?? (replacesId ? replaced.error : null)
  const waiting = patient.isPending || !sources.isFetchedAfterMount || (replacesId !== '' && replaced.isPending)
  return (
    <ModulePage color="patients" title={replacesId ? 'Remplacer un document' : 'Délivrer un document'} icon="edit">
      {/* Une relecture en échec ne remplace pas ce qui est en cours de saisie. */}
      {error && (!patient.data || !sources.data || (replacesId && !old)) ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : waiting ? (
        <p className="text-slate-600">Chargement…</p>
      ) : !patient.data || !sources.data ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : replacesId && (!old || old.patient_id !== patientId || old.status !== 'ISSUED') ? (
        <p className="text-slate-700">Le document à remplacer est introuvable ou déjà annulé. <Link to={`/patients/${patientId}`} className="underline">Retour au dossier</Link></p>
      ) : (
        <Editor key={`${patientId}-${replacesId}`} patient={patient.data.patient} sources={sources.data} replaces={old} />
      )}
    </ModulePage>
  )
}
