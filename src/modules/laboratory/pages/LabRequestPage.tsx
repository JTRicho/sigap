import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { SAMPLE_LABELS, SECTION_LABELS, SECTION_ORDER, formatTurnaround } from '../components/labDisplay'
import { labOrderPath, safeReturn } from '../components/labPaths'
import { TextAreaField } from '../components/TextAreaField'
import { useLabTests, usePatientLabOrders, usePendingLabTests, useRequestExternalLabOrder, useRequestLabOrder } from '../hooks/useLab'
import type { LabOrderRow, LabOrigin, LabPriority, LabTestChoice } from '../types'

/** Sans accents ni majuscules, pour la recherche. */
function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/**
 * Demande d'examens pour un patient : ?patient=… et, au plus, ?consultation=… / ?cpn=… / ?intervention=…
 * (la demande y est rattachée). ?retour=… : écran où revenir.
 * external : ordonnance d'un médecin extérieur, saisie par l'accueil ou le laboratoire (patient venu
 * seulement pour des examens) ; le nom du prescripteur est demandé.
 */
export function LabRequestPage({ external = false }: { external?: boolean }) {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const origin: LabOrigin = {
    consultationId: params.get('consultation') ?? undefined,
    antenatalVisitId: params.get('cpn') ?? undefined,
    surgeryId: params.get('intervention') ?? undefined,
  }
  const backTo = safeReturn(params.get('retour'), patientId ? `/patients/${patientId}` : '/patients')
  const { user } = useAuth()
  const navigate = useNavigate()
  const patientQuery = usePatient(patientId)
  const tests = useLabTests(external)
  const internalRequest = useRequestLabOrder()
  const externalRequest = useRequestExternalLabOrder()
  const request = external ? externalRequest : internalRequest
  const canView = useCan('lab.view')
  const canCollect = useCan('lab.collect')
  const inFlight = useRef(false)
  // Un identifiant par écran : un double clic ou une coupure réseau ne créent qu'une demande.
  // Après un refus, une saisie modifiée repart avec un nouvel identifiant (sinon la base rendrait
  // une demande déjà enregistrée au lieu de la nouvelle sélection).
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  // L'accueil ne lit pas les demandes : pas d'avertissement « déjà demandé » pour lui.
  const openOrders = usePatientLabOrders(patientId, canView)
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [priority, setPriority] = useState<LabPriority>('ROUTINE')
  const [clinicalInfo, setClinicalInfo] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [prescriber, setPrescriber] = useState('')
  const [originName, setOriginName] = useState('')
  const [contact, setContact] = useState('')
  const [identityChecked, setIdentityChecked] = useState(false)
  const [done, setDone] = useState<LabOrderRow | null>(null)
  const patient = patientQuery.data?.patient

  const all = useMemo(() => tests.data ?? [], [tests.data])
  const groups = useMemo(() => {
    const q = normalize(search.trim())
    const shown = q ? all.filter((t) => normalize(`${t.name} ${t.code}`).includes(q)) : all
    return SECTION_ORDER.map((section) => ({ section, tests: shown.filter((t) => t.section === section) }))
      .filter((g) => g.tests.length > 0)
  }, [all, search])
  const chosen = selected.map((id) => all.find((t) => t.id === id)).filter((t): t is LabTestChoice => t !== undefined)
  // Accueil (sans lecture des demandes) : la base dit seulement lesquels des examens cochés sont déjà en attente.
  const pendingTests = usePendingLabTests(patientId, user?.facilityId ?? '', selected, !canView)
  const total = chosen.reduce((sum, t) => sum + (t.price ?? 0), 0)
  const unpriced = chosen.some((t) => t.price === null)
  // Examens déjà demandés et pas encore rendus : évite de faire payer deux fois le patient.
  const pending = new Map<string, string>()
  for (const o of openOrders.data ?? []) {
    if (o.status === 'CANCELLED' || o.status === 'COMPLETED') continue
    for (const i of o.items) {
      if (i.status !== 'VALIDATED' && i.status !== 'NOT_DONE' && !pending.has(i.test_code)) pending.set(i.test_code, o.order_number)
    }
  }
  for (const p of pendingTests.data ?? []) {
    const code = all.find((t) => t.id === p.lab_test_id)?.code
    if (code && !pending.has(code)) pending.set(code, p.order_number)
  }
  const duplicates = chosen.filter((t) => pending.has(t.code))

  function edited() {
    // Refus de la base seulement (code connu) : après une coupure réseau, la demande a peut-être été
    // enregistrée ; on garde l'identifiant pour ne pas la créer deux fois.
    if (request.error instanceof ServiceError && request.error.code !== null) {
      request.reset()
      setRequestId(crypto.randomUUID())
    }
  }

  function toggle(id: string) {
    edited()
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  function submit() {
    if (inFlight.current || !patient || !user?.facilityId) return
    if (chosen.length === 0) return setFormError('Cochez au moins un examen.')
    if (chosen.length > 30) return setFormError('Une demande ne peut pas dépasser 30 examens.')
    if (external && prescriber.trim().length < 3) return setFormError('Indiquez le nom du médecin qui a rédigé l’ordonnance.')
    if (external && !identityChecked) return setFormError('Vérifiez que le nom et l’âge sur l’ordonnance sont bien ceux de ce patient.')
    setFormError(null)
    inFlight.current = true
    const common = { patientId: patient.id, facilityId: user.facilityId, testIds: chosen.map((t) => t.id), priority, clinicalInfo, requestId }
    const sent = external
      ? externalRequest.mutateAsync({ ...common, prescriber, origin: originName, contact })
      : internalRequest.mutateAsync({ ...common, origin })
    sent
      .then((o) => (canView ? navigate(labOrderPath(o.id, backTo), { replace: true }) : setDone(o)), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <ModulePage color="lab" title={external ? 'Examens sur ordonnance extérieure' : 'Demander des examens de laboratoire'} icon="flask">
      {done ? (
        <div role="status" className="max-w-xl space-y-3">
          <p className="text-lg font-semibold text-(--mod)">Demande {done.order_number} enregistrée.</p>
          <p className="text-slate-800">
            {done.priority === 'URGENT'
              ? 'Demande urgente : envoyez le patient au laboratoire. Il réglera ensuite à la caisse.'
              : 'Envoyez le patient à la caisse pour régler les examens, puis au laboratoire pour le prélèvement. Si la caisse a accepté qu’il paie plus tard, il va directement au laboratoire.'}
          </p>
          <p className="text-sm text-slate-700">La caisse retrouve la demande dans « À facturer, par patient ».</p>
          <p className="text-sm text-slate-700">Erreur de saisie ? Demandez au laboratoire d’annuler la demande {done.order_number}.</p>
          <Link to={backTo} className="inline-block text-sm font-medium text-(--mod) underline">Retour au dossier du patient</Link>
        </div>
      ) : !patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>), puis
          « Demander des examens ».
        </p>
      ) : patientQuery.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Ce patient est enregistré comme décédé : aucune demande d’examens n’est possible.</p>
      ) : (
        <form className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div className="min-w-0 space-y-4">
            <div>
              <h2 className="text-2xl font-light text-(--mod)">
                <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
              </h2>
              <p className="text-sm text-slate-700">
                <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
              </p>
            </div>
            <TextField label="Rechercher un examen" type="search" autoComplete="off" value={search}
              placeholder="ex. goutte épaisse, NFS, glycémie" onChange={(e) => setSearch(e.target.value)} className="max-w-md" />
            {tests.isPending ? (
              <p className="text-slate-600">Chargement des examens…</p>
            ) : tests.isError ? (
              <p role="alert" className="text-red-800">{tests.error.message}</p>
            ) : groups.length === 0 ? (
              <p className="text-slate-600">{all.length === 0 ? 'Aucun examen n’est encore proposé : prévenez le laboratoire.' : 'Aucun examen ne correspond à la recherche.'}</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {groups.map((g) => (
                  <fieldset key={g.section} className="rounded-sm border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-semibold text-(--mod)">{SECTION_LABELS[g.section]}</legend>
                    <ul className="space-y-1">
                      {g.tests.map((t) => (
                        <li key={t.id}>
                          <label className="flex cursor-pointer items-start gap-2 rounded-sm px-1 py-0.5 text-sm hover:bg-slate-50">
                            <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={selected.includes(t.id)}
                              disabled={request.isPending} onChange={() => toggle(t.id)} />
                            <span className="flex-1">
                              <span className="text-slate-900">{t.name}</span>
                              {pending.has(t.code) && (
                                <span className="block text-xs font-semibold text-amber-900">Déjà demandé, en attente ({pending.get(t.code)})</span>
                              )}
                              <span className="block text-xs text-slate-600">
                                {SAMPLE_LABELS[t.sample_type] ?? t.sample_type}
                                {t.turnaround_minutes ? ` · résultat en ${formatTurnaround(t.turnaround_minutes)} environ` : ''}
                              </span>
                            </span>
                            {external && <span className="font-mono text-xs text-slate-700">{t.price === null ? '—' : formatFcfa(t.price)}</span>}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </fieldset>
                ))}
              </div>
            )}
          </div>

          <aside className="space-y-4 self-start rounded-sm border border-slate-200 p-4 lg:sticky lg:top-0">
            <section aria-labelledby="lab-selection">
              <h3 id="lab-selection" className="font-semibold text-(--mod)">
                {chosen.length === 0 ? 'Aucun examen coché' : chosen.length === 1 ? '1 examen coché' : `${chosen.length} examens cochés`}
              </h3>
              {duplicates.length > 0 && (
                <p role="status" className="mt-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
                  Déjà demandé et pas encore rendu : {duplicates.map((t) => `${t.name} (${pending.get(t.code)})`).join(', ')}.
                  Le patient paierait deux fois : décochez si ce n’est pas voulu.
                </p>
              )}
              {chosen.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-sm">
                  {chosen.map((t) => (
                    <li key={t.id} className="flex items-center gap-2">
                      <span className="flex-1">{t.name}</span>
                      <button type="button" onClick={() => toggle(t.id)} disabled={request.isPending}
                        className="rounded-sm px-1 text-xs text-(--mod) underline hover:bg-slate-100">
                        Retirer<span className="sr-only"> {t.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {external && chosen.length > 0 && (
                <p className="mt-2 text-sm text-slate-700">
                  Total indicatif : <strong className="font-mono">{formatFcfa(total)}</strong>
                  <span className="block text-xs text-slate-600">
                    Tarif non assuré. Un patient assuré paie seulement sa part, calculée à la caisse.
                    {unpriced && ' Un examen coché n’a pas de prix au catalogue : prévenez le directeur financier.'}
                  </span>
                </p>
              )}
            </section>
            {external && (
              <fieldset disabled={request.isPending} className="space-y-2">
                <legend className="mb-1 text-sm font-semibold text-(--mod)">Ordonnance</legend>
                <TextField label="Médecin prescripteur (nom sur l’ordonnance)" autoComplete="off" value={prescriber} maxLength={150}
                  placeholder="ex. Dr Agbo" onChange={(e) => { edited(); setPrescriber(e.target.value) }} />
                <TextField label="Établissement ou cabinet (facultatif)" autoComplete="off" value={originName} maxLength={150}
                  placeholder="ex. Cabinet Les Palmiers, Cotonou" onChange={(e) => { edited(); setOriginName(e.target.value) }} />
                <TextField label="Téléphone du prescripteur (conseillé)" type="tel" autoComplete="off" value={contact} maxLength={50}
                  placeholder="pour signaler une valeur critique" onChange={(e) => { edited(); setContact(e.target.value) }} />
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={identityChecked}
                    onChange={(e) => setIdentityChecked(e.target.checked)} />
                  <span>Le nom et l’âge écrits sur l’ordonnance sont bien ceux de ce patient ({patientFullName(patient)}, {patientSexAge(patient)}).</span>
                </label>
                {pendingTests.isError && (
                  <p role="alert" className="text-xs text-red-800">Impossible de vérifier les examens déjà demandés : demandez au patient.</p>
                )}
              </fieldset>
            )}
            {external && !canCollect ? (
              <p className="text-xs text-slate-700">
                Urgence : envoyez le patient au laboratoire avec son ordonnance, c’est le laboratoire qui décide de l’urgence.
              </p>
            ) : (
            <fieldset disabled={request.isPending}>
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Priorité</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="priority" className="accent-(--mod)" checked={priority === 'ROUTINE'} onChange={() => { edited(); setPriority('ROUTINE') }} />
                Normale
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="priority" className="accent-(--mod)" checked={priority === 'URGENT'} onChange={() => { edited(); setPriority('URGENT') }} />
                Urgente
              </label>
              {priority === 'URGENT' && (
                <p className="mt-1 text-xs text-slate-700">Le laboratoire peut prélever tout de suite, avant le passage à la caisse.</p>
              )}
            </fieldset>
            )}
            <TextAreaField label="Renseignements cliniques (facultatif)" maxLength={1000} value={clinicalInfo}
              disabled={request.isPending} placeholder="ex. fièvre depuis 3 jours, sous traitement…"
              onChange={(e) => { edited(); setClinicalInfo(e.target.value) }} />
            {(formError ?? request.error?.message) && (
              <p role="alert" className="text-sm text-red-800">{formError ?? request.error?.message}</p>
            )}
            <div className="flex flex-col gap-2">
              <Button type="submit" variant="module" disabled={request.isPending || chosen.length === 0}>
                {request.isPending ? 'Envoi en cours…' : external ? 'Enregistrer la demande' : 'Envoyer la demande au laboratoire'}
              </Button>
              {!request.isPending && <Link to={backTo} className="text-center text-sm text-slate-700 underline">Annuler</Link>}
            </div>
            <p className="text-xs text-slate-600">
              {priority === 'URGENT'
                ? 'Le patient passe ensuite à la caisse pour régler les examens.'
                : 'Le patient passe d’abord à la caisse (sauf si elle a accepté qu’il paie plus tard), puis au laboratoire pour le prélèvement.'}
            </p>
          </aside>
        </form>
      )}
    </ModulePage>
  )
}
