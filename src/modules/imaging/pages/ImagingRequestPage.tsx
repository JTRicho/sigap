import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { ageInYears } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { MODALITY_LABELS, MODALITY_ORDER, SIDE_LABELS, SIDES, examLabel } from '../components/imagingDisplay'
import { imagingOrderPath } from '../components/imagingPaths'
import { useImagingExams, usePendingExams, usePregnancyCheck, useRequestExternalImagingOrder, useRequestImagingOrder } from '../hooks/useImaging'
import type { ImagingExamChoice, ImagingOrderRow, ImagingOrigin, ImagingPriority, ImagingSide } from '../types'

/** Sans accents ni majuscules, pour la recherche. */
function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Même règle que la base : 12 à 55 ans (5 ans de marge si la date de naissance est estimée). */
function mayBePregnant(p: { gender: string | null; birth_date: string | null; birth_date_is_estimated: boolean }): boolean {
  if (p.gender === 'M') return false
  if (!p.birth_date) return true
  const age = ageInYears(p.birth_date)
  const margin = p.birth_date_is_estimated ? 5 : 0
  return age >= 12 - margin && age <= 55 + margin
}

interface Choice {
  id: string
  side: ImagingSide | null
}

/**
 * Demande de radiologie pour un patient : ?patient=… et, au plus, ?consultation=… / ?cpn=… /
 * ?intervention=… (la demande y est rattachée). ?retour=… : écran où revenir.
 * external : ordonnance d'un médecin extérieur, saisie par l'accueil ou la radiologie.
 */
export function ImagingRequestPage({ external = false }: { external?: boolean }) {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const origin: ImagingOrigin = {
    consultationId: params.get('consultation') ?? undefined,
    antenatalVisitId: params.get('cpn') ?? undefined,
    surgeryId: params.get('intervention') ?? undefined,
  }
  const backTo = safeReturn(params.get('retour'), patientId ? `/patients/${patientId}` : '/patients')
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const navigate = useNavigate()
  const patientQuery = usePatient(patientId)
  const patient = patientQuery.data?.patient
  const exams = useImagingExams(external)
  const internalRequest = useRequestImagingOrder()
  const externalRequest = useRequestExternalImagingOrder()
  const request = external ? externalRequest : internalRequest
  const canView = useCan('imaging.view')
  const canRequest = useCan('imaging.request')
  const canPerform = useCan('imaging.perform')
  const inFlight = useRef(false)
  // Un identifiant par écran : un double clic ou une coupure réseau ne créent qu'une demande.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [selected, setSelected] = useState<Choice[]>([])
  const [search, setSearch] = useState('')
  const [priority, setPriority] = useState<ImagingPriority>('ROUTINE')
  const [clinicalInfo, setClinicalInfo] = useState('')
  const [prescriber, setPrescriber] = useState('')
  const [originName, setOriginName] = useState('')
  const [contact, setContact] = useState('')
  const [identityChecked, setIdentityChecked] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState<ImagingOrderRow | null>(null)

  const all = useMemo(() => exams.data ?? [], [exams.data])
  const groups = useMemo(() => {
    const q = normalize(search.trim())
    // Un examen coché reste visible : son côté se choisit dans cette liste.
    const shown = q ? all.filter((e) => normalize(e.name).includes(q) || selected.some((s) => s.id === e.id)) : all
    return MODALITY_ORDER.map((modality) => ({ modality, exams: shown.filter((e) => e.modality === modality) }))
      .filter((g) => g.exams.length > 0)
  }, [all, search, selected])
  const chosen = selected
    .map((s) => ({ ...s, exam: all.find((e) => e.id === s.id) }))
    .filter((s): s is Choice & { exam: ImagingExamChoice } => s.exam !== undefined)
  const total = chosen.reduce((sum, s) => sum + (s.exam.price ?? 0) * (s.side === 'BOTH' ? 2 : 1), 0)
  const unpriced = chosen.some((s) => s.exam.price === null)
  const preparations = chosen.filter((s) => s.exam.preparation)
  const pending = usePendingExams(patientId, facilityId, selected.map((s) => s.id))
  const pendingNumbers = new Map((pending.data ?? []).map((p) => [p.imaging_exam_id, p.order_number]))
  const contrast = chosen.filter((s) => s.exam.uses_contrast)
  const duplicates = chosen.filter((s) => pendingNumbers.has(s.id))
  const radiation = chosen.some((s) => s.exam.uses_radiation)
  const askPregnancy = radiation && patient !== undefined && mayBePregnant(patient)
  const pregnancy = usePregnancyCheck(patientId, facilityId, !external && canRequest && radiation)

  // Coupure réseau (pas de code) ou premier envoi encore en cours (40001) : la demande a peut-être été enregistrée. L'écran se fige : on ne peut
  // que renvoyer la même demande (même identifiant), sinon une correction du côté passerait inaperçue.
  const uncertain = request.isError && !(request.error instanceof ServiceError && request.error.code !== null && request.error.code !== '40001')
  const locked = request.isPending || uncertain

  function edited() {
    if (request.isError) {
      request.reset()
      setRequestId(crypto.randomUUID())
    }
  }

  function toggle(id: string) {
    edited()
    setSelected((s) => (s.some((x) => x.id === id) ? s.filter((x) => x.id !== id) : [...s, { id, side: null }]))
  }

  function chooseSide(id: string, side: ImagingSide) {
    edited()
    setSelected((s) => s.map((x) => (x.id === id ? { ...x, side } : x)))
  }

  function submit() {
    if (inFlight.current || !patient || !facilityId) return
    if (chosen.length === 0) return setFormError('Cochez au moins un examen.')
    if (chosen.length > 15) return setFormError('Une demande ne peut pas dépasser 15 examens.')
    const noSide = chosen.find((s) => s.exam.requires_side && !s.side)
    if (noSide) return setFormError(`Précisez le côté pour « ${noSide.exam.name} ».`)
    if (external && prescriber.trim().length < 3) return setFormError('Indiquez le nom du médecin qui a rédigé l’ordonnance.')
    if (external && !identityChecked) return setFormError('Vérifiez que le nom et l’âge sur l’ordonnance sont bien ceux de ce patient.')
    if (clinicalInfo.trim() === '') {
      return setFormError(external ? 'Recopiez le motif écrit sur l’ordonnance (s’il manque, écrivez « non précisé »).' : 'Écrivez le motif : ce que vous cherchez.')
    }
    setFormError(null)
    inFlight.current = true
    const common = {
      patientId: patient.id, facilityId, items: chosen.map((s) => ({ exam_id: s.id, side: s.side })), priority, clinicalInfo, requestId,
    }
    const sent = external
      ? externalRequest.mutateAsync({ ...common, prescriber, origin: originName, contact })
      : internalRequest.mutateAsync({ ...common, origin })
    sent
      .then((o) => (canView ? navigate(imagingOrderPath(o.id, backTo), { replace: true }) : setDone(o)), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <ModulePage color="imaging" title={external ? 'Radiologie sur ordonnance extérieure' : 'Demander un examen de radiologie'} icon="scan">
      {done ? (
        <div role="status" className="max-w-xl space-y-3">
          <p className="text-lg font-semibold text-(--mod)">Demande {done.order_number} enregistrée.</p>
          {patient && (
            <p className="text-slate-800">
              Pour <strong>{patientFullName(patient)}</strong> (<span className="font-mono">{patient.patient_number}</span>). Vérifiez avec l’ordonnance :
            </p>
          )}
          <ul className="list-disc pl-5 text-slate-900">{chosen.map((s) => <li key={s.id}>{examLabel(s.exam.name, s.side)}</li>)}</ul>
          <p className="text-slate-800">
            {done.priority === 'URGENT'
              ? 'Demande urgente : envoyez le patient en radiologie. Il réglera ensuite à la caisse.'
              : 'Envoyez le patient à la caisse pour régler les examens, puis en radiologie. Si la caisse a accepté qu’il paie plus tard, il va directement en radiologie.'}
          </p>
          {(preparations.length > 0 || contrast.length > 0 || askPregnancy) && (
            <div className="text-sm text-slate-800">
              <p className="font-semibold">À dire au patient :</p>
              <ul className="list-disc pl-5">
                {preparations.map((s) => <li key={s.id}>{s.exam.name} : {s.exam.preparation}</li>)}
                {contrast.length > 0 && <li>En cas d’allergie, de maladie des reins ou de diabète, le dire à la radiologie avant l’examen (produit de contraste).</li>}
                {askPregnancy && <li>Si la patiente est ou peut être enceinte, le dire à la radiologie avant l’examen, et avant de payer.</li>}
              </ul>
              {preparations.length > 0 && <p className="mt-1">Si le patient n’est pas prêt (repas déjà pris, par exemple), envoyez-le d’abord en radiologie pour un rendez-vous.</p>}
            </div>
          )}
          <p className="text-sm text-slate-700">La caisse retrouve la demande dans « À facturer, par patient ».</p>
          <p className="text-sm text-slate-700">Erreur de saisie ? Demandez à la radiologie d’annuler la demande {done.order_number}.</p>
          <Link to={backTo} className="inline-block text-sm font-medium text-(--mod) underline">Retour au dossier du patient</Link>
        </div>
      ) : !patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>), puis l’encadré « Radiologie ».
        </p>
      ) : patientQuery.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable.</p>
      ) : patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Ce patient est enregistré comme décédé : aucune demande n’est possible.</p>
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
              placeholder="ex. thorax, genou, échographie" onChange={(e) => setSearch(e.target.value)} className="max-w-md" />
            {exams.isPending ? (
              <p className="text-slate-600">Chargement des examens…</p>
            ) : exams.isError ? (
              <p role="alert" className="text-red-800">{exams.error.message}</p>
            ) : groups.length === 0 ? (
              <p className="text-slate-600">{all.length === 0 ? 'Aucun examen n’est encore proposé : prévenez la radiologie.' : 'Aucun examen ne correspond à la recherche.'}</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {groups.map((g) => (
                  <fieldset key={g.modality} disabled={locked} className="self-start rounded-sm border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-semibold text-(--mod)">{MODALITY_LABELS[g.modality]}</legend>
                    <ul className="space-y-1">
                      {g.exams.map((e) => {
                        const choice = selected.find((s) => s.id === e.id)
                        return (
                          <li key={e.id}>
                            <label className="flex cursor-pointer items-start gap-2 rounded-sm px-1 py-0.5 text-sm hover:bg-slate-50">
                              <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={choice !== undefined} onChange={() => toggle(e.id)} />
                              <span className="flex-1 text-slate-900">{e.name}</span>
                              {external && <span className="font-mono text-xs text-slate-700">{e.price === null ? '—' : formatFcfa(e.price)}</span>}
                            </label>
                            {choice && e.requires_side && (
                              <div role="radiogroup" aria-label={`Côté : ${e.name}`} className="mb-1 ml-7 flex flex-wrap gap-x-4 gap-y-1">
                                {SIDES.map((side) => (
                                  <label key={side} className="flex min-h-8 cursor-pointer items-center gap-1.5 text-sm">
                                    <input type="radio" name={`side-${e.id}`} className="size-4 accent-(--mod)" checked={choice.side === side}
                                      onChange={() => chooseSide(e.id, side)} />
                                    <span className="inline-block first-letter:uppercase">{SIDE_LABELS[side]}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </fieldset>
                ))}
              </div>
            )}
          </div>

          <aside className="space-y-4 self-start rounded-sm border border-slate-200 p-4 lg:sticky lg:top-0">
            <section aria-labelledby="imaging-selection">
              <h3 id="imaging-selection" className="font-semibold text-(--mod)">
                {chosen.length === 0 ? 'Aucun examen coché' : chosen.length === 1 ? '1 examen coché' : `${chosen.length} examens cochés`}
              </h3>
              {!locked && duplicates.length > 0 && (
                <p role="status" className="mt-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
                  Déjà demandé et pas encore rendu : {duplicates.map((s) => `${s.exam.name} (${pendingNumbers.get(s.id)})`).join(', ')}.
                  {duplicates.some((s) => s.exam.requires_side) ? 'Vérifiez le côté : si c’est le même, le patient paierait deux fois.' : 'Le patient paierait deux fois : décochez si ce n’est pas voulu.'}
                </p>
              )}
              {pending.isError && (
                <p role="alert" className="mt-1 text-xs text-red-800">Impossible de vérifier les examens déjà demandés : demandez au patient.</p>
              )}
              {radiation && pregnancy.data?.known && (
                <p role="alert" className="mt-1 rounded-sm border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-950">
                  <strong>Grossesse en cours</strong> suivie à la clinique, et examen à rayons X. Si l’examen est nécessaire, écrivez
                  pourquoi dans le motif : la radiologie demandera le nom du médecin qui l’a accepté.
                </p>
              )}
              {radiation && pregnancy.data?.question && !pregnancy.data.known && (
                <p role="status" className="mt-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
                  Examen à rayons X : demandez à la patiente si elle est ou peut être enceinte. Si oui ou peut-être, écrivez-le dans le motif
                  avec la raison de l’examen, ou préférez une échographie.
                </p>
              )}
              {radiation && pregnancy.isError && <p role="alert" className="mt-1 text-xs text-red-800">Impossible de vérifier une grossesse en cours : demandez à la patiente.</p>}
              {contrast.length > 0 && (
                <p role="status" className="mt-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
                  Produit de contraste ({contrast.map((s) => s.exam.name).join(', ')}) :{' '}
                  {external ? 'recopiez dans le motif toute allergie, maladie des reins ou diabète écrits sur l’ordonnance.'
                    : 'notez dans le motif une allergie, une maladie des reins ou un diabète traité par metformine.'}
                </p>
              )}
              {chosen.length > 0 && (
                <ul className="mt-1 space-y-1 text-sm">
                  {chosen.map((s) => (
                    <li key={s.id} className="flex items-start gap-2">
                      <span className="flex-1">
                        {examLabel(s.exam.name, s.side)}
                        {s.exam.requires_side && !s.side && <span className="block text-xs font-semibold text-amber-900">Côté à préciser</span>}
                        {s.exam.preparation && <span className="block text-xs text-slate-600">À dire au patient : {s.exam.preparation}</span>}
                      </span>
                      <button type="button" onClick={() => toggle(s.id)} disabled={locked}
                        className="rounded-sm px-1 text-xs text-(--mod) underline hover:bg-slate-100">
                        Retirer<span className="sr-only"> {s.exam.name}</span>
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
                    {chosen.some((s) => s.side === 'BOTH') && ' « Les deux côtés » compte pour deux examens.'}
                    {unpriced && ' Un examen coché n’a pas de prix au catalogue : prévenez le directeur financier.'}
                  </span>
                </p>
              )}
            </section>
            {external && (
              <fieldset disabled={locked} className="space-y-2">
                <legend className="mb-1 text-sm font-semibold text-(--mod)">Ordonnance</legend>
                <TextField label="Médecin prescripteur (nom sur l’ordonnance)" autoComplete="off" value={prescriber} maxLength={150}
                  placeholder="ex. Dr Agbo" onChange={(e) => { edited(); setPrescriber(e.target.value) }} />
                <TextField label="Établissement ou cabinet (facultatif)" autoComplete="off" value={originName} maxLength={150}
                  placeholder="ex. Cabinet Les Palmiers, Cotonou" onChange={(e) => { edited(); setOriginName(e.target.value) }} />
                <TextField label="Téléphone du prescripteur (conseillé)" type="tel" autoComplete="off" value={contact} maxLength={50}
                  placeholder="pour signaler un résultat grave" onChange={(e) => { edited(); setContact(e.target.value) }} />
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={identityChecked}
                    onChange={(e) => setIdentityChecked(e.target.checked)} />
                  <span>Le nom et l’âge écrits sur l’ordonnance sont bien ceux de ce patient ({patientFullName(patient)}, {patientSexAge(patient)}).</span>
                </label>
              </fieldset>
            )}
            <TextAreaField label={external ? 'Motif écrit sur l’ordonnance' : 'Motif de l’examen : ce que vous cherchez'} maxLength={1000} value={clinicalInfo}
              disabled={locked} placeholder="ex. toux depuis 3 semaines, recherche de tuberculose"
              onChange={(e) => { edited(); setClinicalInfo(e.target.value) }} />
            {external && !canPerform ? (
              <p className="text-xs text-slate-700">
                <strong>Urgence : n’enregistrez rien ici.</strong> Envoyez le patient en radiologie avec son ordonnance ; c’est la radiologie qui
                enregistre la demande urgente.
              </p>
            ) : (
              <fieldset disabled={locked}>
                <legend className="mb-1 text-sm font-semibold text-(--mod)">Priorité</legend>
                {([['ROUTINE', 'Normale'], ['URGENT', 'Urgente']] as const).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="priority" className="accent-(--mod)" checked={priority === value}
                      onChange={() => { edited(); setPriority(value) }} />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            {(formError ?? request.error?.message) && (
              <p role="alert" className="text-sm text-red-800">{formError ?? request.error?.message}</p>
            )}
            {uncertain && (
              <p className="text-sm text-slate-800">
                La demande a peut-être été enregistrée. Renvoyez-la telle quelle : elle ne sera pas créée deux fois.
                Si vous quittez, vérifiez avec la radiologie avant de refaire la demande.
              </p>
            )}
            <div className="flex flex-col gap-2">
              <Button type="submit" variant="module" disabled={request.isPending || chosen.length === 0}>
                {request.isPending ? 'Envoi en cours…' : uncertain ? 'Renvoyer la même demande' : external ? 'Enregistrer la demande' : 'Envoyer la demande à la radiologie'}
              </Button>
              {!request.isPending && <Link to={backTo} className="text-center text-sm text-slate-700 underline">{uncertain ? 'Quitter sans renvoyer' : 'Annuler'}</Link>}
            </div>
            <p className="text-xs text-slate-600">
              {priority === 'URGENT'
                ? 'La radiologie peut réaliser l’examen tout de suite ; le patient règle ensuite à la caisse.'
                : 'Le patient passe d’abord à la caisse (sauf si elle a accepté qu’il paie plus tard), puis en radiologie.'}
            </p>
          </aside>
        </form>
      )}
    </ModulePage>
  )
}
